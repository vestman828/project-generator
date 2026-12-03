import "reflect-metadata";
import { NestFactory } from "@nestjs/core";
import type { NestExpressApplication } from "@nestjs/platform-express";
import session from "express-session";
import MongoStore from "connect-mongo";
import { MongoClient, ObjectId } from "mongodb";
import { randomBytes, scryptSync } from "node:crypto";
import { mkdtemp, readdir, rm } from "node:fs/promises";
import { join } from "node:path";
import { tmpdir } from "node:os";
import { expect, vi } from "vitest";
import { getConnectionToken } from "@nestjs/mongoose";
import type { Connection } from "mongoose";
import { afterAll, beforeAll, beforeEach, describe, test } from "vitest";
import { readFile, writeFile } from "node:fs/promises";
import { randomUUID } from "node:crypto";
import JSZip from "jszip";
import { parse } from "yaml";

const RGB = {
    r: Number(process.env.TEST_ADMIN_RGB_R ?? 12),
    g: Number(process.env.TEST_ADMIN_RGB_G ?? 34),
    b: Number(process.env.TEST_ADMIN_RGB_B ?? 56),
};
const PASSWORD = process.env.TEST_ADMIN_PASSWORD ?? "integration-only-password";
const ORIGIN = process.env.TEST_FRONTEND_ORIGIN ?? "http://localhost:5173";
const COOKIE = `${process.env.TEST_SESSION_COOKIE_PREFIX ?? "generator"}-integration-test.sid`;
const PNG = Buffer.from("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+jRZkAAAAASUVORK5CYII=", "base64");
const GIF = Buffer.from("R0lGODlhAQABAIAAAAAAAP///yH5BAEAAAAALAAAAAABAAEAAAIBRAA7", "base64");
const missingId = () => new ObjectId().toHexString();

type GqlResult<T> = { data?: T | null; errors?: { message: string }[] };
class Client {
    cookie = "";
    lastSetCookie = "";
    constructor(private readonly url: string) {}
    async request(path: string, options: RequestInit = {}) {
        const headers = new Headers(options.headers);
        if (this.cookie) headers.set("cookie", this.cookie);
        const response = await fetch(this.url + path, {
            ...options, headers,
            signal: options.signal ?? AbortSignal.timeout(20_000),
        });
        const raw = response.headers.get("set-cookie");
        if (raw) {
            this.lastSetCookie = raw;
            const pair = raw.split(";")[0];
            this.cookie = pair.slice(pair.indexOf("=") + 1) ? pair : "";
        }
        return response;
    }
    async raw<T = unknown>(query: string, variables: Record<string, unknown> = {}) {
        const response = await this.request("/graphql", {
            method: "POST",
            headers: { "content-type": "application/json" },
            body: JSON.stringify({ query, variables }),
        });
        return { status: response.status, ...(await response.json() as GqlResult<T>) };
    }
    async gql<T = Record<string, unknown>>(query: string, variables: Record<string, unknown> = {}): Promise<T> {
        const result = await this.raw<T>(query, variables);
        expect(result.status).toBe(200);
        if (result.errors?.length) throw new Error(result.errors.map(e => e.message).join("\n"));
        expect(result.data).not.toBeNull();
        expect(result.data).toBeDefined();
        return result.data!;
    }
    async reject(query: string, variables: Record<string, unknown>, message: string) {
        const result = await this.raw(query, variables);
        expect(result.errors?.map(e => e.message).join("\n")).toContain(message);
    }
    async verify(rgb = RGB) {
        return (await this.gql<{ verifyRgb: boolean }>("mutation($input: VerifyRgbInput!) { verifyRgb(input:$input) }", { input: rgb })).verifyRgb;
    }
    async login(password = PASSWORD) {
        return (await this.gql<{ adminLogin: boolean }>("mutation($password:String!) { adminLogin(password:$password) }", { password })).adminLogin;
    }
    async state() {
        return this.gql<{ rgbVerified: boolean; isAdmin: boolean }>("{ rgbVerified isAdmin }");
    }
    async upload(buffer: Buffer | null, header = "ProjectGenerator", mime = "image/png") {
        const form = new FormData();
        if (buffer !== null) form.append("file", new Blob([new Uint8Array(buffer)], { type: mime }), "fixture.bin");
        return this.request("/media/images", {
            method: "POST", headers: { "x-requested-with": header }, body: form,
        });
    }
}

