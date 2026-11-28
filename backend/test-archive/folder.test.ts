import { afterAll, beforeAll, describe, expect, test, vi } from "vitest";

import { NestFactory } from "@nestjs/core";
import type { NestExpressApplication } from "@nestjs/platform-express";

import session from "express-session";
import MongoStore from "connect-mongo";
import { MongoClient } from "mongodb";
import { Types } from "mongoose";
import { randomBytes, scryptSync } from "node:crypto";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";

const TEST_DATABASE_NAME = "generator_test";
const TEST_PASSWORD = process.env.TEST_ADMIN_PASSWORD!;
const SESSION_COOKIE_NAME = `${process.env.TEST_SESSION_COOKIE_PREFIX!}-test.sid`;
const SESSION_SECRET = process.env.TEST_SESSION_SECRET!;

const SESSION_TTL = Number(process.env.TEST_SESSION_TTL_SECONDS);
const FRONTEND_ORIGIN = process.env.TEST_FRONTEND_ORIGIN!;
const JSON_BODY_LIMIT = process.env.TEST_JSON_BODY_LIMIT!;

const TEST_RGB = {
    r: Number(process.env.TEST_ADMIN_RGB_R),
    g: Number(process.env.TEST_ADMIN_RGB_G),
    b: Number(process.env.TEST_ADMIN_RGB_B),
};

let app: NestExpressApplication | undefined;
let mongoClient: MongoClient | undefined;
let sessionStore: MongoStore | undefined;

let databaseInitialized = false;
let storageDir = "";
let graphqlUrl = "";

type GraphQLResponse<T> = {
    data?: T | null;
    errors?: { message: string }[];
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
    createdAt: string;
};

class GraphQLClient {
    private cookie?: string;

    async request<T = unknown>(
        query: string,
        variables?: Record<string, unknown>,
    ): Promise<GraphQLResponse<T>> {
        const headers: Record<string, string> = {
            "content-type": "application/json",
        };

        if (this.cookie) {
            headers.cookie = this.cookie;
        }

        const response = await fetch(graphqlUrl, {
            method: "POST",
            headers,
            body: JSON.stringify({
                query,
                variables,
            }),
        });

        const setCookie = response.headers.get("set-cookie");

        if (setCookie) {
            const cookie = setCookie.split(";")[0];
            const separator = cookie.indexOf("=");

            if (separator !== -1) {
                this.cookie = cookie.slice(separator + 1) ? cookie : undefined;
            }
        }

        return (await response.json()) as GraphQLResponse<T>;
    }
}

function getData<T>(response: GraphQLResponse<T>): T {
    if (response.errors?.length) {
        throw new Error(
            response.errors.map((error) => error.message).join("\n"),
        );
    }

    expect(response.data).toBeDefined();
    expect(response.data).not.toBeNull();

    return response.data as T;
}

function expectGraphQLError(
    response: GraphQLResponse<unknown>,
    message: string,
): void {
    expect(
        response.errors?.some((error) => error.message.includes(message)),
    ).toBe(true);
}

function createPasswordHash(): string {
    const salt = randomBytes(16);
    const hash = scryptSync(TEST_PASSWORD, salt, 64);

    return `${salt.toString("hex")}:${hash.toString("hex")}`;
}

async function authenticate(client: GraphQLClient): Promise<void> {
    const rgb = getData(
        await client.request<{ verifyRgb: boolean }>(`
            mutation ($input: VerifyRgbInput!) {
                verifyRgb(input: $input)
            }
        `, { input: TEST_RGB }),
    );

    expect(rgb.verifyRgb).toBe(true);

    const login = getData(
        await client.request<{ adminLogin: boolean }>(
            `
            mutation ($password: String!) {
                adminLogin(password: $password)
            }
            `,
            {
                password: TEST_PASSWORD,
            },
        ),
    );

    expect(login.adminLogin).toBe(true);
}

async function createMemo(
    client: GraphQLClient,
    title: string,
    isPublic: boolean,
): Promise<MemoResult> {
    const response = await client.request<{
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
                content: "# " + title,
                isPublic,
            },
        },
    );

    return getData(response).createMemo;
}

