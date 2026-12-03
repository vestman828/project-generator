import { afterAll, beforeAll, describe, expect, test, vi } from "vitest";

import { NestFactory } from "@nestjs/core";
import { getConnectionToken } from "@nestjs/mongoose";
import type { Connection } from "mongoose";
import type { NestExpressApplication } from "@nestjs/platform-express";

import session from "express-session";
import MongoStore from "connect-mongo";
import { MongoClient } from "mongodb";

import JSZip from "jszip";
import { parse } from "yaml";

import { randomBytes, scryptSync } from "node:crypto";
import { createReadStream } from "node:fs";
import type { Readable } from "node:stream";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";

import { createMemoFilename } from "../src/modules/backup/backup-filename";
import type { MemoDocument } from "../src/modules/memo/memo.schema";

const TEST_DATABASE_NAME = "generator_memory_optimization_test";
const TEST_PASSWORD = process.env.TEST_ADMIN_PASSWORD!;

const SESSION_COOKIE_NAME = `${process.env.TEST_SESSION_COOKIE_PREFIX!}-memory-optimization-test.sid`;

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

type MemoSummaryResult = Pick<MemoResult, "id" | "title" | "isPublic"> & {
    createdAt: string;
};

let publicMemo: MemoResult;
let privateMemo: MemoResult;
let referencedImage: ImageResult;
let unreferencedImage: ImageResult;
let folder: FolderResult;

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

