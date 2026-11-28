import { Injectable } from "@nestjs/common";
import { InjectModel } from "@nestjs/mongoose";
import { Model, Types } from "mongoose";

import { Memo, MemoDocument } from "./memo.schema";

@Injectable()
export class MemoRepository {
    constructor(
        @InjectModel(Memo.name)
        private readonly memoModel: Model<MemoDocument>,
    ) {}

    async findAll(): Promise<MemoDocument[]> {
        return this.memoModel.find().sort({ createdAt: -1 }).exec();
    }

    async findById(id: Types.ObjectId): Promise<MemoDocument | null> {
        return this.memoModel.findById(id).exec();
    }

    async findPublicAll(): Promise<MemoDocument[]> {
        return this.memoModel
            .find({
                isPublic: true,
            })
            .sort({
                createdAt: -1,
            })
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
}
