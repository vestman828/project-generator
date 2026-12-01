import { afterAll, beforeAll, describe, expect, test, vi } from "vitest";

import { NestFactory } from "@nestjs/core";
import type { NestExpressApplication } from "@nestjs/platform-express";

import session from "express-session";
import MongoStore from "connect-mongo";
import { MongoClient, ObjectId } from "mongodb";

import { randomBytes, randomUUID, scryptSync } from "node:crypto";
import { access, mkdtemp, readFile, writeFile, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";

const TEST_DATABASE_NAME = "generator_delete_test";
const TEST_PASSWORD = process.env.TEST_ADMIN_PASSWORD!;

const SESSION_COOKIE_NAME = `${process.env.TEST_SESSION_COOKIE_PREFIX!}-delete-test.sid`;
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

type UploadedImage = {
    imageId: string;
    path: string;
};

type ImageReferenceResult = {
    imageId: string;
    memoRefs: string[];
};

type ImageReferenceDocument = {
    imageId: string;
    memoRefs: ObjectId[];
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

async function uploadImage(): Promise<UploadedImage> {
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

    return (await response.json()) as UploadedImage;
}

async function listImages(
    client: TestClient = adminClient,
): Promise<ImageReferenceResult[]> {
    const result = await client.graphql<{
        images: ImageReferenceResult[];
    }>(`
        query {
            images {
                imageId
                memoRefs
            }
        }
    `);

    return result.images;
}

async function deleteImage(
    imageId: string,
    client: TestClient = adminClient,
): Promise<boolean> {
    const result = await client.graphql<{ deleteImage: boolean }>(
        `
        mutation ($imageId: ID!) {
            deleteImage(imageId: $imageId)
        }
        `,
        { imageId },
    );

    return result.deleteImage;
}

async function createMemo(
    title: string,
    content: string,
    isPublic = true,
): Promise<MemoResult> {
    const result = await adminClient.graphql<{ createMemo: MemoResult }>(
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
    id: string,
    client: TestClient = adminClient,
): Promise<MemoResult | null> {
    const result = await client.graphql<{ memo: MemoResult | null }>(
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

async function deleteMemo(
    id: string,
    client: TestClient = adminClient,
): Promise<boolean> {
    const result = await client.graphql<{ deleteMemo: boolean }>(
        `
        mutation ($id: ID!) {
            deleteMemo(id: $id)
        }
        `,
        { id },
    );

    return result.deleteMemo;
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
            updateFolderMemoIds(folderId: $folderId, memoIds: $memoIds) {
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

async function getFolder(id: string): Promise<FolderResult | null> {
    const result = await adminClient.graphql<{
        folder: FolderResult | null;
    }>(
        `
        query ($id: ID!) {
            folder(id: $id) {
                id
                name
                isPublic
                memoIds
            }
        }
        `,
        { id },
    );

    return result.folder;
}

async function findReference(
    imageId: string,
): Promise<ImageReferenceDocument | null> {
    return mongoClient!
        .db(TEST_DATABASE_NAME)
        .collection<ImageReferenceDocument>("imageReferences")
        .findOne({ imageId });
}

async function getMemoRefs(imageId: string): Promise<string[]> {
    const reference = await findReference(imageId);

    expect(reference).not.toBeNull();

    return reference!.memoRefs.map((id) => id.toHexString());
}

function imageMarkdown(image: UploadedImage): string {
    return `![image](${image.path})`;
}

beforeAll(async () => {
    const uri = new URL(process.env.TEST_MONGODB_URI!);
    uri.pathname = `/${TEST_DATABASE_NAME}`;

    const testMongoUri = uri.toString();

    mongoClient = new MongoClient(testMongoUri);

    if (mongoClient.db().databaseName !== TEST_DATABASE_NAME) {
        throw new Error("Test database must be generator_delete_test");
    }

    await mongoClient.connect();
    await mongoClient.db(TEST_DATABASE_NAME).dropDatabase();

    databaseInitialized = true;

    storageDir = await mkdtemp(join(tmpdir(), "generator-delete-test-"));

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

describe("Image management and Memo deletion", () => {
    test("이미지가 없는 경우 빈 목록 반환", async () => {
        expect(await listImages()).toEqual([]);
    });

    test("참조 및 미참조 이미지 목록과 memoRefs 조회", async () => {
        const referencedImage = await uploadImage();
        const unreferencedImage = await uploadImage();

        const publicMemo = await createMemo(
            "Public Image Memo",
            imageMarkdown(referencedImage),
            true,
        );

        const privateMemo = await createMemo(
            "Private Image Memo",
            imageMarkdown(referencedImage),
            false,
        );

        const images = await listImages();

        const referenced = images.find(
            (image) => image.imageId === referencedImage.imageId,
        );

        const unreferenced = images.find(
            (image) => image.imageId === unreferencedImage.imageId,
        );

        expect(referenced).toBeDefined();

        expect(new Set(referenced!.memoRefs)).toEqual(
            new Set([publicMemo.id, privateMemo.id]),
        );

        expect(unreferenced).toEqual({
            imageId: unreferencedImage.imageId,
            memoRefs: [],
        });
    });

    test("이미지 목록은 실제 저장된 파일을 기준으로 구성된다", async () => {
        const imageId = `${randomUUID()}.png`;

        // Document 없이 파일만 존재하는 경우
        await writeFile(join(storageDir, imageId), PNG_IMAGE);

        expect(await findReference(imageId)).toBeNull();

        // Document만 존재하고 파일은 없는 경우
        const missingImage = await uploadImage();

        await rm(join(storageDir, missingImage.imageId));

        const images = await listImages();

        expect(images).toContainEqual({
            imageId,
            memoRefs: [],
        });

        expect(
            images.some((image) => image.imageId === missingImage.imageId),
        ).toBe(false);
    });

    test("비관리자의 이미지 목록 조회와 이미지 및 Memo 삭제 차단", async () => {
        const image = await uploadImage();

        const memo = await createMemo("Access Control", imageMarkdown(image));

        for (const client of [anonymousClient, rgbOnlyClient]) {
            await expect(listImages(client)).rejects.toThrow(
                "Administrator authentication required",
            );

            await expect(deleteImage(image.imageId, client)).rejects.toThrow(
                "Administrator authentication required",
            );

            await expect(deleteMemo(memo.id, client)).rejects.toThrow(
                "Administrator authentication required",
            );
        }

        expect(await getMemo(memo.id)).not.toBeNull();

        expect(await readFile(join(storageDir, image.imageId))).toEqual(
            PNG_IMAGE,
        );

        expect(await getMemoRefs(image.imageId)).toEqual([memo.id]);
    });

    test("참조되지 않는 이미지 삭제", async () => {
        const image = await uploadImage();

        expect(await deleteImage(image.imageId)).toBe(true);

        expect(await findReference(image.imageId)).toBeNull();

        await expect(
            access(join(storageDir, image.imageId)),
        ).rejects.toMatchObject({ code: "ENOENT" });

        expect(
            (await listImages()).some((item) => item.imageId === image.imageId),
        ).toBe(false);
    });

    test("참조 중인 이미지 삭제 이후 Memo 원문 유지", async () => {
        const image = await uploadImage();
        const content = imageMarkdown(image);

        const memo = await createMemo("Referenced Image", content, true);

        expect((await anonymousClient.request(image.path)).status).toBe(200);

        expect(await deleteImage(image.imageId)).toBe(true);

        expect(await findReference(image.imageId)).toBeNull();

        await expect(
            access(join(storageDir, image.imageId)),
        ).rejects.toMatchObject({ code: "ENOENT" });

        expect((await getMemo(memo.id))?.content).toBe(content);

        expect((await adminClient.request(image.path)).status).toBe(404);

        expect((await anonymousClient.request(image.path)).status).toBe(404);

        // 삭제된 이미지를 참조하는 Memo도 삭제할 수 있어야 함
        expect(await deleteMemo(memo.id)).toBe(true);
        expect(await getMemo(memo.id)).toBeNull();
    });

    test("유효하지 않은 이미지 삭제 요청 거부", async () => {
        await expect(deleteImage("../../.env")).rejects.toThrow(
            "Invalid image ID",
        );

        await expect(
            deleteImage("https://example.com/image.png"),
        ).rejects.toThrow("Invalid image ID");

        await expect(deleteImage(`${randomUUID()}.png`)).rejects.toThrow(
            "Image not found",
        );
    });

    test("Memo 삭제 시 해당 Memo의 참조만 제거", async () => {
        const sharedImage = await uploadImage();
        const exclusiveImage = await uploadImage();

        const memoA = await createMemo("Memo A", "# Memo A");

        const targetMemo = await createMemo(
            "Target Memo",
            [imageMarkdown(sharedImage), imageMarkdown(exclusiveImage)].join(
                "\n\n",
            ),
            true,
        );

        const memoB = await createMemo(
            "Memo B",
            imageMarkdown(sharedImage),
            false,
        );

        const folderA = await createFolder("Folder A", true, [
            memoA.id,
            targetMemo.id,
            memoB.id,
        ]);

        const folderB = await createFolder("Folder B", false, [targetMemo.id]);

        const unrelatedFolder = await createFolder("Unrelated Folder", true, [
            memoB.id,
            memoA.id,
        ]);

        expect(await deleteMemo(targetMemo.id)).toBe(true);

        expect(await getMemo(targetMemo.id)).toBeNull();
        expect(await getMemo(targetMemo.id, anonymousClient)).toBeNull();

        expect(await getMemo(memoA.id)).not.toBeNull();
        expect(await getMemo(memoB.id)).not.toBeNull();

        // Folder에서는 삭제된 Memo ID만 제거
        expect((await getFolder(folderA.id))?.memoIds).toEqual([
            memoA.id,
            memoB.id,
        ]);

        expect((await getFolder(folderB.id))?.memoIds).toEqual([]);

        expect((await getFolder(unrelatedFolder.id))?.memoIds).toEqual([
            memoB.id,
            memoA.id,
        ]);

        // 이미지의 역참조에서도 삭제된 Memo ID만 제거
        expect(await getMemoRefs(sharedImage.imageId)).toEqual([memoB.id]);

        expect(await getMemoRefs(exclusiveImage.imageId)).toEqual([]);

        // 실제 이미지 파일은 유지
        expect(await readFile(join(storageDir, sharedImage.imageId))).toEqual(
            PNG_IMAGE,
        );

        expect(
            await readFile(join(storageDir, exclusiveImage.imageId)),
        ).toEqual(PNG_IMAGE);

        // 비공개 참조만 남거나 참조가 없으면 공개 접근 차단
        expect((await anonymousClient.request(sharedImage.path)).status).toBe(
            404,
        );

        expect(
            (await anonymousClient.request(exclusiveImage.path)).status,
        ).toBe(404);

        expect((await adminClient.request(sharedImage.path)).status).toBe(200);

        expect((await adminClient.request(exclusiveImage.path)).status).toBe(
            200,
        );

        const images = await listImages();

        expect(
            images.find((image) => image.imageId === sharedImage.imageId)
                ?.memoRefs,
        ).toEqual([memoB.id]);

        expect(
            images.find((image) => image.imageId === exclusiveImage.imageId)
                ?.memoRefs,
        ).toEqual([]);
    });

    test("존재하지 않는 Memo 삭제 요청 거부", async () => {
        const id = new ObjectId().toHexString();

        await expect(deleteMemo(id)).rejects.toThrow("Memo not found");
    });
});