async function getMemo(
    client: TestClient,
    id: string,
): Promise<MemoResult | null> {
    const result = await client.graphql<{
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

    expect(response.headers.get("content-length")).toBeNull();

    return JSZip.loadAsync(Buffer.from(await response.arrayBuffer()), { checkCRC32: true });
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
        throw new Error("Test database must be generator_memory_optimization_test");
    }

    await mongoClient.connect();
    await mongoClient.db(TEST_DATABASE_NAME).dropDatabase();

    databaseInitialized = true;

    storageDir = await mkdtemp(join(tmpdir(), "generator-memory-optimization-test-"));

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
    // Shared immutable fixtures; no test depends on another test's execution.
    referencedImage = await uploadImage(PNG_IMAGE, "test.png");
    unreferencedImage = await uploadImage(GIF_IMAGE, "unreferenced.gif");

    publicMemo = await createMemo(
        "공개 메모",
        `# Public\n\n![local](${referencedImage.path})\n\n${"Memo payload for streaming. ".repeat(4096)}`,
        true,
    );
    privateMemo = await createMemo("비공개 메모", "# Private", false);
    folder = await createFolder("Streaming folder", true, [privateMemo.id, publicMemo.id]);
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

// The list API uses its own GraphQL result type after the projection change.
async function listMemos(client: TestClient): Promise<MemoSummaryResult[]> {
    const result = await client.graphql<{ memos: MemoSummaryResult[] }>(`
        query {
            memos {
                id
                title
                isPublic
                createdAt
            }
        }
    `);

    return result.memos;
}

async function getServices() {
    const { MemoRepository } = await import("../src/modules/memo/memo.repository.js");
    const { MediaService } = await import("../src/modules/media/media.service.js");
    const { BackupService } = await import("../src/modules/backup/backup.service.js");

    return {
        memoRepository: app!.get(MemoRepository),
        mediaService: app!.get(MediaService),
        backupService: app!.get(BackupService),
    };
}

// Delay the real iterator after its first yielded document. Releasing the gate
// allows normal continuation; closing the iterator runs its original finally.
async function pauseMemoCursor() {
    const { memoRepository } = await getServices();
    const original = memoRepository.iterateForBackup.bind(memoRepository);
    let release!: () => void;
    const gate = new Promise<void>((resolve) => { release = resolve; });
    let paused = false;
    let closed = false;

    const spy = vi.spyOn(memoRepository, "iterateForBackup")
        .mockImplementationOnce(async function* (): AsyncGenerator<MemoDocument> {
            try {
                let first = true;
                for await (const memo of original()) {
                    yield memo;
                    if (first) {
                        first = false;
                        paused = true;
                        await gate;
                    }
                }
            } finally {
                closed = true;
            }
        });

    return {
        spy,
        release,
        isPaused: () => paused,
        isClosed: () => closed,
    };
}

describe("Memory optimization integration", () => {
    test("관리자 및 일반 사용자 목록의 실제 MongoDB Projection 검증", async () => {
        const connection = app!.get<Connection>(getConnectionToken());
        const spy = vi.spyOn(connection.models.Memo.collection, "find");
        const projection = { _id: 1, title: 1, isPublic: 1, createdAt: 1 };

        try {
            const adminMemos = await listMemos(adminClient);
            expect(adminMemos.map((memo) => memo.id).sort()).toEqual(
                [publicMemo.id, privateMemo.id].sort(),
            );
            expect(spy).toHaveBeenCalledWith({}, expect.objectContaining({ projection }));

            spy.mockClear();

            const publicMemos = await listMemos(anonymousClient);
            expect(publicMemos.map((memo) => memo.id)).toEqual([publicMemo.id]);
            expect(spy).toHaveBeenCalledWith(
                { isPublic: true },
                expect.objectContaining({ projection }),
            );

            for (const memo of [...adminMemos, ...publicMemos]) {
                expect(Object.keys(memo).sort()).toEqual([
                    "createdAt", "id", "isPublic", "title",
                ]);
                expect(Number.isNaN(Date.parse(memo.createdAt))).toBe(false);
            }
            const dates = adminMemos.map((memo) => Date.parse(memo.createdAt));
            expect(dates).toEqual([...dates].sort((a, b) => b - a));
        } finally {
            spy.mockRestore();
        }
    });

    test("MemoSummary에서 content 및 updatedAt 요청을 Validation 단계에서 거부", async () => {
        const connection = app!.get<Connection>(getConnectionToken());
        const spy = vi.spyOn(connection.models.Memo.collection, "find");
        try {
            const response = await anonymousClient.request("/graphql", {
                method: "POST",
                headers: { "content-type": "application/json" },
                body: JSON.stringify({ query: "{ memos { id content updatedAt } }" }),
            });
            const result = (await response.json()) as GraphQLResponse<unknown>;
            const messages = result.errors?.map((error) => error.message).join("\n");
            expect(messages).toContain('Cannot query field "content" on type "MemoSummary"');
            expect(messages).toContain('Cannot query field "updatedAt" on type "MemoSummary"');
            expect(result.data == null).toBe(true);
            expect(spy).not.toHaveBeenCalled();
        } finally {
            spy.mockRestore();
        }
    });

    test("상세 조회의 원문 및 공개 여부에 따른 접근 제어 유지", async () => {
        expect(await getMemo(anonymousClient, publicMemo.id)).toEqual(publicMemo);
        expect(await getMemo(anonymousClient, privateMemo.id)).toBeNull();
        expect(await getMemo(adminClient, privateMemo.id)).toEqual(privateMemo);
    });

    test("백업은 Cursor와 ReadStream을 사용하고 기존 ZIP 내용을 유지", async () => {
        const { memoRepository, mediaService } = await getServices();
        const findAll = vi.spyOn(memoRepository, "findAll");
        const cursor = vi.spyOn(memoRepository, "iterateForBackup");
        const getImage = vi.spyOn(mediaService, "getImage");
        const findAllImages = vi.spyOn(mediaService, "findAllImages");
        const findImageIds = vi.spyOn(mediaService, "findAllImageIds");
        const openImage = vi.spyOn(mediaService, "openImageStream");
        try {
            const zip = await downloadBackup();
            expect(findAll).not.toHaveBeenCalled();
            expect(cursor).toHaveBeenCalledTimes(1);
            expect(getImage).not.toHaveBeenCalled();
            expect(findAllImages).not.toHaveBeenCalled();
            expect(findImageIds).toHaveBeenCalledTimes(1);
            expect(openImage.mock.calls.map(([id]) => id).sort()).toEqual(
                [referencedImage.imageId, unreferencedImage.imageId].sort(),
            );

            const publicName = createMemoFilename(publicMemo.title, publicMemo.id);
            const privateName = createMemoFilename(privateMemo.title, privateMemo.id);
            expect(await readText(zip, `memos/${publicName}`)).toBe(
                publicMemo.content.replace(referencedImage.path, `../images/${referencedImage.imageId}`),
            );
            expect(await readText(zip, `memos/${privateName}`)).toBe(privateMemo.content);
            expect(await readBuffer(zip, `images/${referencedImage.imageId}`)).toEqual(PNG_IMAGE);
            expect(await readBuffer(zip, `images/${unreferencedImage.imageId}`)).toEqual(GIF_IMAGE);
            expect(await readFolders(zip)).toEqual([{
                id: folder.id,
                name: folder.name,
                isPublic: folder.isPublic,
                memos: [privateName, publicName],
            }]);
            expect(await getMemo(adminClient, publicMemo.id)).toEqual(publicMemo);
        } finally {
            findAll.mockRestore();
            cursor.mockRestore();
            getImage.mockRestore();
            findAllImages.mockRestore();
            findImageIds.mockRestore();
            openImage.mockRestore();
        }
    });

    test("Memo Cursor 처리 완료 전에도 ZIP 응답 데이터가 전송됨", async () => {
        const gate = await pauseMemoCursor();
        const controller = new AbortController();
        const signal = AbortSignal.any([controller.signal, AbortSignal.timeout(8_000)]);
        let reader: ReadableStreamDefaultReader<Uint8Array> | undefined;
        try {
            const response = await adminClient.request("/backup", { signal });
            expect(response.status).toBe(200);
            expect(response.headers.get("content-length")).toBeNull();
            reader = response.body!.getReader();
            const first = await reader.read();
            expect(first.done).toBe(false);
            expect(first.value?.byteLength).toBeGreaterThan(0);
            await vi.waitFor(() => expect(gate.isPaused()).toBe(true), { timeout: 3_000 });
            expect(gate.isClosed()).toBe(false);

            // The cursor cannot finish until the test releases this gate.
            gate.release();
            const chunks = [Buffer.from(first.value!)];
            while (true) {
                const chunk = await reader.read();
                if (chunk.done) break;
                chunks.push(Buffer.from(chunk.value));
            }
            const zip = await JSZip.loadAsync(Buffer.concat(chunks), { checkCRC32: true });
            expect(zip.file(`memos/${createMemoFilename(privateMemo.title, privateMemo.id)}`)).not.toBeNull();
            expect(zip.file("folders/folders.yml")).not.toBeNull();
            expect(gate.isClosed()).toBe(true);
        } finally {
            gate.release();
            controller.abort();
            reader?.releaseLock();
            gate.spy.mockRestore();
        }
    }, 15_000);

    test("다운로드 취소 후 Cursor 정리 및 이후 이미지 백업 중단", async () => {
        const gate = await pauseMemoCursor();
        const { mediaService, backupService } = await getServices();
        const openImage = vi.spyOn(mediaService, "openImageStream");
        const original = backupService.create.bind(backupService);
        let output: Readable | undefined;
        const create = vi.spyOn(backupService, "create").mockImplementationOnce(() => {
            output = original();
            return output;
        });
        const controller = new AbortController();
        const signal = AbortSignal.any([controller.signal, AbortSignal.timeout(8_000)]);
        try {
            const response = await adminClient.request("/backup", { signal });
            expect(response.status).toBe(200);
            await vi.waitFor(() => expect(gate.isPaused()).toBe(true), { timeout: 3_000 });
            controller.abort();
            await vi.waitFor(() => expect(output?.destroyed).toBe(true), { timeout: 3_000 });

            // Simulate the pending cursor operation returning after cancellation.
            gate.release();
            await vi.waitFor(() => expect(gate.isClosed()).toBe(true), { timeout: 3_000 });
            expect(openImage).not.toHaveBeenCalled();
        } finally {
            controller.abort();
            gate.release();
            gate.spy.mockRestore();
            openImage.mockRestore();
            create.mockRestore();
        }
    }, 15_000);

    test("이미지 읽기 실패 시 전송 중단 및 다음 백업 정상 완료", async () => {
        const { mediaService } = await getServices();
        const spy = vi.spyOn(mediaService, "openImageStream").mockImplementationOnce(() => {
            return createReadStream(join(storageDir, "nonexistent-image-for-backup-test"));
        });
        const signal = AbortSignal.timeout(8_000);
        try {
            await expect((async () => {
                const response = await adminClient.request("/backup", { signal });
                await response.arrayBuffer();
            })()).rejects.toThrow();
            // A test timeout must not masquerade as a server-side failure.
            expect(signal.aborted).toBe(false);
            expect(spy).toHaveBeenCalled();
        } finally {
            spy.mockRestore();
        }
        const zip = await downloadBackup();
        expect(zip.file("folders/folders.yml")).not.toBeNull();
        expect(await readBuffer(zip, `images/${referencedImage.imageId}`)).toEqual(PNG_IMAGE);
    }, 15_000);
});
