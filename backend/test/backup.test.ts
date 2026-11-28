import { afterAll, beforeAll, describe, expect, test, vi } from "vitest";

import { NestFactory } from "@nestjs/core";
import type { NestExpressApplication } from "@nestjs/platform-express";

import session from "express-session";
import MongoStore from "connect-mongo";
import { MongoClient } from "mongodb";

import JSZip from "jszip";
import { parse } from "yaml";

import { randomBytes, scryptSync } from "node:crypto";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";

import { createMemoFilename } from "../src/modules/backup/backup-filename";
import { rewriteImagePaths } from "../src/modules/backup/rewrite-image-paths";

const TEST_DATABASE_NAME = "generator_backup_test";
const TEST_PASSWORD = process.env.TEST_ADMIN_PASSWORD!;

const SESSION_COOKIE_NAME = `${process.env.TEST_SESSION_COOKIE_PREFIX!}-backup-test.sid`;

const SESSION_SECRET = process.env.TEST_SESSION_SECRET!;
const SESSION_TTL = Number(process.env.TEST_SESSION_TTL_SECONDS);
const FRONTEND_ORIGIN = process.env.TEST_FRONTEND_ORIGIN!;
const JSON_BODY_LIMIT = process.env.TEST_JSON_BODY_LIMIT!;

const TEST_RGB = {
    r: Number(process.env.TEST_ADMIN_RGB_R),
    g: Number(process.env.TEST_ADMIN_RGB_G),
    b: Number(process.env.TEST_ADMIN_RGB_B),
};

const PNG_IMAGE = Buffer.from(
    "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+jRZkAAAAASUVORK5CYII=",
    "base64",
);

const GIF_IMAGE = Buffer.from(
    "R0lGODlhAQABAIAAAAAAAP///yH5BAEAAAAALAAAAAABAAEAAAIBRAA7",
    "base64",
);

let app: NestExpressApplication | undefined;
let mongoClient: MongoClient | undefined;
let sessionStore: MongoStore | undefined;

let databaseInitialized = false;
let storageDir = "";
let baseUrl = "";

type GraphQLResponse<T> = {
    data?: T | null;
    errors?: { message: string }[];
};

type ImageResult = {
    imageId: string;
    path: string;
};

type MemoResult = {
    id: string;
    title: string;
    content: string;
    isPublic: boolean;
};

type FolderResult = {
    id: string;
    name: string;
    isPublic: boolean;
    memoIds: string[];
};

type BackupFolder = {
    id: string;
    name: string;
    isPublic: boolean;
    memos: string[];
};

class TestClient {
    private cookie?: string;

    async request(path: string, options: RequestInit = {}): Promise<Response> {
        const headers = new Headers(options.headers);

        if (this.cookie) {
            headers.set("cookie", this.cookie);
        }

        const response = await fetch(`${baseUrl}${path}`, {
            ...options,
            headers,
        });

        const setCookie = response.headers.get("set-cookie");

        if (setCookie) {
            const cookie = setCookie.split(";")[0];
            const separator = cookie.indexOf("=");

            if (separator !== -1) {
                this.cookie = cookie.slice(separator + 1) ? cookie : undefined;
            }
        }

        return response;
    }

    async graphql<T>(
        query: string,
        variables?: Record<string, unknown>,
    ): Promise<T> {
        const response = await this.request("/graphql", {
            method: "POST",
            headers: {
                "content-type": "application/json",
            },
            body: JSON.stringify({ query, variables }),
        });

        const result = (await response.json()) as GraphQLResponse<T>;

        if (result.errors?.length) {
            throw new Error(
                result.errors.map((error) => error.message).join("\n"),
            );
        }

        expect(result.data).toBeDefined();
        expect(result.data).not.toBeNull();

        return result.data as T;
    }
}

const adminClient = new TestClient();
const anonymousClient = new TestClient();
const rgbOnlyClient = new TestClient();

function createPasswordHash(): string {
    const salt = randomBytes(16);
    const hash = scryptSync(TEST_PASSWORD, salt, 64);

    return `${salt.toString("hex")}:${hash.toString("hex")}`;
}