class IntegrationApp {
    private app?: NestExpressApplication;
    get connection() { return this.app!.get<Connection>(getConnectionToken()); }
    private mongo?: MongoClient;
    private store?: MongoStore;
    private ownsDatabase = false;
    private url = "";
    readonly databaseName = `generator_integration_${randomBytes(8).toString("hex")}`;
    storageDir = "";
    get db() { return this.mongo!.db(this.databaseName); }
    client() { return new Client(this.url); }
    async admin() {
        const client = this.client();
        expect(await client.verify()).toBe(true);
        expect(await client.login()).toBe(true);
        return client;
    }
    async start() {
        const source = process.env.TEST_MONGODB_URI;
        if (!source) throw new Error("TEST_MONGODB_URI is required (dedicated writable replica set)");
        const uri = new URL(source);
        if (uri.protocol !== "mongodb:" && uri.protocol !== "mongodb+srv:") throw new Error("Invalid TEST_MONGODB_URI");
        uri.pathname = `/${this.databaseName}`;
        const mongoUrl = uri.toString();
        this.mongo = new MongoClient(mongoUrl, { serverSelectionTimeoutMS: 5_000 });
        await this.mongo.connect();
        if (this.db.databaseName !== this.databaseName) throw new Error("Unexpected database");
        const hello = await this.db.command({ hello: 1 });
        if (!hello.setName || !hello.isWritablePrimary) throw new Error("A writable MongoDB replica set primary is required");
        this.ownsDatabase = true;
        this.storageDir = await mkdtemp(join(tmpdir(), "generator-integration-"));
        const salt = randomBytes(16);
        const hash = `${salt.toString("hex")}:${scryptSync(PASSWORD, salt, 64).toString("hex")}`;
        for (const [key, value] of Object.entries({
            MONGODB_URI: mongoUrl, IMAGE_STORAGE_DIR: this.storageDir,
            ADMIN_RGB_R: String(RGB.r), ADMIN_RGB_G: String(RGB.g), ADMIN_RGB_B: String(RGB.b),
            ADMIN_PASSWORD_HASH: hash, SESSION_SECRET: randomBytes(32).toString("hex"),
            SESSION_COOKIE_NAME: COOKIE, SESSION_COOKIE_SECURE: "false", FRONTEND_ORIGIN: ORIGIN,
        })) vi.stubEnv(key, value);
        const { AppModule } = await import("../src/app.module.js");
        this.app = await NestFactory.create<NestExpressApplication>(AppModule, { logger: false, abortOnError: false });
        this.app.useBodyParser("json", { limit: "30mb" });
        this.store = MongoStore.create({ mongoUrl, collectionName: "sessions", ttl: 2592000, autoRemove: "disabled" });
        this.app.use(session({
            name: COOKIE, secret: process.env.SESSION_SECRET!, store: this.store,
            resave: false, saveUninitialized: false,
            cookie: { httpOnly: true, sameSite: "lax", secure: false, maxAge: 2592000000 },
        }));
        this.app.enableCors({ origin: ORIGIN, credentials: true });
        await this.app.listen(0, "127.0.0.1");
        const address = this.app.getHttpServer().address();
        if (!address || typeof address === "string") throw new Error("No HTTP address");
        this.url = `http://127.0.0.1:${address.port}`;
        // Ensure collections and indexes exist before the first transaction.
        const connection = this.app.get<Connection>(getConnectionToken());
        await Promise.all(Object.values(connection.models).map(model => model.init()));
    }
    async snapshot() {
        const result: Record<string, unknown> = {};
        for (const name of ["memos", "folders", "imageReferences"]) {
            result[name] = await this.db.collection(name).find().sort({ _id: 1 }).toArray();
        }
        return result;
    }
    async reset() {
        for (const name of ["memos", "folders", "imageReferences", "sessions"]) await this.db.collection(name).deleteMany({});
        for (const name of await readdir(this.storageDir)) await rm(join(this.storageDir, name), { recursive: true, force: true });
    }
    async close() {
        try { await this.app?.close(); }
        finally {
            try { await this.store?.close(); }
            finally {
                try { if (this.ownsDatabase) await this.db.dropDatabase(); }
                finally {
                    try { await this.mongo?.close(); }
                    finally {
                        try { if (this.storageDir) await rm(this.storageDir, { recursive: true, force: true }); }
                        finally { vi.unstubAllEnvs(); }
                    }
                }
            }
        }
    }
    async refs(imageId: string) {
        const doc = await this.db.collection<{ imageId: string; memoRefs: ObjectId[] }>("imageReferences").findOne({ imageId });
        expect(doc).not.toBeNull();
        return doc!.memoRefs.map(id => id.toHexString()).sort();
    }
}


const server = new IntegrationApp();
let admin: Client;
let anonymous: Client;
const adminRequired = "Administrator authentication required";
const memoFields = "id title content isPublic createdAt updatedAt";
const folderFields = "id name isPublic memoIds createdAt";
const summaryFields = "id title isPublic createdAt";
const imageFields = "imageId memoRefs";
type MemoInput = { title: string; content: string; isPublic: boolean };
type Memo = MemoInput & { id: string; createdAt: string; updatedAt: string };
type Summary = Omit<Memo, "content" | "updatedAt">;
type Folder = { id: string; name: string; isPublic: boolean; memoIds: string[]; createdAt: string };
type Image = { imageId: string; path: string };
type ImageReference = { imageId: string; memoRefs: string[] };
const input = (overrides: Partial<MemoInput> = {}): MemoInput => ({ title: "Memo", content: "본문", isPublic: true, ...overrides });
const createMemoQuery = `mutation($input:CreateMemoInput!){createMemo(input:$input){${memoFields}}}`;
const updateMemoQuery = `mutation($id:ID!,$input:UpdateMemoInput!){updateMemo(id:$id,input:$input){${memoFields}}}`;
const deleteMemoQuery = "mutation($id:ID!){deleteMemo(id:$id)}";
const createFolderQuery = `mutation($name:String!,$isPublic:Boolean!){createFolder(name:$name,isPublic:$isPublic){${folderFields}}}`;
const updateFolderQuery = `mutation($id:ID!,$name:String!,$isPublic:Boolean!){updateFolder(id:$id,name:$name,isPublic:$isPublic){${folderFields}}}`;
const updateFolderIdsQuery = `mutation($folderId:ID!,$memoIds:[ID!]!){updateFolderMemoIds(folderId:$folderId,memoIds:$memoIds){${folderFields}}}`;
const deleteFolderQuery = "mutation($id:ID!){deleteFolder(id:$id)}";
const deleteImageQuery = "mutation($imageId:ID!){deleteImage(imageId:$imageId)}";
const memoQuery = `query($id:ID!){memo(id:$id){${memoFields}}}`;
const folderQuery = `query($id:ID!){folder(id:$id){${folderFields}}}`;
const imagesQuery = `{images{${imageFields}}}`;
const md = (image: Image) => `![image](${image.path})`;
const ids = (items: { id: string }[]) => items.map(item => item.id).sort();

