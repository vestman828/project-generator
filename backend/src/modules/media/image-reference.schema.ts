import { Prop, Schema, SchemaFactory } from "@nestjs/mongoose";
import mongoose, { HydratedDocument } from "mongoose";

import { Memo } from "../memo/memo.schema";

export type ImageReferenceDocument = HydratedDocument<ImageReference>;

@Schema({
    collection: "imageReferences",
})
export class ImageReference {
    @Prop({
        type: String,
        required: true,
        unique: true,
    })
    imageId!: string;

    @Prop({
        type: [
            {
                type: mongoose.Schema.Types.ObjectId,
                ref: Memo.name,
            },
        ],
        default: [],
        index: true,
    })
    memoRefs!: mongoose.Types.ObjectId[];
}

export const ImageReferenceSchema =
    SchemaFactory.createForClass(ImageReference);
