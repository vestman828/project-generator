import { Injectable } from "@nestjs/common";
import { InjectModel } from "@nestjs/mongoose";
import { Model, Types } from "mongoose";

import { Folder, FolderDocument } from "./folder.schema";

@Injectable()
export class FolderRepository {
    constructor(
        @InjectModel(Folder.name)
        private readonly folderModel: Model<FolderDocument>,
    ) {}

    async findAll(): Promise<FolderDocument[]> {
        return this.folderModel.find().sort({ createdAt: -1 }).exec();
    }

    async findById(id: Types.ObjectId): Promise<FolderDocument | null> {
        return this.folderModel.findById(id).exec();
    }

    async findPublicById(id: Types.ObjectId): Promise<FolderDocument | null> {
        return this.folderModel
            .findOne({
                _id: id,
                isPublic: true,
            })
            .exec();
    }

    async findPublicAll(): Promise<FolderDocument[]> {
        return this.folderModel
            .find({ isPublic: true })
            .sort({ createdAt: -1 })
            .exec();
    }

    async create(name: string, isPublic: boolean): Promise<FolderDocument> {
        const folder = new this.folderModel({
            name,
            isPublic,
            memoIds: [],
        });

        return folder.save();
    }

    async update(
        id: Types.ObjectId,
        name: string,
        isPublic: boolean,
    ): Promise<FolderDocument | null> {
        return this.folderModel
            .findByIdAndUpdate(
                id,
                {
                    $set: {
                        name,
                        isPublic,
                    },
                },
                {
                    returnDocument: "after",
                    runValidators: true,
                },
            )
            .exec();
    }

    async updateMemoIds(
        id: Types.ObjectId,
        memoIds: Types.ObjectId[],
    ): Promise<FolderDocument | null> {
        return this.folderModel
            .findByIdAndUpdate(
                id,
                {
                    $set: {
                        memoIds,
                    },
                },
                {
                    returnDocument: "after",
                    runValidators: true,
                },
            )
            .exec();
    }

    async delete(id: Types.ObjectId): Promise<FolderDocument | null> {
        return this.folderModel.findByIdAndDelete(id).exec();
    }

    async removeMemoId(memoId: Types.ObjectId): Promise<void> {
        await this.folderModel
            .updateMany(
                { memoIds: memoId },
                {
                    $pull: {
                        memoIds: memoId,
                    },
                },
            )
            .exec();
    }
}