async function createMemo(data = input()) { return (await admin.gql<{ createMemo: Memo }>(createMemoQuery, { input: data })).createMemo; }
async function updateMemo(id: string, data: MemoInput) { return (await admin.gql<{ updateMemo: Memo }>(updateMemoQuery, { id, input: data })).updateMemo; }
async function getMemo(client: Client, id: string) { return (await client.gql<{ memo: Memo | null }>(memoQuery, { id })).memo; }
async function listMemos(client: Client) { return (await client.gql<{ memos: Summary[] }>(`{memos{${summaryFields}}}`)).memos; }
async function deleteMemo(id: string) { return (await admin.gql<{ deleteMemo: boolean }>(deleteMemoQuery, { id })).deleteMemo; }
async function createFolder(name = "Folder", isPublic = true) { return (await admin.gql<{ createFolder: Folder }>(createFolderQuery, { name, isPublic })).createFolder; }
async function updateFolder(id: string, name: string, isPublic: boolean) { return (await admin.gql<{ updateFolder: Folder }>(updateFolderQuery, { id, name, isPublic })).updateFolder; }
async function setFolderIds(folderId: string, memoIds: string[]) { return (await admin.gql<{ updateFolderMemoIds: Folder }>(updateFolderIdsQuery, { folderId, memoIds })).updateFolderMemoIds; }
async function getFolder(client: Client, id: string) { return (await client.gql<{ folder: Folder | null }>(folderQuery, { id })).folder; }
async function listFolders(client: Client) { return (await client.gql<{ folders: Folder[] }>(`{folders{${folderFields}}}`)).folders; }
async function deleteFolder(id: string) { return (await admin.gql<{ deleteFolder: boolean }>(deleteFolderQuery, { id })).deleteFolder; }
async function upload(bytes = PNG, mime = "image/png"): Promise<Image> {
    const response = await admin.upload(bytes, "ProjectGenerator", mime);
    expect(response.status).toBe(201);
    const result = await response.json() as Image;
    expect(result.path).toBe(`/media/images/${result.imageId}`);
    return result;
}
async function listImages() { return (await admin.gql<{ images: ImageReference[] }>(imagesQuery)).images; }
async function deleteImage(imageId: string) { return (await admin.gql<{ deleteImage: boolean }>(deleteImageQuery, { imageId })).deleteImage; }
async function expectImage(client: Client, image: Image, status: number, bytes = PNG, mime = "image/png") {
    const response = await client.request(image.path);
    expect(response.status).toBe(status);
    if (status === 200) {
        expect(response.headers.get("content-type")).toContain(mime);
        expect(response.headers.get("cache-control")).toBe("private, no-store");
        expect(response.headers.get("x-content-type-options")).toBe("nosniff");
        expect(Buffer.from(await response.arrayBuffer())).toEqual(bytes);
    } else await response.text();
}
async function backup() {
    const response = await admin.request("/backup");
    expect(response.status).toBe(200);
    expect(response.headers.get("content-type")).toContain("application/zip");
    expect(response.headers.get("content-disposition")).toContain('filename="backup.zip"');
    expect(response.headers.get("cache-control")).toBe("private, no-store");
    return JSZip.loadAsync(await response.arrayBuffer(), { checkCRC32: true });
}

beforeAll(() => server.start(), 60_000);
beforeEach(async () => {
    await server.reset();
    anonymous = server.client();
    admin = await server.admin();
});
afterAll(() => server.close(), 60_000);