async function verifyRgb(client: TestClient): Promise<void> {
    const result = await client.graphql<{ verifyRgb: boolean }>(
        `
        mutation ($input: VerifyRgbInput!) {
            verifyRgb(input: $input)
        }
        `,
        { input: TEST_RGB },
    );

    expect(result.verifyRgb).toBe(true);
}

async function authenticate(client: TestClient): Promise<void> {
    await verifyRgb(client);

    const result = await client.graphql<{ adminLogin: boolean }>(
        `
        mutation ($password: String!) {
            adminLogin(password: $password)
        }
        `,
        { password: TEST_PASSWORD },
    );

    expect(result.adminLogin).toBe(true);
}

async function uploadImage(
    buffer: Buffer,
    filename: string,
): Promise<ImageResult> {
    const formData = new FormData();

    formData.append("file", new Blob([new Uint8Array(buffer)]), filename);

    const response = await adminClient.request("/media/images", {
        method: "POST",
        headers: {
            "x-requested-with": "ProjectGenerator",
        },
        body: formData,
    });

    expect(response.status).toBe(201);

    return (await response.json()) as ImageResult;
}

async function createMemo(
    title: string,
    content: string,
    isPublic: boolean,
): Promise<MemoResult> {
    const result = await adminClient.graphql<{
        createMemo: MemoResult;
    }>(
        `
        mutation ($input: CreateMemoInput!) {
            createMemo(input: $input) {
                id
                title
                content
                isPublic
            }
        }
        `,
        {
            input: {
                title,
                content,
                isPublic,
            },
        },
    );

    return result.createMemo;
}

async function getMemo(id: string): Promise<MemoResult | null> {
    const result = await adminClient.graphql<{
        memo: MemoResult | null;
    }>(
        `
        query ($id: ID!) {
            memo(id: $id) {
                id
                title
                content
                isPublic
            }
        }
        `,
        { id },
    );

    return result.memo;
}

async function createFolder(
    name: string,
    isPublic: boolean,
    memoIds: string[],
): Promise<FolderResult> {
    const created = await adminClient.graphql<{
        createFolder: FolderResult;
    }>(
        `
        mutation ($name: String!, $isPublic: Boolean!) {
            createFolder(name: $name, isPublic: $isPublic) {
                id
                name
                isPublic
                memoIds
            }
        }
        `,
        { name, isPublic },
    );

    const updated = await adminClient.graphql<{
        updateFolderMemoIds: FolderResult;
    }>(
        `
        mutation ($folderId: ID!, $memoIds: [ID!]!) {
            updateFolderMemoIds(
                folderId: $folderId,
                memoIds: $memoIds
            ) {
                id
                name
                isPublic
                memoIds
            }
        }
        `,
        {
            folderId: created.createFolder.id,
            memoIds,
        },
    );

    return updated.updateFolderMemoIds;
}

async function downloadBackup(): Promise<JSZip> {
    const response = await adminClient.request("/backup");

    expect(response.status).toBe(200);

    expect(response.headers.get("content-type")).toContain("application/zip");

    expect(response.headers.get("content-disposition")).toContain(
        'attachment; filename="backup.zip"',
    );

    expect(response.headers.get("cache-control")).toContain("no-store");

    return JSZip.loadAsync(Buffer.from(await response.arrayBuffer()));
}

async function readText(zip: JSZip, path: string): Promise<string> {
    const file = zip.file(path);

    expect(file).not.toBeNull();

    return file!.async("string");
}

async function readBuffer(zip: JSZip, path: string): Promise<Buffer> {
    const file = zip.file(path);

    expect(file).not.toBeNull();

    return file!.async("nodebuffer");
}

async function readFolders(zip: JSZip): Promise<BackupFolder[]> {
    const content = await readText(zip, "folders/folders.yml");

    const data = parse(content) as {
        folders: BackupFolder[];
    };

    return data.folders;
}

