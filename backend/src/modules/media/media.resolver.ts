import { UseGuards } from "@nestjs/common";
import { Args, ID, Mutation, Query, Resolver } from "@nestjs/graphql";

import { AdminGuard } from "../../common/guards/admin.guard";

import { MediaService } from "./media.service";
import { ImageReferenceType } from "./image-reference.type";

@Resolver(() => ImageReferenceType)
export class MediaResolver {
    constructor(private readonly mediaService: MediaService) {}

    @UseGuards(AdminGuard)
    @Query(() => [ImageReferenceType], {
        name: "images",
    })
    async getImages(): Promise<ImageReferenceType[]> {
        return this.mediaService.findAllImages();
    }

    @UseGuards(AdminGuard)
    @Mutation(() => Boolean)
    async deleteImage(
        @Args("imageId", { type: () => ID })
        imageId: string,
    ): Promise<boolean> {
        return this.mediaService.deleteImage(imageId);
    }
}
