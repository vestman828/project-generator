export interface MemoSummary {
    id: string;
    title: string;
    isPublic: boolean;
    createdAt: string;
}

export interface Memo extends MemoSummary {
    content: string;
    updatedAt: string;
}

export interface MemoInput {
    title: string;
    content: string;
    isPublic: boolean;
}