beforeAll(async () => {
    const uri = new URL(process.env.TEST_MONGODB_URI!);
    uri.pathname = `/${TEST_DATABASE_NAME}`;

    const testMongoUri = uri.toString();

    mongoClient = new MongoClient(testMongoUri);

    if (mongoClient.db().databaseName !== TEST_DATABASE_NAME) {
        throw new Error("Test database must be generator_backup_test");
    }

    await mongoClient.connect();
    await mongoClient.db(TEST_DATABASE_NAME).dropDatabase();

    databaseInitialized = true;

    storageDir = await mkdtemp(join(tmpdir(), "generator-backup-test-"));

    vi.stubEnv("MONGODB_URI", testMongoUri);
    vi.stubEnv("IMAGE_STORAGE_DIR", storageDir);

    vi.stubEnv("ADMIN_RGB_R", String(TEST_RGB.r));
    vi.stubEnv("ADMIN_RGB_G", String(TEST_RGB.g));
    vi.stubEnv("ADMIN_RGB_B", String(TEST_RGB.b));

    vi.stubEnv("ADMIN_PASSWORD_HASH", createPasswordHash());

    vi.stubEnv("SESSION_SECRET", SESSION_SECRET);
    vi.stubEnv("SESSION_COOKIE_NAME", SESSION_COOKIE_NAME);
    vi.stubEnv("SESSION_COOKIE_SECURE", "false");
    vi.stubEnv("FRONTEND_ORIGIN", FRONTEND_ORIGIN);

    const { AppModule } = await import("../src/app.module.js");

    app = await NestFactory.create<NestExpressApplication>(AppModule, {
        logger: false,
        abortOnError: false,
    });

    app.useBodyParser("json", {
        limit: JSON_BODY_LIMIT,
    });

    sessionStore = MongoStore.create({
        mongoUrl: testMongoUri,
        collectionName: "sessions",
        ttl: SESSION_TTL,
        autoRemove: "disabled",
    });

    app.use(
        session({
            name: SESSION_COOKIE_NAME,
            secret: SESSION_SECRET,
            resave: false,
            saveUninitialized: false,
            store: sessionStore,

            cookie: {
                httpOnly: true,
                sameSite: "lax",
                secure: false,
                maxAge: SESSION_TTL * 1000,
            },
        }),
    );

    app.enableCors({
        origin: FRONTEND_ORIGIN,
        credentials: true,
    });

    await app.listen(0, "127.0.0.1");

    const address = app.getHttpServer().address();

    if (!address || typeof address === "string") {
        throw new Error("Failed to determine test server port");
    }

    baseUrl = `http://127.0.0.1:${address.port}`;

    await authenticate(adminClient);
    await verifyRgb(rgbOnlyClient);
}, 30_000);

afterAll(async () => {
    try {
        if (app) {
            await app.close();
        }
    } finally {
        try {
            if (sessionStore) {
                await sessionStore.close();
            }
        } finally {
            try {
                if (mongoClient && databaseInitialized) {
                    await mongoClient.db(TEST_DATABASE_NAME).dropDatabase();
                }
            } finally {
                try {
                    if (mongoClient) {
                        await mongoClient.close();
                    }
                } finally {
                    try {
                        if (storageDir) {
                            await rm(storageDir, {
                                recursive: true,
                                force: true,
                            });
                        }
                    } finally {
                        vi.unstubAllEnvs();
                    }
                }
            }
        }
    }
}, 30_000);

