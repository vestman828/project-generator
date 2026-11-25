import {
    BadRequestException,
    Injectable,
    NotFoundException,
} from "@nestjs/common";
import { Types } from "mongoose";

import { CreateMemoInput } from "./dto/create-memo.input";
import { UpdateMemoInput } from "./dto/update-memo.input";

import { MemoRepository } from "./memo.repository";
import { MemoDocument } from "./memo.schema";
import { MemoType } from "./memo.type";

const MAX_MEMO_CONTENT_BYTES = 14_000_000;

@Injectable()
export class MemoService {
    constructor(private readonly memoRepository: MemoRepository) {}

    private readonly updateQueues = new Map<string, Promise<void>>();

    async findAll(): Promise<MemoType[]> {
        const memos = await this.memoRepository.findAll();

        return memos.map((memo) => this.toType(memo));
    }

    async findById(id: string): Promise<MemoType | null> {
        if (!Types.ObjectId.isValid(id)) {
            throw new BadRequestException("Invalid memo ID");
        }

        const memo = await this.memoRepository.findById(new Types.ObjectId(id));

        if (!memo) {
            return null;
        }

        return this.toType(memo);
    }

    async findPublicAll(): Promise<MemoType[]> {
        const memos = await this.memoRepository.findPublicAll();

        return memos.map((memo) => this.toType(memo));
    }

    async findPublicById(id: string): Promise<MemoType | null> {
        // Types.ObjectId.isValid(id)는 static 메서드이기 때문에 인스턴스를 생성하지 않고 바로 호출할 수 있다.
        if (!Types.ObjectId.isValid(id)) {
            throw new BadRequestException("Invalid memo ID");
        }

        // 실제 MongoDB ObjectId 데이터로 변환로 변환해야 하므로 여기서는 객체를 생성한다.
        const memo = await this.memoRepository.findPublicById(
            new Types.ObjectId(id),
        );

        if (!memo) {
            return null;
        }

        return this.toType(memo);
    }

    // MongoDB 문서를 GraphQL 반환 타입으로 변환
    private toType(memo: MemoDocument): MemoType {
        return {
            id: memo._id.toString(),
            title: memo.title,
            content: memo.content,
            isPublic: memo.isPublic,
            createdAt: memo.createdAt,
            updatedAt: memo.updatedAt,
        };
    }

    // 동일한 memoId에 대해 비동기 작업이 동시에 실행되지 않고 요청된 순서대로 실행되도록 직렬화
    private async serializeUpdate<T>(
        memoId: string,
        operation: () => Promise<T>,
    ): Promise<T> {
        const previous = this.updateQueues.get(memoId) ?? Promise.resolve();

        let release!: () => void;

        const gate = new Promise<void>((resolve) => {
            release = resolve;
        });

        const tail = previous.then(() => gate);

        this.updateQueues.set(memoId, tail);

        await previous;

        try {
            return await operation();
        } finally {
            release();

            if (this.updateQueues.get(memoId) === tail) {
                this.updateQueues.delete(memoId);
            }
        }
    }

    private validateWriteInput(title: string, content: string): void {
        if (title.length < 1 || title.length > 70) {
            throw new BadRequestException(
                "Memo title must be between 1 and 70 characters",
            );
        }

        if (content.length === 0) {
            throw new BadRequestException("Memo content is required");
        }

        const contentBytes = Buffer.byteLength(content, "utf8");

        if (contentBytes > MAX_MEMO_CONTENT_BYTES) {
            throw new BadRequestException(
                "Memo content exceeds the 14 MB limit",
            );
        }
    }

    async create(input: CreateMemoInput): Promise<MemoType> {
        this.validateWriteInput(input.title, input.content);

        const memo = await this.memoRepository.create({
            title: input.title,
            content: input.content,
            isPublic: input.isPublic,
        });

        return this.toType(memo);
    }

    async update(id: string, input: UpdateMemoInput): Promise<MemoType> {
        if (!Types.ObjectId.isValid(id)) {
            throw new BadRequestException("Invalid memo ID");
        }

        this.validateWriteInput(input.title, input.content);

        const objectId = new Types.ObjectId(id);

        const queueKey = objectId.toHexString();

        return this.serializeUpdate(queueKey, async () => {
            const memo = await this.memoRepository.update(objectId, {
                title: input.title,
                content: input.content,
                isPublic: input.isPublic,
            });

            if (!memo) {
                throw new NotFoundException("Memo not found");
            }

            return this.toType(memo);
        });
    }
}