describe("Health / Auth / Session", () => {
    test("GraphQL health와 MongoDB ping, CORS 응답", async () => {
        expect(await anonymous.gql("{health}")).toEqual({ health: "graphql: ok, mongodb: ok" });
        const response = await anonymous.request("/graphql", { method: "OPTIONS", headers: { origin: ORIGIN, "access-control-request-method": "POST", "access-control-request-headers": "content-type" } });
        expect(response.status).toBe(204);
        expect(response.headers.get("access-control-allow-origin")).toBe(ORIGIN);
        expect(response.headers.get("access-control-allow-credentials")).toBe("true");
        const other = await anonymous.request("/graphql", { method: "OPTIONS", headers: { origin: "https://untrusted.example", "access-control-request-method": "POST" } });
        expect(other.headers.get("access-control-allow-origin")).not.toBe("https://untrusted.example");
    });
    test("RGB 선행 인증, 오답, 로그인 성공 및 세션 격리", async () => {
        expect(await anonymous.state()).toEqual({ rgbVerified: false, isAdmin: false });
        await anonymous.reject('mutation{adminLogin(password:"wrong")}', {}, "RGB authentication required");
        expect(await anonymous.verify({ ...RGB, r: (RGB.r + 1) % 256 })).toBe(false);
        expect(await anonymous.verify()).toBe(true);
        const rgbCookie = anonymous.cookie;
        expect(rgbCookie.startsWith(`${COOKIE}=`)).toBe(true);
        expect(anonymous.lastSetCookie).toMatch(/HttpOnly/i);
        expect(anonymous.lastSetCookie).toMatch(/SameSite=Lax/i);
        expect(await anonymous.login("wrong-password")).toBe(false);
        expect(await anonymous.state()).toEqual({ rgbVerified: true, isAdmin: false });
        expect(await anonymous.login()).toBe(true);
        expect(anonymous.cookie).not.toBe(rgbCookie);
        expect(await anonymous.state()).toEqual({ rgbVerified: true, isAdmin: true });
        const old = server.client(); old.cookie = rgbCookie;
        expect(await old.state()).toEqual({ rgbVerified: false, isAdmin: false });
        expect(await server.client().state()).toEqual({ rgbVerified: false, isAdmin: false });
        // AuthService intentionally revokes admin privileges on successful RGB re-verification.
        expect(await anonymous.verify()).toBe(true);
        expect(await anonymous.state()).toEqual({ rgbVerified: true, isAdmin: false });
    });
    test.each([-1, 256])("RGB 범위 위반 %s", async (r) => {
        await anonymous.reject("mutation($input:VerifyRgbInput!){verifyRgb(input:$input)}", { input: { ...RGB, r } }, "RGB values must be integers from 0 to 255");
    });
    test("RGB 소수는 GraphQL Int validation에서 거부", async () => {
        await anonymous.reject("mutation($input:VerifyRgbInput!){verifyRgb(input:$input)}", { input: { ...RGB, r: 1.5 } }, "Int cannot represent non-integer value");
    });
    test("로그아웃 후 쿠키와 저장 세션 폐기, 이전 쿠키 재사용 불가", async () => {
        const old = admin.cookie;
        const sid = decodeURIComponent(old.slice(old.indexOf("=") + 1)).slice(2).split(".")[0];
        expect(await server.db.collection<{ _id: string }>("sessions").findOne({ _id: sid })).not.toBeNull();
        expect(await admin.gql("mutation{logout}")).toEqual({ logout: true });
        expect(admin.cookie).toBe("");
        expect(admin.lastSetCookie).toMatch(/Expires=/i);
        expect(await server.db.collection<{ _id: string }>("sessions").findOne({ _id: sid })).toBeNull();
        const replay = server.client(); replay.cookie = old;
        expect(await replay.state()).toEqual({ rgbVerified: false, isAdmin: false });
        await replay.reject("mutation{logout}", {}, adminRequired);
    });
    test("저장 세션의 인증 만료와 관리자 Guard 연동", async () => {
        const sid = decodeURIComponent(admin.cookie.slice(admin.cookie.indexOf("=") + 1)).slice(2).split(".")[0];
        const sessions = server.db.collection<{ _id: string; session: string }>("sessions");
        const row = await sessions.findOne({ _id: sid });
        expect(row).not.toBeNull();
        const stored = JSON.parse(row!.session);
        stored.rgbExpiresAt = Date.now() - 1;
        stored.adminExpiresAt = Date.now() - 1;
        await sessions.updateOne({ _id: sid }, { $set: { session: JSON.stringify(stored) } });
        expect(await admin.state()).toEqual({ rgbVerified: false, isAdmin: false });
        await admin.reject(imagesQuery, {}, adminRequired);
        await admin.reject('mutation{adminLogin(password:"wrong")}', {}, "RGB authentication required");
        expect((await admin.request("/backup")).status).toBe(403);
    });
    test("RGB 인증만 된 사용자와 익명 사용자의 모든 관리자 API 차단", async () => {
        const rgbOnly = server.client(); expect(await rgbOnly.verify()).toBe(true);
        const id = missingId();
        for (const client of [anonymous, rgbOnly]) {
            for (const [query, vars] of [
                [createMemoQuery, { input: input() }], [updateMemoQuery, { id, input: input() }], [deleteMemoQuery, { id }],
                [createFolderQuery, { name: "x", isPublic: true }], [updateFolderQuery, { id, name: "x", isPublic: true }],
                [updateFolderIdsQuery, { folderId: id, memoIds: [] }], [deleteFolderQuery, { id }],
                [imagesQuery, {}], [deleteImageQuery, { imageId: `${randomUUID()}.png` }], ["mutation{logout}", {}],
            ] as [string, Record<string, unknown>][]) await client.reject(query, vars, adminRequired);
            expect((await client.upload(PNG)).status).toBe(403);
            expect((await client.request("/backup")).status).toBe(403);
        }
        expect(await server.db.collection("memos").countDocuments()).toBe(0);
        expect(await server.db.collection("folders").countDocuments()).toBe(0);
        expect(await readdir(server.storageDir)).toEqual([]);
    });
});

