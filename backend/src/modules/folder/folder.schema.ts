import { Prop, Schema, SchemaFactory } from "@nestjs/mongoose";
import mongoose, { HydratedDocument } from "mongoose";

import { Memo } from "../memo/memo.schema";

export type FolderDocument = HydratedDocument<Folder> & {
    createdAt: Date;
};

@Schema({
    timestamps: {
        createdAt: true,
        updatedAt: true,
    },
    collection: "folders",
})
export class Folder {
    @Prop({
        type: String,
        required: true,
    })
    name!: string;

    @Prop({
        type: Boolean,
        required: true,
    })
    isPublic!: boolean;

    @Prop({
        type: [
            {
                type: mongoose.Schema.Types.ObjectId,
                ref: Memo.name,
            },
        ],
        default: [],
    })
    memoIds!: mongoose.Types.ObjectId[];
}

export const FolderSchema = SchemaFactory.createForClass(Folder);
