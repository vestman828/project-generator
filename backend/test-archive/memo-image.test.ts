import { afterAll, beforeAll, describe, expect, test, vi } from "vitest";

import { NestFactory } from "@nestjs/core";
import type { NestExpressApplication } from "@nestjs/platform-express";

import session from "express-session";
import MongoStore from "connect-mongo";

import { MongoClient } from "mongodb";
import type { ObjectId } from "mongodb";

import { randomBytes, scryptSync } from "node:crypto";
import { mkdtemp, readFile, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";

const TEST_DATABASE_NAME = "generator_memo_image_test";
const TEST_PASSWORD = process.env.TEST_ADMIN_PASSWORD!;

const SESSION_COOKIE_NAME = `${process.env.TEST_SESSION_COOKIE_PREFIX!}-memo-image-test.sid`;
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

type MemoInput = {
    title: string;
    content: string;
    isPublic: boolean;
};

type MemoResult = MemoInput & {
    id: string;
};

type ImageReferenceResult = {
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

async function authenticate(client: TestClient): Promise<void> {
    const rgb = await client.graphql<{
        verifyRgb: boolean;
    }>(`
        mutation ($input: VerifyRgbInput!) {
            verifyRgb(input: $input)
        }
    `, { input: TEST_RGB });

    expect(rgb.verifyRgb).toBe(true);

    const login = await client.graphql<{
        adminLogin: boolean;
    }>(
        `
        mutation ($password: String!) {
            adminLogin(password: $password)
        }
        `,
        {
            password: TEST_PASSWORD,
        },
    );

    expect(login.adminLogin).toBe(true);
}

async function uploadImage(): Promise<ImageResult> {
    const formData = new FormData();

    formData.append(
        "file",
        new Blob([new Uint8Array(PNG_IMAGE)], { type: "image/png" }),
        "test.png",
    );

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

async function createMemo(input: MemoInput): Promise<MemoResult> {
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
        { input },
    );

    return result.createMemo;
}

async function updateMemo(id: string, input: MemoInput): Promise<MemoResult> {
    const result = await adminClient.graphql<{
        updateMemo: MemoResult;
    }>(
        `
        mutation ($id: ID!, $input: UpdateMemoInput!) {
            updateMemo(id: $id, input: $input) {
                id
                title
                content
                isPublic
            }
        }
        `,
        { id, input },
    );

    return result.updateMemo;
}

async function findReference(
    imageId: string,
): Promise<ImageReferenceResult | null> {
    return mongoClient!
        .db(TEST_DATABASE_NAME)
        .collection<ImageReferenceResult>("imageReferences")
        .findOne({ imageId });
}

async function getMemoRefs(imageId: string): Promise<string[]> {
    const reference = await findReference(imageId);

    expect(reference).not.toBeNull();

    return reference!.memoRefs.map((id) => id.toHexString());
}

function imageMarkdown(image: ImageResult): string {
    return `![image](${image.path})`;
}

beforeAll(async () => {
    const uri = new URL(process.env.TEST_MONGODB_URI!);
    uri.pathname = `/${TEST_DATABASE_NAME}`;

    const testMongoUri = uri.toString();

    mongoClient = new MongoClient(testMongoUri);

    if (mongoClient.db().databaseName !== TEST_DATABASE_NAME) {
        throw new Error("Test database must be generator_memo_image_test");
    }

    await mongoClient.connect();

    await mongoClient.db(TEST_DATABASE_NAME).dropDatabase();

    databaseInitialized = true;

    storageDir = await mkdtemp(join(tmpdir(), "generator-memo-image-test-"));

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

describe("Memo image integration", () => {
    test("Memo 생성 시 이미지 역참조를 갱신한다", async () => {
        const image = await uploadImage();

        expect(await getMemoRefs(image.imageId)).toEqual([]);

        expect((await anonymousClient.request(image.path)).status).toBe(404);

        const memo = await createMemo({
            title: "Public Memo",
            content: imageMarkdown(image),
            isPublic: true,
        });

        expect(await getMemoRefs(image.imageId)).toEqual([memo.id]);

        const response = await anonymousClient.request(image.path);

        expect(response.status).toBe(200);

        expect(Buffer.from(await response.arrayBuffer())).toEqual(PNG_IMAGE);
    });

    test("동일 이미지가 반복되어도 Memo ID는 한 번만 저장된다", async () => {
        const image = await uploadImage();

        const memo = await createMemo({
            title: "Duplicate Image",
            content: [
                imageMarkdown(image),
                imageMarkdown(image),
                imageMarkdown(image),
            ].join("\n\n"),
            isPublic: true,
        });

        expect(await getMemoRefs(image.imageId)).toEqual([memo.id]);

        await updateMemo(memo.id, {
            title: memo.title,
            content: [imageMarkdown(image), imageMarkdown(image)].join("\n\n"),
            isPublic: true,
        });

        expect(await getMemoRefs(image.imageId)).toEqual([memo.id]);
    });

    test("Memo 수정 시 기존 이미지 참조와 새로운 이미지 참조를 반영한다", async () => {
        const imageA = await uploadImage();
        const imageB = await uploadImage();
        const imageC = await uploadImage();

        const memo = await createMemo({
            title: "Image Update",
            content: [imageMarkdown(imageA), imageMarkdown(imageB)].join(
                "\n\n",
            ),
            isPublic: true,
        });

        expect(await getMemoRefs(imageA.imageId)).toEqual([memo.id]);

        expect(await getMemoRefs(imageB.imageId)).toEqual([memo.id]);

        expect(await getMemoRefs(imageC.imageId)).toEqual([]);

        const newContent = [imageMarkdown(imageB), imageMarkdown(imageC)].join(
            "\n\n",
        );

        const updated = await updateMemo(memo.id, {
            title: memo.title,
            content: newContent,
            isPublic: true,
        });

        expect(updated.content).toBe(newContent);

        expect(await getMemoRefs(imageA.imageId)).toEqual([]);

        expect(await getMemoRefs(imageB.imageId)).toEqual([memo.id]);

        expect(await getMemoRefs(imageC.imageId)).toEqual([memo.id]);

        expect((await anonymousClient.request(imageA.path)).status).toBe(404);

        expect((await anonymousClient.request(imageB.path)).status).toBe(200);

        expect((await anonymousClient.request(imageC.path)).status).toBe(200);

        // 참조가 제거되어도 이미지 파일은 유지
        expect(await readFile(join(storageDir, imageA.imageId))).toEqual(
            PNG_IMAGE,
        );
    });

    test("여러 Memo가 동일 이미지를 참조할 수 있다", async () => {
        const image = await uploadImage();

        const publicMemo = await createMemo({
            title: "Public Memo",
            content: imageMarkdown(image),
            isPublic: true,
        });

        const privateMemo = await createMemo({
            title: "Private Memo",
            content: imageMarkdown(image),
            isPublic: false,
        });

        expect(new Set(await getMemoRefs(image.imageId))).toEqual(
            new Set([publicMemo.id, privateMemo.id]),
        );

        expect((await anonymousClient.request(image.path)).status).toBe(200);

        await updateMemo(publicMemo.id, {
            title: publicMemo.title,
            content: "# Removed image",
            isPublic: true,
        });

        expect(await getMemoRefs(image.imageId)).toEqual([privateMemo.id]);

        expect((await anonymousClient.request(image.path)).status).toBe(404);

        expect((await adminClient.request(image.path)).status).toBe(200);
    });

    test("Memo 공개 여부 변경이 이미지 접근 권한에 반영된다", async () => {
        const image = await uploadImage();

        const memo = await createMemo({
            title: "Visibility Test",
            content: imageMarkdown(image),
            isPublic: false,
        });

        expect(await getMemoRefs(image.imageId)).toEqual([memo.id]);

        expect((await anonymousClient.request(image.path)).status).toBe(404);

        await updateMemo(memo.id, {
            title: memo.title,
            content: memo.content,
            isPublic: true,
        });

        expect(await getMemoRefs(image.imageId)).toEqual([memo.id]);

        expect((await anonymousClient.request(image.path)).status).toBe(200);

        await updateMemo(memo.id, {
            title: memo.title,
            content: memo.content,
            isPublic: false,
        });

        expect((await anonymousClient.request(image.path)).status).toBe(404);

        expect((await adminClient.request(image.path)).status).toBe(200);
    });

    test("외부 이미지와 코드 블록의 이미지 예제는 역참조 대상에서 제외된다", async () => {
        const actualImage = await uploadImage();
        const referenceImage = await uploadImage();
        const codeBlockImage = await uploadImage();
        const inlineCodeImage = await uploadImage();

        const content = [
            imageMarkdown(actualImage),

            "![reference][local-image]",
            `[local-image]: ${referenceImage.path}`,

            "![external](https://example.com/image.png)",

            "```md",
            imageMarkdown(codeBlockImage),
            "```",

            "`" + imageMarkdown(inlineCodeImage) + "`",
        ].join("\n\n");

        const memo = await createMemo({
            title: "Markdown Image Parsing",
            content,
            isPublic: true,
        });

        expect(await getMemoRefs(actualImage.imageId)).toEqual([memo.id]);

        expect(await getMemoRefs(referenceImage.imageId)).toEqual([memo.id]);

        expect(await getMemoRefs(codeBlockImage.imageId)).toEqual([]);

        expect(await getMemoRefs(inlineCodeImage.imageId)).toEqual([]);
    });

    test("서로 다른 Memo의 동시 이미지 참조 갱신이 유실되지 않는다", async () => {
        const image = await uploadImage();

        const memos = await Promise.all([
            createMemo({
                title: "Concurrent Memo A",
                content: imageMarkdown(image),
                isPublic: true,
            }),

            createMemo({
                title: "Concurrent Memo B",
                content: imageMarkdown(image),
                isPublic: true,
            }),
        ]);

        expect(new Set(await getMemoRefs(image.imageId))).toEqual(
            new Set(memos.map((memo) => memo.id)),
        );
    });

    test("모든 이미지 참조를 제거해도 Document와 파일은 유지된다", async () => {
        const image = await uploadImage();

        const memo = await createMemo({
            title: "Remove All Images",
            content: imageMarkdown(image),
            isPublic: true,
        });

        await updateMemo(memo.id, {
            title: memo.title,
            content: "# No images",
            isPublic: true,
        });

        expect(await findReference(image.imageId)).toMatchObject({
            imageId: image.imageId,
            memoRefs: [],
        });

        expect(await readFile(join(storageDir, image.imageId))).toEqual(
            PNG_IMAGE,
        );

        expect((await anonymousClient.request(image.path)).status).toBe(404);

        expect((await adminClient.request(image.path)).status).toBe(200);
    });
});
