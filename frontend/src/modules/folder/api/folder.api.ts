import { gql } from "graphql-request";

import { graphqlClient } from "@/app/graphql/client";
import type { Folder } from "../folder.types";

export async function getFolders(): Promise<Folder[]> {
    const result = await graphqlClient.request<{ folders: Folder[] }>(gql`
        query GetFolders {
            folders {
                id
                name
                isPublic
                memoIds
                createdAt
            }
        }
    `);

    return result.folders;
}

export async function getFolder(id: string): Promise<Folder | null> {
    const result = await graphqlClient.request<{ folder: Folder | null }>(
        gql`
            query GetFolder($id: ID!) {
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

    return result.folder;
}

export async function createFolder(
    name: string,
    isPublic: boolean,
): Promise<Folder> {
    const result = await graphqlClient.request<{ createFolder: Folder }>(
        gql`
            mutation CreateFolder($name: String!, $isPublic: Boolean!) {
                createFolder(name: $name, isPublic: $isPublic) {
                    id
                    name
                    isPublic
                    memoIds
                    createdAt
                }
            }
        `,
        { name, isPublic },
    );

    return result.createFolder;
}

export async function updateFolder(
    id: string,
    name: string,
    isPublic: boolean,
): Promise<Folder> {
    const result = await graphqlClient.request<{ updateFolder: Folder }>(
        gql`
            mutation UpdateFolder(
                $id: ID!
                $name: String!
                $isPublic: Boolean!
            ) {
                updateFolder(id: $id, name: $name, isPublic: $isPublic) {
                    id
                    name
                    isPublic
                    memoIds
                    createdAt
                }
            }
        `,
        { id, name, isPublic },
    );

    return result.updateFolder;
}

export async function updateFolderMemoIds(
    folderId: string,
    memoIds: string[],
): Promise<Folder> {
    const result = await graphqlClient.request<{ updateFolderMemoIds: Folder }>(
        gql`
            mutation UpdateFolderMemoIds($folderId: ID!, $memoIds: [ID!]!) {
                updateFolderMemoIds(folderId: $folderId, memoIds: $memoIds) {
                    id
                    name
                    isPublic
                    memoIds
                    createdAt
                }
            }
        `,
        { folderId, memoIds },
    );

    return result.updateFolderMemoIds;
}

export async function deleteFolder(id: string): Promise<boolean> {
    const result = await graphqlClient.request<{ deleteFolder: boolean }>(
        gql`
            mutation DeleteFolder($id: ID!) {
                deleteFolder(id: $id)
            }
        `,
        { id },
    );

    return result.deleteFolder;
}
