import { afterAll, beforeAll, describe, expect, test, vi } from "vitest";

import { NestFactory } from "@nestjs/core";
import type { NestExpressApplication } from "@nestjs/platform-express";

import session from "express-session";
import MongoStore from "connect-mongo";
import { MongoClient } from "mongodb";
import { Types } from "mongoose";

import { randomBytes, scryptSync } from "node:crypto";
import { mkdtemp, readdir, readFile, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";

import { ImageReferenceRepository } from "../src/modules/media/image-reference.repository";
import { MAX_IMAGE_BYTES } from "../src/modules/media/media.service";

const TEST_DATABASE_NAME = "generator_media_test";
const TEST_PASSWORD = process.env.TEST_ADMIN_PASSWORD!;

const SESSION_COOKIE_NAME = `${process.env.TEST_SESSION_COOKIE_PREFIX!}-media-test.sid`;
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

let imageReferenceRepository: ImageReferenceRepository;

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
    isPublic: boolean;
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

    async upload(
        buffer: Buffer,
        filename: string,
        includeHeader = true,
    ): Promise<Response> {
        const formData = new FormData();

        formData.append("file", new Blob([new Uint8Array(buffer)]), filename);

        const headers: Record<string, string> = {};

        if (includeHeader) {
            headers["x-requested-with"] = "ProjectGenerator";
        }

        return this.request("/media/images", {
            method: "POST",
            headers,
            body: formData,
        });
    }
}

function createPasswordHash(): string {
    const salt = randomBytes(16);
    const hash = scryptSync(TEST_PASSWORD, salt, 64);

    return `${salt.toString("hex")}:${hash.toString("hex")}`;
}

async function verifyRgb(client: TestClient): Promise<void> {
    const result = await client.graphql<{
        verifyRgb: boolean;
    }>(`
        mutation ($input: VerifyRgbInput!) {
            verifyRgb(input: $input)
        }
    `, { input: TEST_RGB });

    expect(result.verifyRgb).toBe(true);
}

async function authenticate(client: TestClient): Promise<void> {
    await verifyRgb(client);

    const result = await client.graphql<{
        adminLogin: boolean;
    }>(
        `
        mutation ($password: String!) {
            adminLogin(password: $password)
        }
        `,
        { password: TEST_PASSWORD },
    );

    expect(result.adminLogin).toBe(true);
}

async function createMemo(
    client: TestClient,
    title: string,
    isPublic: boolean,
): Promise<MemoResult> {
    const result = await client.graphql<{
        createMemo: MemoResult;
    }>(
        `
        mutation ($input: CreateMemoInput!) {
            createMemo(input: $input) {
                id
                title
                isPublic
            }
        }
        `,
        {
            input: {
                title,
                content: "# " + title,
                isPublic,
            },
        },
    );

    return result.createMemo;
}

async function uploadImage(
    buffer: Buffer = PNG_IMAGE,
    filename = "test.png",
): Promise<ImageResult> {
    const response = await adminClient.upload(buffer, filename);

    expect(response.status).toBe(201);

    return (await response.json()) as ImageResult;
}

async function findReference(imageId: string) {
    return mongoClient!
        .db(TEST_DATABASE_NAME)
        .collection("imageReferences")
        .findOne({ imageId });
}

const adminClient = new TestClient();
const anonymousClient = new TestClient();
const rgbOnlyClient = new TestClient();

let publicMemo: MemoResult;
let privateMemo: MemoResult;