describe("Memo CRUD / validation / visibility", () => {
    test("빈 목록, 생성, 상세 조회, 수정, 삭제 및 MongoDB 영속성", async () => {
        expect(await listMemos(admin)).toEqual([]);
        expect(await listMemos(anonymous)).toEqual([]);
        const data = input({ title: "한글 제목", content: "# Heading\n\n**본문**" });
        const memo = await createMemo(data);
        expect(memo).toMatchObject(data);
        expect(Number.isFinite(Date.parse(memo.createdAt))).toBe(true);
        expect(await getMemo(anonymous, memo.id)).toEqual(memo);
        const row = await server.db.collection("memos").findOne({ _id: new ObjectId(memo.id) });
        expect(row).toMatchObject(data);
        const changed = input({ title: "변경", content: "새 본문", isPublic: false });
        const updated = await updateMemo(memo.id, changed);
        expect(updated).toMatchObject({ ...changed, id: memo.id, createdAt: memo.createdAt });
        expect(Date.parse(updated.updatedAt)).toBeGreaterThanOrEqual(Date.parse(memo.updatedAt));
        expect(await getMemo(admin, memo.id)).toEqual(updated);
        expect(await getMemo(anonymous, memo.id)).toBeNull();
        expect(await deleteMemo(memo.id)).toBe(true);
        expect(await getMemo(admin, memo.id)).toBeNull();
        expect(await server.db.collection("memos").countDocuments()).toBe(0);
    });
    test("공개 및 비공개 목록, 상세 접근 제어", async () => {
        const publicMemo = await createMemo();
        const privateMemo = await createMemo(input({ isPublic: false }));
        expect(ids(await listMemos(admin))).toEqual(ids([publicMemo, privateMemo]));
        expect(ids(await listMemos(anonymous))).toEqual([publicMemo.id]);
        expect(await getMemo(anonymous, privateMemo.id)).toBeNull();
        expect(await getMemo(admin, privateMemo.id)).toEqual(privateMemo);
        expect(await getMemo(admin, missingId())).toBeNull();
        await anonymous.reject("{memos{content updatedAt}}", {}, 'Cannot query field "content"');
    });
    test.each([
        [input({ title: "" }), "Memo title must be between 1 and 70 characters"],
        [input({ title: "a".repeat(71) }), "Memo title must be between 1 and 70 characters"],
        [input({ content: "" }), "Memo content is required"],
    ] as [MemoInput, string][])("잘못된 Memo 입력 거부 %#", async (bad, message) => {
        const memo = await createMemo();
        await admin.reject(createMemoQuery, { input: bad }, message);
        await admin.reject(updateMemoQuery, { id: memo.id, input: bad }, message);
        expect(await getMemo(admin, memo.id)).toEqual(memo);
        expect(await server.db.collection("memos").countDocuments()).toBe(1);
    });
    test("제목 70자 및 UTF-8 본문 14,000,000바이트 경계", async () => {
        const exact = "가".repeat(4_666_666) + "ab";
        expect(Buffer.byteLength(exact)).toBe(14_000_000);
        const accepted = await admin.gql<{ createMemo: { id: string } }>("mutation($input:CreateMemoInput!){createMemo(input:$input){id}}", { input: input({ title: "a".repeat(70), content: exact }) });
        const id = accepted.createMemo.id;
        const tooLarge = input({ content: exact + "a" });
        await admin.reject(createMemoQuery, { input: tooLarge }, "Memo content exceeds the 14 MB limit");
        await admin.reject(updateMemoQuery, { id, input: tooLarge }, "Memo content exceeds the 14 MB limit");
        const saved = await server.db.collection("memos").findOne({ _id: new ObjectId(id) });
        expect(Buffer.byteLength(saved!.content)).toBe(14_000_000);
        expect(await server.db.collection("memos").countDocuments()).toBe(1);
    }, 90_000);
    test("잘못된 ID와 없는 Memo의 수정·삭제 거부", async () => {
        await anonymous.reject(memoQuery, { id: "invalid" }, "Invalid memo ID");
        await admin.reject(updateMemoQuery, { id: "invalid", input: input() }, "Invalid memo ID");
        await admin.reject(deleteMemoQuery, { id: "invalid" }, "Invalid memo ID");
        await admin.reject(updateMemoQuery, { id: missingId(), input: input() }, "Memo not found");
        await admin.reject(deleteMemoQuery, { id: missingId() }, "Memo not found");
    });
});

