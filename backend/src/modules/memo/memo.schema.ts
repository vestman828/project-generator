import { Prop, Schema, SchemaFactory } from "@nestjs/mongoose";
import { HydratedDocument } from "mongoose";

export type MemoDocument = HydratedDocument<Memo> & {
    createdAt: Date;
    updatedAt: Date;
};

@Schema({
    timestamps: true,
    collection: "memos",
})
export class Memo {
    @Prop({
        type: String,
        required: true,
        minlength: 1,
        maxlength: 70,
    })
    title!: string;

    @Prop({
        type: String,
        required: true,
    })
    content!: string;

    @Prop({
        type: Boolean,
        required: true,
    })
    isPublic!: boolean;
}

export const MemoSchema = SchemaFactory.createForClass(Memo);
