import { gql } from "graphql-request";

import { graphqlClient } from "@/app/graphql/client";
import type { Memo, MemoSummary, MemoInput } from "../memo.types";

export async function getMemos(): Promise<MemoSummary[]> {
    const result = await graphqlClient.request<{ memos: MemoSummary[] }>(gql`
        query GetMemos {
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

export async function getMemo(id: string): Promise<Memo | null> {
    const result = await graphqlClient.request<{ memo: Memo | null }>(
        gql`
            query GetMemo($id: ID!) {
                memo(id: $id) {
                    id
                    title
                    content
                    isPublic
                    createdAt
                    updatedAt
                }
            }
        `,
        { id },
    );

    return result.memo;
}

export async function createMemo(input: MemoInput): Promise<Memo> {
    const result = await graphqlClient.request<{ createMemo: Memo }>(
        gql`
            mutation CreateMemo($input: CreateMemoInput!) {
                createMemo(input: $input) {
                    id
                    title
                    content
                    isPublic
                    createdAt
                    updatedAt
                }
            }
        `,
        { input },
    );

    return result.createMemo;
}

export async function updateMemo(id: string, input: MemoInput): Promise<Memo> {
    const result = await graphqlClient.request<{ updateMemo: Memo }>(
        gql`
            mutation UpdateMemo($id: ID!, $input: UpdateMemoInput!) {
                updateMemo(id: $id, input: $input) {
                    id
                    title
                    content
                    isPublic
                    createdAt
                    updatedAt
                }
            }
        `,
        { id, input },
    );

    return result.updateMemo;
}

export async function deleteMemo(id: string): Promise<boolean> {
    const result = await graphqlClient.request<{ deleteMemo: boolean }>(
        gql`
            mutation DeleteMemo($id: ID!) {
                deleteMemo(id: $id)
            }
        `,
        { id },
    );

    return result.deleteMemo;
}