describe("Backup integration", () => {
    test("비관리자의 백업 다운로드 차단", async () => {
        for (const client of [anonymousClient, rgbOnlyClient]) {
            const response = await client.request("/backup");

            expect(response.status).toBe(403);
        }
    });

    test("데이터가 없는 상태에서도 ZIP 백업 생성", async () => {
        const zip = await downloadBackup();

        expect(zip.files["memos/"]?.dir).toBe(true);
        expect(zip.files["images/"]?.dir).toBe(true);
        expect(zip.files["folders/"]?.dir).toBe(true);

        expect(await readFolders(zip)).toEqual([]);
    });

    test("Memo 파일명에 ObjectId를 포함하고 금지 문자를 처리", () => {
        const id = "65a123456789abcdef012345";

        const filename = createMemoFilename("NestJS / GraphQL: Test?", id);

        expect(filename).toBe(`NestJS _ GraphQL_ Test__${id}.md`);

        expect(createMemoFilename("CON", id)).toBe(`_CON_${id}.md`);

        expect(
            Buffer.byteLength(createMemoFilename("한".repeat(100), id), "utf8"),
        ).toBeLessThanOrEqual(255);
    });

    test("실제 로컬 이미지 참조만 상대 경로로 변환", async () => {
        const imageId = "00000000-0000-0000-0000-000000000001.png";

        const path = `/media/images/${imageId}`;

        const content = [
            `![local](${path})`,
            `![reference][image]`,
            `[image]: ${path}`,
            `[link][image]`,
            `![external](https://example.com/image.png)`,
            `\`![inline](${path})\``,
            "```md",
            `![code](${path})`,
            "```",
        ].join("\n\n");

        const expected = content
            .replace(`![local](${path})`, `![local](../images/${imageId})`)
            .replace(
                "![reference][image]",
                `![reference](../images/${imageId})`,
            );

        expect(await rewriteImagePaths(content)).toBe(expected);
    });

    test("전체 Memo와 이미지 및 Folder 정보 백업", async () => {
        const image = await uploadImage(PNG_IMAGE, "test.png");

        const unreferencedImage = await uploadImage(
            GIF_IMAGE,
            "unreferenced.gif",
        );

        const publicContent = [
            "# 공개 Memo",
            `![image](${image.path})`,
            "![external](https://example.com/image.png)",
        ].join("\n\n");

        const privateContent = "# 비공개 Memo";

        // 동일한 제목을 가진 공개 및 비공개 Memo 생성
        const publicMemo = await createMemo("동일한 제목", publicContent, true);

        const privateMemo = await createMemo(
            "동일한 제목",
            privateContent,
            false,
        );

        const publicFilename = `동일한 제목_${publicMemo.id}.md`;

        const privateFilename = `동일한 제목_${privateMemo.id}.md`;

        // 동일한 이름을 가진 Folder 생성
        const publicFolder = await createFolder("Folder", true, [
            privateMemo.id,
            publicMemo.id,
        ]);

        const privateFolder = await createFolder("Folder", false, [
            publicMemo.id,
        ]);

        const emptyFolder = await createFolder("Empty Folder", true, []);

        const zip = await downloadBackup();

        // 공개 및 비공개 Memo 모두 포함
        expect(await readText(zip, `memos/${publicFilename}`)).toBe(
            publicContent.replace(image.path, `../images/${image.imageId}`),
        );

        expect(await readText(zip, `memos/${privateFilename}`)).toBe(
            privateContent,
        );

        // 참조 이미지와 미참조 이미지 모두 포함
        expect(await readBuffer(zip, `images/${image.imageId}`)).toEqual(
            PNG_IMAGE,
        );

        expect(
            await readBuffer(zip, `images/${unreferencedImage.imageId}`),
        ).toEqual(GIF_IMAGE);

        const folders = await readFolders(zip);

        expect(folders).toHaveLength(3);

        expect(folders).toContainEqual({
            id: publicFolder.id,
            name: "Folder",
            isPublic: true,
            memos: [privateFilename, publicFilename],
        });

        expect(folders).toContainEqual({
            id: privateFolder.id,
            name: "Folder",
            isPublic: false,
            memos: [publicFilename],
        });

        expect(folders).toContainEqual({
            id: emptyFolder.id,
            name: "Empty Folder",
            isPublic: true,
            memos: [],
        });

        // 백업 과정에서 DB에 저장된 원문이 변경되지 않아야 함
        expect((await getMemo(publicMemo.id))?.content).toBe(publicContent);

        expect((await getMemo(privateMemo.id))?.content).toBe(privateContent);
    });
});
