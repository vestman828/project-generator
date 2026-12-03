import { Injectable } from "@nestjs/common";
import { InjectModel } from "@nestjs/mongoose";
import { Model, Types } from "mongoose";

import { Memo, MemoDocument } from "./memo.schema";

export type MemoSummaryDocument = Pick<
    MemoDocument,
    "_id" | "title" | "isPublic" | "createdAt"
>;

@Injectable()
export class MemoRepository {
    constructor(
        @InjectModel(Memo.name)
        private readonly memoModel: Model<MemoDocument>,
    ) {}

    async findAll(): Promise<MemoSummaryDocument[]> {
        return this.memoModel
            .find()
            .select({
                _id: 1,
                title: 1,
                isPublic: 1,
                createdAt: 1,
            })
            .sort({ createdAt: -1 })
            .lean<MemoSummaryDocument[]>()
            .exec();
    }

    async findById(id: Types.ObjectId): Promise<MemoDocument | null> {
        return this.memoModel.findById(id).exec();
    }

    async findPublicAll(): Promise<MemoSummaryDocument[]> {
        return this.memoModel
            .find({
                isPublic: true,
            })
            .select({
                _id: 1,
                title: 1,
                isPublic: 1,
                createdAt: 1,
            })
            .sort({
                createdAt: -1,
            })
            .lean<MemoSummaryDocument[]>()
            .exec();
    }

    async findPublicById(id: Types.ObjectId): Promise<MemoDocument | null> {
        return this.memoModel
            .findOne({
                _id: id,
                isPublic: true,
            })
            .exec();
    }

    async filterPrivateIds(ids: Types.ObjectId[]): Promise<Types.ObjectId[]> {
        if (ids.length === 0) {
            return [];
        }

        const memos = await this.memoModel
            .find({
                _id: {
                    $in: ids,
                },
                isPublic: true,
            })
            .select({
                _id: 1,
            })
            .exec();

        return memos.map((memo) => memo._id);
    }

    async create(data: {
        title: string;
        content: string;
        isPublic: boolean;
    }): Promise<MemoDocument> {
        const memo = new this.memoModel(data);

        return memo.save();
    }

    async update(
        id: Types.ObjectId,
        data: {
            title: string;
            content: string;
            isPublic: boolean;
        },
    ): Promise<MemoDocument | null> {
        return this.memoModel
            .findByIdAndUpdate(
                id,
                {
                    $set: data,
                },
                {
                    returnDocument: "after",
                    runValidators: true,
                },
            )
            .exec();
    }

    async delete(id: Types.ObjectId): Promise<MemoDocument | null> {
        return this.memoModel.findByIdAndDelete(id).exec();
    }

    // 문서 버전(__v)을 증가시켜 트랜잭션 내에서 읽기/쓰기 Lock 효과를 내기 위한 메서드.
    // (MongoDB는 쓰기 작업이 발생할 때 해당 문서에 배타적 락(Document-level Lock)을 건다.)
    // 메모의 실제 내용이나 폴더 구조가 바뀐 것이 아니므로, updatedAt 필드가 갱신되지 않도록 설정(timestamps: false)
    async lockMemo(id: Types.ObjectId): Promise<boolean> {
        const result = await this.memoModel
            .updateOne(
                { _id: id },
                {
                    $inc: {
                        __v: 1,
                    },
                },
                {
                    timestamps: false,
                },
            )
            .exec();

        return result.matchedCount === 1;
    }

    async *iterateForBackup(): AsyncGenerator<MemoDocument> {
        const cursor = this.memoModel
            .find()
            .sort({ createdAt: -1 })
            .batchSize(1)
            .cursor();

        try {
            for await (const memo of cursor) {
                yield memo;
            }
        } finally {
            await cursor.close();
        }
    }
}
