import { Module } from "@nestjs/common";
import { MongooseModule } from "@nestjs/mongoose";

import { ImageReference, ImageReferenceSchema } from "./image-reference.schema";

import { ImageReferenceRepository } from "./image-reference.repository";

@Module({
    imports: [
        MongooseModule.forFeature([
            {
                name: ImageReference.name,
                schema: ImageReferenceSchema,
            },
        ]),
    ],
    providers: [ImageReferenceRepository],
    exports: [ImageReferenceRepository],
})
export class ImageReferenceModule {}