beforeAll(async () => {
    const uri = new URL(process.env.TEST_MONGODB_URI!);
    uri.pathname = `/${TEST_DATABASE_NAME}`;

    const testMongoUri = uri.toString();

    mongoClient = new MongoClient(testMongoUri);

    if (mongoClient.db().databaseName !== TEST_DATABASE_NAME) {
        throw new Error("Test database must be generator_media_test");
    }

    await mongoClient.connect();
    await mongoClient.db(TEST_DATABASE_NAME).dropDatabase();

    databaseInitialized = true;

    storageDir = await mkdtemp(join(tmpdir(), "generator-media-test-"));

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

    imageReferenceRepository = app.get(ImageReferenceRepository);

    await authenticate(adminClient);
    await verifyRgb(rgbOnlyClient);

    publicMemo = await createMemo(adminClient, "Public Memo", true);

    privateMemo = await createMemo(adminClient, "Private Memo", false);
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

describe("Media integration", () => {
    test("PNG 이미지 업로드 및 ImageReference 생성", async () => {
        const image = await uploadImage();

        expect(image.imageId).toMatch(/\.png$/);

        expect(image.path).toBe(`/media/images/${image.imageId}`);

        expect(await readFile(join(storageDir, image.imageId))).toEqual(
            PNG_IMAGE,
        );

        const reference = await findReference(image.imageId);

        expect(reference).toMatchObject({
            imageId: image.imageId,
            memoRefs: [],
        });
    });

    test("GIF 이미지 업로드", async () => {
        const image = await uploadImage(GIF_IMAGE, "test.gif");

        expect(image.imageId).toMatch(/\.gif$/);

        expect(await readFile(join(storageDir, image.imageId))).toEqual(
            GIF_IMAGE,
        );

        expect(await findReference(image.imageId)).toMatchObject({
            imageId: image.imageId,
            memoRefs: [],
        });
    });

    test("비관리자의 이미지 업로드 차단", async () => {
        const filesBefore = await readdir(storageDir);

        for (const client of [anonymousClient, rgbOnlyClient]) {
            const response = await client.upload(PNG_IMAGE, "denied.png");

            expect(response.status).toBe(403);
        }

        expect((await readdir(storageDir)).sort()).toEqual(filesBefore.sort());
    });

    test("필수 요청 헤더가 없는 업로드 차단", async () => {
        const response = await adminClient.upload(PNG_IMAGE, "test.png", false);

        expect(response.status).toBe(403);
    });

    test("이미지가 아닌 파일 업로드 차단", async () => {
        const filesBefore = await readdir(storageDir);

        const response = await adminClient.upload(
            Buffer.from("Not an image"),
            "fake.png",
        );

        expect(response.status).toBe(400);

        expect((await readdir(storageDir)).sort()).toEqual(filesBefore.sort());
    });

    test("25MB 초과 이미지 업로드 차단", async () => {
        const filesBefore = await readdir(storageDir);

        const buffer = Buffer.alloc(MAX_IMAGE_BYTES + 1);
        PNG_IMAGE.copy(buffer);

        const response = await adminClient.upload(buffer, "large.png");

        expect([400, 413]).toContain(response.status);

        expect((await readdir(storageDir)).sort()).toEqual(filesBefore.sort());
    }, 15_000);

    test("관리자는 참조 Memo가 없는 이미지도 조회 가능", async () => {
        const image = await uploadImage();

        const response = await adminClient.request(image.path);

        expect(response.status).toBe(200);

        expect(response.headers.get("content-type")).toBe("image/png");

        expect(Buffer.from(await response.arrayBuffer())).toEqual(PNG_IMAGE);
    });

    test("비관리자는 참조 Memo가 없는 이미지 조회 불가", async () => {
        const image = await uploadImage();

        for (const client of [anonymousClient, rgbOnlyClient]) {
            const response = await client.request(image.path);

            expect(response.status).toBe(404);
        }
    });

    test("이미지의 memoRefs 갱신", async () => {
        const image = await uploadImage();

        const memoIds = [
            new Types.ObjectId(publicMemo.id),
            new Types.ObjectId(privateMemo.id),
        ];

        const reference = await imageReferenceRepository.updateReferences(
            image.imageId,
            memoIds,
        );

        expect(reference?.memoRefs.map((id) => id.toString())).toEqual([
            publicMemo.id,
            privateMemo.id,
        ]);

        const stored = await imageReferenceRepository.findMemoRefs(
            image.imageId,
        );

        expect(stored.map((id) => id.toString())).toEqual([
            publicMemo.id,
            privateMemo.id,
        ]);
    });

    test("비공개 Memo에서만 참조하는 이미지의 접근 제한", async () => {
        const image = await uploadImage();

        await imageReferenceRepository.updateReferences(image.imageId, [
            new Types.ObjectId(privateMemo.id),
        ]);

        expect((await adminClient.request(image.path)).status).toBe(200);

        for (const client of [anonymousClient, rgbOnlyClient]) {
            expect((await client.request(image.path)).status).toBe(404);
        }
    });

    test("공개 Memo에서 참조하는 이미지 열람", async () => {
        const image = await uploadImage();

        await imageReferenceRepository.updateReferences(image.imageId, [
            new Types.ObjectId(publicMemo.id),
            new Types.ObjectId(privateMemo.id),
        ]);

        const response = await anonymousClient.request(image.path);

        expect(response.status).toBe(200);

        expect(Buffer.from(await response.arrayBuffer())).toEqual(PNG_IMAGE);
    });

    test("이미지 참조 제거 이후 Document와 파일 유지", async () => {
        const image = await uploadImage();

        await imageReferenceRepository.updateReferences(image.imageId, [
            new Types.ObjectId(publicMemo.id),
        ]);

        expect((await anonymousClient.request(image.path)).status).toBe(200);

        await imageReferenceRepository.updateReferences(image.imageId, []);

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

    test("존재하지 않는 이미지 조회 실패", async () => {
        const response = await adminClient.request(
            "/media/images/00000000-0000-0000-0000-000000000000.png",
        );

        expect(response.status).toBe(404);
    });
});
