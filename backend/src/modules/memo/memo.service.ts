import {
    BadRequestException,
    Injectable,
    NotFoundException,
    InternalServerErrorException,
} from "@nestjs/common";
import { Types } from "mongoose";
import { InjectConnection } from "@nestjs/mongoose";
import type { Connection } from "mongoose";

import { CreateMemoInput } from "./dto/create-memo.input";
import { UpdateMemoInput } from "./dto/update-memo.input";

import { MemoRepository } from "./memo.repository";
import { MemoDocument } from "./memo.schema";
import { MemoType } from "./memo.type";

import { ImageReferenceRepository } from "../media/image-reference.repository";
import { extractLocalImageIds } from "../media/extract-local-image-ids";

import { FolderRepository } from "../folder/folder.repository";

const MAX_MEMO_CONTENT_BYTES = 14_000_000;

@Injectable()
export class MemoService {
    constructor(
        private readonly memoRepository: MemoRepository,
        private readonly imageReferenceRepository: ImageReferenceRepository,
        private readonly folderRepository: FolderRepository,
        @InjectConnection()
        private readonly connection: Connection,
    ) {}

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

    // 동일한 memoId나 image에 대해 비동기 작업이 동시에 실행되지 않고 요청된 순서대로 실행되도록 직렬화
    private async serializeUpdate<T>(
        key: string,
        operation: () => Promise<T>,
    ): Promise<T> {
        const previous = this.updateQueues.get(key) ?? Promise.resolve();

        let release!: () => void;

        const gate = new Promise<void>((resolve) => {
            release = resolve;
        });

        const tail = previous.then(() => gate);

        this.updateQueues.set(key, tail);

        await previous;

        try {
            return await operation();
        } finally {
            release();

            if (this.updateQueues.get(key) === tail) {
                this.updateQueues.delete(key);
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

    // referenced === false: 삭제하려는 경우
    private async updateImageReference(
        imageId: string,
        memoId: Types.ObjectId,
        referenced: boolean,
    ): Promise<void> {
        // serializeUpdate에서 쓰는 updateQueues속에서 혹시라도 imageId와 memoId가 같은 경우를 막기 위해
        // image 관련 작업의 key는 image:${imageId} 형태로 만듬
        await this.serializeUpdate(`image:${imageId}`, async () => {
            const memoRefs =
                await this.imageReferenceRepository.findMemoRefs(imageId);

            const exists = memoRefs.some((id) => id.equals(memoId));

            if (referenced === exists) {
                return;
            }

            const updatedRefs = referenced
                ? [...memoRefs, memoId]
                : memoRefs.filter((id) => !id.equals(memoId));

            await this.imageReferenceRepository.updateReferences(
                imageId,
                updatedRefs,
            );
        });
    }

    async create(input: CreateMemoInput): Promise<MemoType> {
        return this.connection.transaction(async () => {
            this.validateWriteInput(input.title, input.content);

            const imageIds = extractLocalImageIds(input.content);

            const memo = await this.memoRepository.create({
                title: input.title,
                content: input.content,
                isPublic: input.isPublic,
            });

            for (const imageId of imageIds) {
                await this.updateImageReference(imageId, memo._id, true);
            }

            return this.toType(memo);
        });
    }

    async update(id: string, input: UpdateMemoInput): Promise<MemoType> {
        if (!Types.ObjectId.isValid(id)) {
            throw new BadRequestException("Invalid memo ID");
        }

        this.validateWriteInput(input.title, input.content);

        const objectId = new Types.ObjectId(id);
        const queueKey = `memo:${objectId.toHexString()}`;

        return this.serializeUpdate(queueKey, async () =>
            this.connection.transaction(async () => {
                const previousMemo =
                    await this.memoRepository.findById(objectId);

                if (!previousMemo) {
                    throw new NotFoundException("Memo not found");
                }

                const previousImageIds = extractLocalImageIds(
                    previousMemo.content,
                );

                const currentImageIds = extractLocalImageIds(input.content);

                // 수정된 본문에서 제거된 이미지의 참조를 먼저 정리
                for (const imageId of previousImageIds) {
                    if (!currentImageIds.has(imageId)) {
                        await this.updateImageReference(
                            imageId,
                            objectId,
                            false,
                        );
                    }
                }

                const memo = await this.memoRepository.update(objectId, {
                    title: input.title,
                    content: input.content,
                    isPublic: input.isPublic,
                });

                if (!memo) {
                    throw new InternalServerErrorException(
                        "Failed to update memo",
                    );
                }

                // 저장된 본문에 새로 포함된 이미지의 참조를 반영
                for (const imageId of currentImageIds) {
                    if (!previousImageIds.has(imageId)) {
                        await this.updateImageReference(
                            imageId,
                            objectId,
                            true,
                        );
                    }
                }

                return this.toType(memo);
            }),
        );
    }

    async delete(id: string): Promise<boolean> {
        if (!Types.ObjectId.isValid(id)) {
            throw new BadRequestException("Invalid memo ID");
        }

        const objectId = new Types.ObjectId(id);
        const queueKey = `memo:${objectId.toHexString()}`;

        return this.serializeUpdate(queueKey, async () =>
            this.connection.transaction(async () => {
                const memo = await this.memoRepository.delete(objectId);

                if (!memo) {
                    throw new NotFoundException("Memo not found");
                }

                await this.folderRepository.removeMemoId(objectId);

                const imageIds = extractLocalImageIds(memo.content);

                for (const imageId of imageIds) {
                    await this.updateImageReference(imageId, objectId, false);
                }

                return true;
            }),
        );
    }
}