async function listMemos(client: GraphQLClient): Promise<MemoResult[]> {
    const response = await client.request<{
        memos: MemoResult[];
    }>(`
        query {
            memos {
                id
                title
                content
                isPublic
            }
        }
    `);

    return getData(response).memos;
}

async function createFolder(
    client: GraphQLClient,
    name: string,
    isPublic: boolean,
): Promise<FolderResult> {
    const response = await client.request<{
        createFolder: FolderResult;
    }>(
        `
        mutation ($name: String!, $isPublic: Boolean!) {
            createFolder(
                name: $name
                isPublic: $isPublic
            ) {
                id
                name
                isPublic
                memoIds
                createdAt
            }
        }
        `,
        {
            name,
            isPublic,
        },
    );

    return getData(response).createFolder;
}

async function updateFolder(
    client: GraphQLClient,
    id: string,
    name: string,
    isPublic: boolean,
): Promise<FolderResult> {
    const response = await client.request<{
        updateFolder: FolderResult;
    }>(
        `
        mutation ($id: ID!, $name: String!, $isPublic: Boolean!) {
            updateFolder(
                id: $id
                name: $name
                isPublic: $isPublic
            ) {
                id
                name
                isPublic
                memoIds
                createdAt
            }
        }
        `,
        {
            id,
            name,
            isPublic,
        },
    );

    return getData(response).updateFolder;
}

async function updateFolderMemoIds(
    client: GraphQLClient,
    folderId: string,
    memoIds: string[],
): Promise<FolderResult> {
    const response = await client.request<{
        updateFolderMemoIds: FolderResult;
    }>(
        `
        mutation ($folderId: ID!, $memoIds: [ID!]!) {
            updateFolderMemoIds(
                folderId: $folderId
                memoIds: $memoIds
            ) {
                id
                name
                isPublic
                memoIds
                createdAt
            }
        }
        `,
        {
            folderId,
            memoIds,
        },
    );

    return getData(response).updateFolderMemoIds;
}

async function listFolders(client: GraphQLClient): Promise<FolderResult[]> {
    const response = await client.request<{
        folders: FolderResult[];
    }>(`
        query {
            folders {
                id
                name
                isPublic
                memoIds
                createdAt
            }
        }
    `);

    return getData(response).folders;
}

async function getFolder(
    client: GraphQLClient,
    id: string,
): Promise<FolderResult | null> {
    const response = await client.request<{
        folder: FolderResult | null;
    }>(
        `
        query ($id: ID!) {
            folder(id: $id) {
                id
                name
                isPublic
                memoIds
                createdAt
            }
        }
        `,
        { id },
    );

    return getData(response).folder;
}

async function deleteFolder(
    client: GraphQLClient,
    id: string,
): Promise<boolean> {
    const response = await client.request<{
        deleteFolder: boolean;
    }>(
        `
        mutation ($id: ID!) {
            deleteFolder(id: $id)
        }
        `,
        { id },
    );

    return getData(response).deleteFolder;
}

const adminClient = new GraphQLClient();
const anonymousClient = new GraphQLClient();
const rgbOnlyClient = new GraphQLClient();

let publicMemo1: MemoResult;
let privateMemo: MemoResult;
let publicMemo2: MemoResult;

let publicFolder: FolderResult;
let privateFolder: FolderResult;