describe("Folder CRUD / ordered memo references", () => {
    test("빈 목록과 생성, 이름·공개 여부 변경, 삭제", async () => {
        expect(await listFolders(admin)).toEqual([]);
        const first = await createFolder("Public"); const second = await createFolder("Private", false);
        expect(first.memoIds).toEqual([]);
        expect(ids(await listFolders(admin))).toEqual(ids([first, second]));
        expect(ids(await listFolders(anonymous))).toEqual([first.id]);
        expect(await getFolder(anonymous, second.id)).toBeNull();
        const changed = await updateFolder(first.id, "Renamed", false);
        expect(changed).toMatchObject({ id: first.id, name: "Renamed", isPublic: false, memoIds: [] });
        expect(await getFolder(anonymous, first.id)).toBeNull();
        expect(await getFolder(admin, first.id)).toEqual(changed);
        expect(await deleteFolder(first.id)).toBe(true);
        expect(await getFolder(admin, first.id)).toBeNull();
        expect(ids(await listFolders(admin))).toEqual([second.id]);
    });
    test("정렬 유지, 비공개 Memo 필터링, 공개 상태 변경 즉시 반영", async () => {
        const a = await createMemo(), b = await createMemo(input({ isPublic: false })), c = await createMemo();
        const folder = await createFolder();
        expect((await setFolderIds(folder.id, [c.id, b.id, a.id])).memoIds).toEqual([c.id, b.id, a.id]);
        expect((await getFolder(anonymous, folder.id))!.memoIds).toEqual([c.id, a.id]);
        expect((await listFolders(anonymous))[0].memoIds).toEqual([c.id, a.id]);
        await updateMemo(b.id, input({ isPublic: true }));
        expect((await getFolder(anonymous, folder.id))!.memoIds).toEqual([c.id, b.id, a.id]);
        await setFolderIds(folder.id, [a.id, c.id]);
        expect((await getFolder(admin, folder.id))!.memoIds).toEqual([a.id, c.id]);
        expect((await setFolderIds(folder.id, [])).memoIds).toEqual([]);
    });
    test("잘못된/없는 ID 거부 및 기존 Folder 구성 유지", async () => {
        const memo = await createMemo(); const folder = await createFolder();
        await setFolderIds(folder.id, [memo.id]);
        await admin.reject(folderQuery, { id: "invalid" }, "Invalid folder ID");
        expect(await getFolder(admin, missingId())).toBeNull();
        await admin.reject(updateFolderQuery, { id: "invalid", name: "x", isPublic: true }, "Invalid folder ID");
        await admin.reject(updateFolderQuery, { id: missingId(), name: "x", isPublic: true }, "Folder not found");
        await admin.reject(updateFolderIdsQuery, { folderId: "invalid", memoIds: [] }, "Invalid folder ID");
        await admin.reject(updateFolderIdsQuery, { folderId: missingId(), memoIds: [memo.id] }, "Folder not found");
        await admin.reject(updateFolderIdsQuery, { folderId: folder.id, memoIds: ["invalid"] }, "Invalid memo ID");
        await admin.reject(updateFolderIdsQuery, { folderId: folder.id, memoIds: [memo.id, missingId()] }, "Memo not found");
        await admin.reject(deleteFolderQuery, { id: "invalid" }, "Invalid folder ID");
        await admin.reject(deleteFolderQuery, { id: missingId() }, "Folder not found");
        expect((await getFolder(admin, folder.id))!.memoIds).toEqual([memo.id]);
    });
    test("Folder 삭제는 Memo와 다른 Folder를 변경하지 않음", async () => {
        const memo = await createMemo(); const a = await createFolder("A"), b = await createFolder("B");
        await setFolderIds(a.id, [memo.id]); await setFolderIds(b.id, [memo.id]);
        expect(await deleteFolder(a.id)).toBe(true);
        expect(await getMemo(admin, memo.id)).toEqual(memo);
        expect((await getFolder(admin, b.id))!.memoIds).toEqual([memo.id]);
    });
});

