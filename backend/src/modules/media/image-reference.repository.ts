import { Injectable } from "@nestjs/common";
import { InjectModel } from "@nestjs/mongoose";
import { Model, Types } from "mongoose";

import {
    ImageReference,
    ImageReferenceDocument,
} from "./image-reference.schema";

@Injectable()
export class ImageReferenceRepository {
    constructor(
        @InjectModel(ImageReference.name)
        private readonly imageReferenceModel: Model<ImageReferenceDocument>,
    ) {}

    async findAllImages(): Promise<ImageReferenceDocument[]> {
        return this.imageReferenceModel.find().exec();
    }

    async findMemoRefs(imageId: string): Promise<Types.ObjectId[]> {
        const reference = await this.imageReferenceModel
            .findOne({ imageId })
            .exec();

        return reference?.memoRefs ?? [];
    }

    async createImage(imageId: string): Promise<ImageReferenceDocument> {
        const reference = new this.imageReferenceModel({
            imageId,
            memoRefs: [],
        });

        return reference.save();
    }

    async updateReferences(
        imageId: string,
        memoRefs: Types.ObjectId[],
    ): Promise<ImageReferenceDocument | null> {
        return this.imageReferenceModel
            .findOneAndUpdate(
                { imageId },
                {
                    $set: {
                        memoRefs,
                    },
                },
                {
                    returnDocument: "after",
                    runValidators: true,
                },
            )
            .exec();
    }

    async deleteImage(imageId: string): Promise<void> {
        await this.imageReferenceModel.deleteOne({ imageId }).exec();
    }
}
