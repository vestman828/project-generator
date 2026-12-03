import { afterAll, beforeAll, describe, expect, test, vi } from "vitest";

import { NestFactory } from "@nestjs/core";
import { getConnectionToken } from "@nestjs/mongoose";
import type { NestExpressApplication } from "@nestjs/platform-express";
import type { Connection } from "mongoose";

import session from "express-session";
import MongoStore from "connect-mongo";
import { MongoClient, ObjectId } from "mongodb";

import { randomBytes, scryptSync } from "node:crypto";
import { mkdtemp, readFile, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";

const TEST_DATABASE_NAME = "generator_transaction_test";
const TEST_PASSWORD = process.env.TEST_ADMIN_PASSWORD!;
const SESSION_COOKIE_NAME = `${process.env.TEST_SESSION_COOKIE_PREFIX!}-transaction-test.sid`;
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

const FORCED_ERROR = "Forced transaction rollback";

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

type UploadedImage = {
    imageId: string;
    path: string;
};

type MemoInput = {
    title: string;
    content: string;
    isPublic: boolean;
};

type MemoResult = MemoInput & { id: string };

type FolderResult = {
    id: string;
    name: string;
    isPublic: boolean;
    memoIds: string[];
};

type ImageReferenceDocument = {
    imageId: string;
    memoRefs: ObjectId[];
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
            headers: { "content-type": "application/json" },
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

function createPasswordHash(): string {
    const salt = randomBytes(16);
    const hash = scryptSync(TEST_PASSWORD, salt, 64);

    return `${salt.toString("hex")}:${hash.toString("hex")}`;
}

async function authenticate(client: TestClient): Promise<void> {
    const rgb = await client.graphql<{ verifyRgb: boolean }>(
        `
        mutation ($input: VerifyRgbInput!) {
            verifyRgb(input: $input)
        }
    `,
        { input: TEST_RGB },
    );

    expect(rgb.verifyRgb).toBe(true);

    const login = await client.graphql<{ adminLogin: boolean }>(
        `
        mutation ($password: String!) {
            adminLogin(password: $password)
        }
    `,
        { password: TEST_PASSWORD },
    );

    expect(login.adminLogin).toBe(true);
}

async function uploadImage(): Promise<UploadedImage> {
    const formData = new FormData();

    formData.append(
        "file",
        new Blob([new Uint8Array(PNG_IMAGE)], { type: "image/png" }),
        "test.png",
    );

    const response = await adminClient.request("/media/images", {
        method: "POST",
        headers: { "x-requested-with": "ProjectGenerator" },
        body: formData,
    });

    expect(response.status).toBe(201);
    return (await response.json()) as UploadedImage;
}

function imageMarkdown(image: UploadedImage): string {
    return `![image](${image.path})`;
}

async function createMemo(input: MemoInput): Promise<MemoResult> {
    const result = await adminClient.graphql<{ createMemo: MemoResult }>(
        `
        mutation ($input: CreateMemoInput!) {
            createMemo(input: $input) { id title content isPublic }
        }
    `,
        { input },
    );

    return result.createMemo;
}

async function updateMemo(id: string, input: MemoInput): Promise<MemoResult> {
    const result = await adminClient.graphql<{ updateMemo: MemoResult }>(
        `
        mutation ($id: ID!, $input: UpdateMemoInput!) {
            updateMemo(id: $id, input: $input) { id title content isPublic }
        }
    `,
        { id, input },
    );

    return result.updateMemo;
}

async function deleteMemo(id: string): Promise<boolean> {
    const result = await adminClient.graphql<{ deleteMemo: boolean }>(
        `
        mutation ($id: ID!) {
            deleteMemo(id: $id)
        }
    `,
        { id },
    );

    return result.deleteMemo;
}

async function updateFolderMemoIds(
    folderId: string,
    memoIds: string[],
): Promise<FolderResult> {
    const result = await adminClient.graphql<{
        updateFolderMemoIds: FolderResult;
    }>(
        `
        mutation ($folderId: ID!, $memoIds: [ID!]!) {
            updateFolderMemoIds(folderId: $folderId, memoIds: $memoIds) {
                id name isPublic memoIds
            }
        }
    `,
        { folderId, memoIds },
    );

    return result.updateFolderMemoIds;
}

async function createFolder(
    name: string,
    memoIds: string[] = [],
): Promise<FolderResult> {
    const result = await adminClient.graphql<{ createFolder: FolderResult }>(
        `
        mutation ($name: String!, $isPublic: Boolean!) {
            createFolder(name: $name, isPublic: $isPublic) {
                id name isPublic memoIds
            }
        }
    `,
        { name, isPublic: true },
    );

    return memoIds.length > 0
        ? await updateFolderMemoIds(result.createFolder.id, memoIds)
        : result.createFolder;
}

function db() {
    return mongoClient!.db(TEST_DATABASE_NAME);
}

async function getMemoRefs(imageId: string): Promise<string[]> {
    const reference = await db()
        .collection<ImageReferenceDocument>("imageReferences")
        .findOne({ imageId });

    expect(reference).not.toBeNull();
    return reference!.memoRefs.map((id) => id.toHexString());
}

async function snapshot() {
    return {
        memos: await db().collection("memos").find().sort({ _id: 1 }).toArray(),
        folders: await db()
            .collection("folders")
            .find()
            .sort({ _id: 1 })
            .toArray(),
        imageReferences: await db()
            .collection("imageReferences")
            .find()
            .sort({ _id: 1 })
            .toArray(),
    };
}

type WriteMethod = "findOneAndUpdate" | "updateOne" | "updateMany";
type CollectionWrite = (...args: unknown[]) => Promise<unknown>;

// 실제 Mongoose Collection 쓰기를 실행한 뒤 지정된 횟수에서 실패시킨다.
function failAfterWrite(
    collectionName: string,
    method: WriteMethod,
    count = 1,
) {
    const connection = app!.get<Connection>(getConnectionToken());
    const model = Object.values(connection.models).find(
        (item) => item.collection.name === collectionName,
    );

    if (!model) {
        throw new Error(`Model not found for collection: ${collectionName}`);
    }

    const collection = model.collection as unknown as Record<
        WriteMethod,
        CollectionWrite
    >;
    const original = collection[method].bind(collection);
    let completedWrites = 0;

    const spy = vi
        .spyOn(collection, method)
        .mockImplementation(async (...args) => {
            const result = await original(...args);
            completedWrites++;

            if (completedWrites === count) {
                throw new Error(FORCED_ERROR);
            }

            return result;
        });

    return { spy, completed: () => completedWrites };
}

async function expectRollback(
    collectionName: string,
    method: WriteMethod,
    count: number,
    action: () => Promise<unknown>,
): Promise<void> {
    const before = await snapshot();
    const fault = failAfterWrite(collectionName, method, count);

    try {
        await expect(action()).rejects.toThrow(FORCED_ERROR);
        expect(fault.completed()).toBe(count);
    } finally {
        fault.spy.mockRestore();
    }

    expect(await snapshot()).toEqual(before);
}

async function prepareDeletion() {
    const imageA = await uploadImage();
    const imageB = await uploadImage();
    const memo = await createMemo({
        title: "Delete transaction",
        content: [imageMarkdown(imageA), imageMarkdown(imageB)].join("\n\n"),
        isPublic: true,
    });

    await createFolder("Delete folder A", [memo.id]);
    await createFolder("Delete folder B", [memo.id]);

    return { memo, imageA, imageB };
}

beforeAll(async () => {
    const uri = new URL(process.env.TEST_MONGODB_URI!);
    uri.pathname = `/${TEST_DATABASE_NAME}`;
    const testMongoUri = uri.toString();

    mongoClient = new MongoClient(testMongoUri);

    if (mongoClient.db().databaseName !== TEST_DATABASE_NAME) {
        throw new Error("Test database must be generator_transaction_test");
    }

    await mongoClient.connect();

    const hello = await db().command({ hello: 1 });
    if (!hello.setName || !hello.isWritablePrimary) {
        throw new Error(
            "Transaction tests require a writable Replica Set primary",
        );
    }

    await db().dropDatabase();
    databaseInitialized = true;
    storageDir = await mkdtemp(join(tmpdir(), "generator-transaction-test-"));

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

    app.useBodyParser("json", { limit: JSON_BODY_LIMIT });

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

    app.enableCors({ origin: FRONTEND_ORIGIN, credentials: true });
    await app.listen(0, "127.0.0.1");

    const address = app.getHttpServer().address();
    if (!address || typeof address === "string") {
        throw new Error("Failed to determine test server port");
    }

    baseUrl = `http://127.0.0.1:${address.port}`;
    await authenticate(adminClient);
}, 30_000);

afterAll(async () => {
    try {
        if (app) await app.close();
    } finally {
        try {
            if (sessionStore) await sessionStore.close();
        } finally {
            try {
                if (mongoClient && databaseInitialized)
                    await db().dropDatabase();
            } finally {
                try {
                    if (mongoClient) await mongoClient.close();
                } finally {
                    try {
                        if (storageDir)
                            await rm(storageDir, {
                                recursive: true,
                                force: true,
                            });
                    } finally {
                        vi.unstubAllEnvs();
                    }
                }
            }
        }
    }
}, 30_000);

describe("MongoDB transaction integration", () => {
    test("Memo 생성 중 이미지 역참조 갱신 실패 시 롤백", async () => {
        const image = await uploadImage();

        await expectRollback("imageReferences", "updateOne", 1, () =>
            createMemo({
                title: "Create rollback",
                content: imageMarkdown(image),
                isPublic: true,
            }),
        );

        expect(await getMemoRefs(image.imageId)).toEqual([]);
        expect(await readFile(join(storageDir, image.imageId))).toEqual(
            PNG_IMAGE,
        );
    });

    test("두 번째 이미지 역참조 갱신 실패 시 이전 갱신까지 롤백", async () => {
        const imageA = await uploadImage();
        const imageB = await uploadImage();

        await expectRollback("imageReferences", "updateOne", 2, () =>
            createMemo({
                title: "Multiple image rollback",
                content: [imageMarkdown(imageA), imageMarkdown(imageB)].join(
                    "\n\n",
                ),
                isPublic: true,
            }),
        );

        expect(await getMemoRefs(imageA.imageId)).toEqual([]);
        expect(await getMemoRefs(imageB.imageId)).toEqual([]);
    });

    test("Memo 수정 실패 시 기존 내용과 이미지 역참조 유지", async () => {
        const imageA = await uploadImage();
        const imageB = await uploadImage();
        const memo = await createMemo({
            title: "Before update",
            content: imageMarkdown(imageA),
            isPublic: true,
        });

        await expectRollback("imageReferences", "updateOne", 2, () =>
            updateMemo(memo.id, {
                title: "After update",
                content: imageMarkdown(imageB),
                isPublic: false,
            }),
        );

        expect(await getMemoRefs(imageA.imageId)).toEqual([memo.id]);
        expect(await getMemoRefs(imageB.imageId)).toEqual([]);
    });

    test("Memo 삭제 중 Folder 참조 제거 실패 시 롤백", async () => {
        const { memo } = await prepareDeletion();

        await expectRollback("folders", "updateMany", 1, () =>
            deleteMemo(memo.id),
        );
    });

    test("Memo 삭제 중 이미지 역참조 제거 실패 시 롤백", async () => {
        const { memo, imageA, imageB } = await prepareDeletion();

        await expectRollback("imageReferences", "updateOne", 2, () =>
            deleteMemo(memo.id),
        );

        expect(await getMemoRefs(imageA.imageId)).toEqual([memo.id]);
        expect(await getMemoRefs(imageB.imageId)).toEqual([memo.id]);
        expect(await readFile(join(storageDir, imageA.imageId))).toEqual(
            PNG_IMAGE,
        );
        expect(await readFile(join(storageDir, imageB.imageId))).toEqual(
            PNG_IMAGE,
        );
    });

    test("Folder 구성 저장 실패 시 memoIds와 Memo Version Key 롤백", async () => {
        const memoA = await createMemo({
            title: "Folder A",
            content: "A",
            isPublic: true,
        });
        const memoB = await createMemo({
            title: "Folder B",
            content: "B",
            isPublic: true,
        });
        const folder = await createFolder("Folder rollback", [memoA.id]);

        await expectRollback("folders", "findOneAndUpdate", 1, () =>
            updateFolderMemoIds(folder.id, [memoB.id, memoA.id]),
        );
    });

    test("존재하지 않는 Memo가 포함된 Folder 변경 시 전체 롤백", async () => {
        const memo = await createMemo({
            title: "Valid memo",
            content: "Content",
            isPublic: true,
        });
        const folder = await createFolder("Invalid reference rollback");
        const before = await snapshot();
        const missingId = new ObjectId().toHexString();

        await expect(
            updateFolderMemoIds(folder.id, [memo.id, missingId]),
        ).rejects.toThrow("Memo not found");
        expect(await snapshot()).toEqual(before);
    });

    test("서로 다른 Memo의 동시 이미지 참조 추가 및 제거 시 유실 없음", async () => {
        const image = await uploadImage();
        const memoA = await createMemo({
            title: "Concurrent A",
            content: imageMarkdown(image),
            isPublic: true,
        });
        const memoB = await createMemo({
            title: "Concurrent B",
            content: "Before",
            isPublic: true,
        });
        const memoC = await createMemo({
            title: "Concurrent C",
            content: imageMarkdown(image),
            isPublic: true,
        });

        const results = await Promise.allSettled([
            updateMemo(memoA.id, {
                title: memoA.title,
                content: "No image",
                isPublic: true,
            }),
            updateMemo(memoB.id, {
                title: memoB.title,
                content: imageMarkdown(image),
                isPublic: true,
            }),
        ]);

        for (const result of results) {
            if (result.status === "rejected") throw result.reason;
        }

        const refs = await getMemoRefs(image.imageId);
        expect(refs).toHaveLength(2);
        expect(new Set(refs)).toEqual(new Set([memoB.id, memoC.id]));
        expect(
            await db()
                .collection("memos")
                .findOne({ _id: new ObjectId(memoA.id) }),
        ).toMatchObject({ content: "No image" });
        expect(
            await db()
                .collection("memos")
                .findOne({ _id: new ObjectId(memoB.id) }),
        ).toMatchObject({ content: imageMarkdown(image) });
    }, 30_000);

    test("Memo 삭제와 Folder 구성 변경이 동시에 수행되어도 삭제된 참조가 남지 않음", async () => {
        const survivor = await createMemo({
            title: "Surviving memo",
            content: "Content",
            isPublic: true,
        });

        for (let i = 0; i < 5; i++) {
            const memo = await createMemo({
                title: `Concurrent deletion ${i}`,
                content: "Content",
                isPublic: true,
            });
            const folder = await createFolder(`Concurrent folder ${i}`, [
                survivor.id,
            ]);

            // 두 요청 모두 종료될 때까지 기다린 뒤 DB의 최종 상태를 검사한다.
            const [membership, deletion] = await Promise.allSettled([
                updateFolderMemoIds(folder.id, [survivor.id, memo.id]),
                deleteMemo(memo.id),
            ]);

            if (deletion.status === "rejected") throw deletion.reason;
            expect(deletion.value).toBe(true);

            if (membership.status === "rejected") {
                expect(String(membership.reason)).toContain("Memo not found");
            } else {
                expect(membership.value.memoIds).toEqual([
                    survivor.id,
                    memo.id,
                ]);
            }

            expect(
                await db()
                    .collection("memos")
                    .findOne({ _id: new ObjectId(memo.id) }),
            ).toBeNull();
            expect(
                await db()
                    .collection("folders")
                    .findOne({ _id: new ObjectId(folder.id) }),
            ).toMatchObject({ memoIds: [new ObjectId(survivor.id)] });
            expect(
                await db()
                    .collection("folders")
                    .countDocuments({ memoIds: new ObjectId(memo.id) }),
            ).toBe(0);
        }
    }, 30_000);
});