beforeAll(async () => {
    const uri = new URL(process.env.TEST_MONGODB_URI!);
    uri.pathname = `/${TEST_DATABASE_NAME}`;

    const testMongoUri = uri.toString();

    mongoClient = new MongoClient(testMongoUri);

    // 개발 DB를 실수로 삭제하지 않도록 DB 이름 확인
    if (mongoClient.db().databaseName !== TEST_DATABASE_NAME) {
        throw new Error("Test database must be generator_test");
    }

    await mongoClient.connect();

    await mongoClient.db(TEST_DATABASE_NAME).dropDatabase();

    databaseInitialized = true;

    storageDir = await mkdtemp(join(tmpdir(), "generator-folder-test-"));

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

    graphqlUrl = `http://127.0.0.1:${address.port}/graphql`;

    await authenticate(adminClient);

    const rgb = getData(
        await rgbOnlyClient.request<{
            verifyRgb: boolean;
        }>(`
            mutation ($input: VerifyRgbInput!) {
                verifyRgb(input: $input)
            }
        `, { input: TEST_RGB }),
    );

    expect(rgb.verifyRgb).toBe(true);

    publicMemo1 = await createMemo(adminClient, "Public Memo 1", true);

    privateMemo = await createMemo(adminClient, "Private Memo", false);

    publicMemo2 = await createMemo(adminClient, "Public Memo 2", true);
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

describe("Folder integration", () => {
    test("빈 Folder 목록 조회", async () => {
        expect(await listFolders(adminClient)).toEqual([]);

        expect(await listFolders(anonymousClient)).toEqual([]);
    });

    test("공개 및 비공개 Folder 생성", async () => {
        publicFolder = await createFolder(adminClient, "Public Folder", true);

        privateFolder = await createFolder(
            adminClient,
            "Private Folder",
            false,
        );

        expect(publicFolder).toMatchObject({
            name: "Public Folder",
            isPublic: true,
            memoIds: [],
        });

        expect(privateFolder).toMatchObject({
            name: "Private Folder",
            isPublic: false,
            memoIds: [],
        });
    });

    test("관리자는 공개 및 비공개 Folder를 모두 조회", async () => {
        const folders = await listFolders(adminClient);

        expect(new Set(folders.map((folder) => folder.id))).toEqual(
            new Set([publicFolder.id, privateFolder.id]),
        );

        expect(await getFolder(adminClient, publicFolder.id)).not.toBeNull();

        expect(await getFolder(adminClient, privateFolder.id)).not.toBeNull();
    });

    test("비관리자는 공개 Folder만 조회", async () => {
        for (const client of [anonymousClient, rgbOnlyClient]) {
            const folders = await listFolders(client);

            expect(folders).toHaveLength(1);

            expect(folders[0].id).toBe(publicFolder.id);

            expect(await getFolder(client, publicFolder.id)).not.toBeNull();

            expect(await getFolder(client, privateFolder.id)).toBeNull();
        }
    });

    test("Folder 이름 및 공개 여부 변경", async () => {
        publicFolder = await updateFolder(
            adminClient,
            publicFolder.id,
            "Updated Folder",
            false,
        );

        expect(publicFolder.name).toBe("Updated Folder");

        expect(publicFolder.isPublic).toBe(false);

        expect(await listFolders(anonymousClient)).toEqual([]);

        expect(await getFolder(anonymousClient, publicFolder.id)).toBeNull();

        publicFolder = await updateFolder(
            adminClient,
            publicFolder.id,
            "Updated Folder",
            true,
        );

        expect(publicFolder.isPublic).toBe(true);

        expect(
            await getFolder(anonymousClient, publicFolder.id),
        ).not.toBeNull();
    });

    test("Folder에 Memo 추가 및 순서 유지", async () => {
        const memoIds = [publicMemo1.id, privateMemo.id, publicMemo2.id];

        publicFolder = await updateFolderMemoIds(
            adminClient,
            publicFolder.id,
            memoIds,
        );

        expect(publicFolder.memoIds).toEqual(memoIds);

        expect(
            (await getFolder(adminClient, publicFolder.id))?.memoIds,
        ).toEqual(memoIds);

        privateFolder = await updateFolderMemoIds(
            adminClient,
            privateFolder.id,
            [privateMemo.id, publicMemo1.id],
        );

        expect(privateFolder.memoIds).toEqual([privateMemo.id, publicMemo1.id]);
    });

    test("공개 Folder 내 비공개 Memo 필터링", async () => {
        for (const client of [anonymousClient, rgbOnlyClient]) {
            const folders = await listFolders(client);

            expect(folders).toHaveLength(1);

            expect(folders[0].memoIds).toEqual([
                publicMemo1.id,
                publicMemo2.id,
            ]);

            const folder = await getFolder(client, publicFolder.id);

            expect(folder?.memoIds).toEqual([publicMemo1.id, publicMemo2.id]);
        }

        const adminFolder = await getFolder(adminClient, publicFolder.id);

        expect(adminFolder?.memoIds).toEqual([
            publicMemo1.id,
            privateMemo.id,
            publicMemo2.id,
        ]);
    });

    test("Folder 내부 Memo 순서 변경 및 제거", async () => {
        publicFolder = await updateFolderMemoIds(adminClient, publicFolder.id, [
            publicMemo2.id,
            privateMemo.id,
            publicMemo1.id,
        ]);

        expect(publicFolder.memoIds).toEqual([
            publicMemo2.id,
            privateMemo.id,
            publicMemo1.id,
        ]);

        const anonymousFolder = await getFolder(
            anonymousClient,
            publicFolder.id,
        );

        expect(anonymousFolder?.memoIds).toEqual([
            publicMemo2.id,
            publicMemo1.id,
        ]);

        publicFolder = await updateFolderMemoIds(adminClient, publicFolder.id, [
            publicMemo2.id,
            publicMemo1.id,
        ]);

        expect(publicFolder.memoIds).toEqual([publicMemo2.id, publicMemo1.id]);

        expect(
            (await getFolder(adminClient, publicFolder.id))?.memoIds,
        ).toEqual([publicMemo2.id, publicMemo1.id]);

        // 다른 Folder의 소속 관계는 유지
        expect(
            (await getFolder(adminClient, privateFolder.id))?.memoIds,
        ).toEqual([privateMemo.id, publicMemo1.id]);

        expect(await listMemos(adminClient)).toHaveLength(3);
    });

    test("존재하지 않는 Memo를 Folder에 추가할 수 없음", async () => {
        const nonexistentId = new Types.ObjectId().toHexString();

        const response = await adminClient.request(
            `
            mutation ($folderId: ID!, $memoIds: [ID!]!) {
                updateFolderMemoIds(
                    folderId: $folderId
                    memoIds: $memoIds
                ) {
                    id
                    memoIds
                }
            }
            `,
            {
                folderId: publicFolder.id,
                memoIds: [publicMemo1.id, nonexistentId],
            },
        );

        expectGraphQLError(response, "Memo not found");

        expect(
            (await getFolder(adminClient, publicFolder.id))?.memoIds,
        ).toEqual([publicMemo2.id, publicMemo1.id]);
    });

    test("비관리자의 Folder Mutation 차단", async () => {
        for (const client of [anonymousClient, rgbOnlyClient]) {
            const createResponse = await client.request(`
                mutation {
                    createFolder(
                        name: "Denied Folder"
                        isPublic: true
                    ) {
                        id
                    }
                }
            `);

            expectGraphQLError(
                createResponse,
                "Administrator authentication required",
            );

            const updateResponse = await client.request(
                `
                mutation ($id: ID!) {
                    updateFolder(
                        id: $id
                        name: "Denied Update"
                        isPublic: false
                    ) {
                        id
                    }
                }
                `,
                {
                    id: publicFolder.id,
                },
            );

            expectGraphQLError(
                updateResponse,
                "Administrator authentication required",
            );

            const memoResponse = await client.request(
                `
                mutation ($id: ID!) {
                    updateFolderMemoIds(
                        folderId: $id
                        memoIds: []
                    ) {
                        id
                    }
                }
                `,
                {
                    id: publicFolder.id,
                },
            );

            expectGraphQLError(
                memoResponse,
                "Administrator authentication required",
            );

            const deleteResponse = await client.request(
                `
                mutation ($id: ID!) {
                    deleteFolder(id: $id)
                }
                `,
                {
                    id: publicFolder.id,
                },
            );

            expectGraphQLError(
                deleteResponse,
                "Administrator authentication required",
            );
        }
    });

    test("Folder 삭제 시 Memo와 다른 Folder의 참조 유지", async () => {
        expect(await deleteFolder(adminClient, publicFolder.id)).toBe(true);

        expect(await getFolder(adminClient, publicFolder.id)).toBeNull();

        const remainingFolders = await listFolders(adminClient);

        expect(remainingFolders).toHaveLength(1);

        expect(remainingFolders[0].id).toBe(privateFolder.id);

        expect(remainingFolders[0].memoIds).toEqual([
            privateMemo.id,
            publicMemo1.id,
        ]);

        const memos = await listMemos(adminClient);

        expect(new Set(memos.map((memo) => memo.id))).toEqual(
            new Set([publicMemo1.id, privateMemo.id, publicMemo2.id]),
        );

        expect(await deleteFolder(adminClient, privateFolder.id)).toBe(true);

        expect(await listFolders(adminClient)).toEqual([]);

        expect(await listMemos(adminClient)).toHaveLength(3);
    });
});