describe("Media REST / MongoDB references / file storage", () => {
    test.each([
        ["png", PNG, "image/png"], ["gif", GIF, "image/gif"],
        // The service validates signatures, not full decoding. Minimal signature fixtures for JPEG/WebP.
        ["jpg", Buffer.from([0xff, 0xd8, 0xff, 0xd9]), "image/jpeg"],
        ["webp", Buffer.from("RIFF\x04\x00\x00\x00WEBP", "latin1"), "image/webp"],
    ] as [string, Buffer, string][])("%s 시그니처 검증, 파일 및 역참조 생성", async (extension, bytes, mime) => {
        const image = await upload(bytes, "application/octet-stream");
        expect(image.imageId.endsWith(`.${extension}`)).toBe(true);
        expect(await readFile(join(server.storageDir, image.imageId))).toEqual(bytes);
        expect(await server.refs(image.imageId)).toEqual([]);
        expect(await listImages()).toEqual([{ imageId: image.imageId, memoRefs: [] }]);
        await expectImage(admin, image, 200, bytes, mime);
        await expectImage(anonymous, image, 404);
    });
    test("업로드 헤더, 누락, 빈 파일, 잘못된 형식 및 크기 제한", async () => {
        for (const [response, status] of [
            [await admin.upload(PNG, ""), 403], [await admin.upload(null), 400],
            [await admin.upload(Buffer.alloc(0)), 400], [await admin.upload(Buffer.from("not image")), 400],
        ] as const) { expect(response.status).toBe(status); await response.text(); }
        const over = Buffer.alloc(25_000_001); PNG.copy(over);
        const response = await admin.upload(over);
        // Multer may reject exactly at its limit (413); service rejects oversize (400).
        expect([400, 413]).toContain(response.status); await response.text();
        expect(await listImages()).toEqual([]);
        expect(await readdir(server.storageDir)).toEqual([]);
        expect(await server.db.collection("imageReferences").countDocuments()).toBe(0);
    }, 60_000);
    test("25,000,000바이트 이미지 업로드 허용", async () => {
        const bytes = Buffer.alloc(25_000_000); PNG.copy(bytes);
        const image = await upload(bytes);
        expect((await readFile(join(server.storageDir, image.imageId))).byteLength).toBe(25_000_000);
        expect(await server.refs(image.imageId)).toEqual([]);
    }, 60_000);
    test("공개 Memo 참조에 따른 이미지 접근, 중복 역참조 방지", async () => {
        const image = await upload();
        const a = await createMemo(input({ isPublic: false, content: `${md(image)}\n\n${md(image)}` }));
        expect(await server.refs(image.imageId)).toEqual([a.id]);
        await expectImage(anonymous, image, 404);
        const b = await createMemo(input({ content: md(image) }));
        expect(await server.refs(image.imageId)).toEqual([a.id, b.id].sort());
        await expectImage(anonymous, image, 200);
        await updateMemo(b.id, input({ isPublic: false, content: md(image) }));
        await expectImage(anonymous, image, 404);
        await updateMemo(a.id, input({ content: md(image) }));
        await expectImage(anonymous, image, 200);
        await updateMemo(a.id, input());
        expect(await server.refs(image.imageId)).toEqual([b.id]);
        await deleteMemo(b.id);
        expect(await server.refs(image.imageId)).toEqual([]);
        await expectImage(anonymous, image, 404);
        await expectImage(admin, image, 200);
    });
    test("Memo 수정 시 참조 교체, 외부 이미지·코드·일반 링크 제외", async () => {
        const a = await upload(), b = await upload(), ignored = await upload();
        const memo = await createMemo(input({ content: md(a) }));
        const body = `${md(b)}\n\n![ref][b]\n\n[b]: ${b.path}\n\n![external](https://example.com/a.png)\n\n[link](${ignored.path})\n\n\`${md(ignored)}\`\n\n\`\`\`md\n${md(ignored)}\n\`\`\``;
        await updateMemo(memo.id, input({ content: body }));
        expect(await server.refs(a.imageId)).toEqual([]);
        expect(await server.refs(b.imageId)).toEqual([memo.id]);
        expect(await server.refs(ignored.imageId)).toEqual([]);
        expect(await getMemo(admin, memo.id)).toMatchObject({ content: body });
    });
    test("파일 목록 기준, 참조 중인 이미지 삭제 후 Memo 원문 유지", async () => {
        const image = await upload(); const memo = await createMemo(input({ content: md(image) }));
        const fileOnlyId = `${randomUUID()}.png`;
        await writeFile(join(server.storageDir, fileOnlyId), PNG);
        await writeFile(join(server.storageDir, "ignored.txt"), "ignore");
        expect(await listImages()).toEqual(expect.arrayContaining([{ imageId: image.imageId, memoRefs: [memo.id] }, { imageId: fileOnlyId, memoRefs: [] }]));
        expect(await listImages()).toHaveLength(2);
        expect(await deleteImage(image.imageId)).toBe(true);
        expect(await server.db.collection("imageReferences").findOne({ imageId: image.imageId })).toBeNull();
        expect(await readdir(server.storageDir)).not.toContain(image.imageId);
        expect(await getMemo(admin, memo.id)).toEqual(memo);
        await expectImage(admin, image, 404);
        await expectImage(anonymous, image, 404);
        expect(await deleteImage(fileOnlyId)).toBe(true);
        expect(await listImages()).toEqual([]);
    });
    test("존재하지 않거나 형식이 잘못된 이미지 ID 거부", async () => {
        const id = `${randomUUID()}.png`;
        await admin.reject(deleteImageQuery, { imageId: id }, "Image not found");
        await admin.reject(deleteImageQuery, { imageId: "../outside.png" }, "Invalid image ID");
        expect((await admin.request(`/media/images/${id}`)).status).toBe(404);
        expect((await admin.request("/media/images/invalid.png")).status).toBe(400);
    });
});

describe("Cross-module deletion and backup", () => {
    test("Memo 삭제가 모든 Folder와 이미지 역참조에 반영되고 다른 Memo·파일은 유지", async () => {
        const image = await upload();
        const a = await createMemo(input({ content: md(image) }));
        const b = await createMemo(input({ content: md(image) }));
        const f1 = await createFolder("A"), f2 = await createFolder("B", false);
        await setFolderIds(f1.id, [a.id, b.id]); await setFolderIds(f2.id, [b.id, a.id]);
        expect(await deleteMemo(a.id)).toBe(true);
        expect(await getMemo(admin, a.id)).toBeNull();
        expect((await getFolder(admin, f1.id))!.memoIds).toEqual([b.id]);
        expect((await getFolder(admin, f2.id))!.memoIds).toEqual([b.id]);
        expect(await server.refs(image.imageId)).toEqual([b.id]);
        expect(await readFile(join(server.storageDir, image.imageId))).toEqual(PNG);
        await expectImage(anonymous, image, 200);
    });
    test("빈 데이터베이스 ZIP 구조 및 YAML", async () => {
        const zip = await backup();
        for (const dir of ["memos/", "images/", "folders/"]) expect(zip.files[dir]?.dir).toBe(true);
        expect(Object.values(zip.files).filter(e => !e.dir).map(e => e.name)).toEqual(["folders/folders.yml"]);
        expect(parse(await zip.file("folders/folders.yml")!.async("string"))).toEqual({ folders: [] });
    });
    test("전체 백업: 공개·비공개 Memo, 중복 제목, 파일명 정리, 상대 경로, 이미지 및 Folder 순서", async () => {
        const image = await upload(), unused = await upload(GIF, "image/gif");
        const code = `\`${md(image)}\``;
        const body = `${md(image)}\n\n![ref][a]\n\n[a]: ${image.path}\n\n${code}\n\n![external](https://example.com/a.png)`;
        const title = "A/B:테스트";
        const a = await createMemo(input({ title, content: body }));
        const b = await createMemo(input({ title, isPublic: false }));
        const reserved = await createMemo(input({ title: "CON" }));
        const f = await createFolder("Private folder", false); await setFolderIds(f.id, [b.id, a.id]);
        const zip = await backup();
        const an = `A_B_테스트_${a.id}.md`, bn = `A_B_테스트_${b.id}.md`, rn = `_CON_${reserved.id}.md`;
        expect(await zip.file(`memos/${an}`)!.async("string")).toBe(`![image](../images/${image.imageId})\n\n![ref](../images/${image.imageId})\n\n[a]: ${image.path}\n\n${code}\n\n![external](https://example.com/a.png)`);
        expect(await zip.file(`memos/${bn}`)!.async("string")).toBe(b.content);
        expect(await zip.file(`memos/${rn}`)!.async("string")).toBe(reserved.content);
        expect(await zip.file(`images/${image.imageId}`)!.async("nodebuffer")).toEqual(PNG);
        expect(await zip.file(`images/${unused.imageId}`)!.async("nodebuffer")).toEqual(GIF);
        expect(parse(await zip.file("folders/folders.yml")!.async("string"))).toEqual({ folders: [{ id: f.id, name: f.name, isPublic: false, memos: [bn, an] }] });
        expect(await getMemo(admin, a.id)).toEqual(a);
    });
});

// Transaction rollback: inject a failure after an actual MongoDB write.
type WriteMethod = "findOneAndUpdate" | "updateOne" | "updateMany";
type CollectionWrite = (...args: unknown[]) => Promise<unknown>;
async function expectRollback(collectionName: string, method: WriteMethod, count: number, action: () => Promise<unknown>) {
    const before = await server.snapshot();
    const model = Object.values(server.connection.models).find(m => m.collection.name === collectionName);
    if (!model) throw new Error(`Model not found: ${collectionName}`);
    const collection = model.collection as unknown as Record<WriteMethod, CollectionWrite>;
    const original = collection[method].bind(collection);
    let completed = 0;
    const forcedError = "Forced transaction rollback";
    const spy = vi.spyOn(collection, method).mockImplementation(async (...args) => {
        const result = await original(...args);
        if (++completed === count) throw new Error(forcedError);
        return result;
    });
    try {
        await expect(action()).rejects.toThrow();
        expect(completed).toBe(count);
    } finally {
        spy.mockRestore();
    }
    expect(await server.snapshot()).toEqual(before);
}

describe("MongoDB transactions", () => {
    test("두 번째 이미지 역참조 쓰기 실패 시 Memo 및 역참조 전체 롤백", async () => {
        const a = await upload(), b = await upload();
        await expectRollback("imageReferences", "updateOne", 2, () =>
            createMemo(input({ content: `${md(a)}\n\n${md(b)}` })));
        expect(await server.refs(a.imageId)).toEqual([]);
        expect(await server.refs(b.imageId)).toEqual([]);
    });
    test("Memo 수정 중 역참조 쓰기 실패 시 기존 데이터 유지", async () => {
        const a = await upload(), b = await upload();
        const memo = await createMemo(input({ content: md(a) }));
        await expectRollback("imageReferences", "updateOne", 2, () =>
            updateMemo(memo.id, input({ content: md(b) })));
        expect(await getMemo(admin, memo.id)).toEqual(memo);
        expect(await server.refs(a.imageId)).toEqual([memo.id]);
        expect(await server.refs(b.imageId)).toEqual([]);
    });
    test("동시 Memo 생성 및 삭제 시 공통 이미지 역참조 유실 없음", async () => {
        const image = await upload();
        const memos = await Promise.all(Array.from({ length: 4 }, (_, i) =>
            createMemo(input({ title: `Concurrent ${i}`, content: md(image) }))));
        expect(await server.refs(image.imageId)).toEqual(ids(memos));
        expect(await Promise.all(memos.map(m => deleteMemo(m.id)))).toEqual([true, true, true, true]);
        expect(await server.refs(image.imageId)).toEqual([]);
    }, 30_000);
});
