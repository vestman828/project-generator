import {
    BadRequestException,
    Controller,
    ForbiddenException,
    Get,
    Header,
    Headers,
    Param,
    Post,
    Req,
    StreamableFile,
    UploadedFile,
    UseGuards,
    UseInterceptors,
} from "@nestjs/common";

import { FileInterceptor } from "@nestjs/platform-express";
import type { Request } from "express";

import { AdminGuard } from "../../common/guards/admin.guard";
import { AuthService } from "../auth/auth.service";
import { MediaService, MAX_IMAGE_BYTES } from "./media.service";

@Controller("media")
export class MediaController {
    constructor(
        private readonly mediaService: MediaService,
        private readonly authService: AuthService,
    ) {}

    @Post("images")
    @UseGuards(AdminGuard)
    @UseInterceptors(
        FileInterceptor("file", {
            limits: {
                fileSize: MAX_IMAGE_BYTES + 1,
                files: 1,
            },
        }),
    )
    async uploadImage(
        @UploadedFile()
        file: { buffer: Buffer } | undefined,

        @Headers("x-requested-with")
        requestedWith: string | undefined,
    ) {
        if (requestedWith !== "ProjectGenerator") {
            throw new ForbiddenException("Invalid upload request");
        }

        if (!file) {
            throw new BadRequestException("Image is required");
        }

        return this.mediaService.upload(file.buffer);
    }

    @Get("images/:imageId")
    @Header("Cache-Control", "private, no-store")
    @Header("X-Content-Type-Options", "nosniff")
    async getImage(
        @Param("imageId")
        imageId: string,

        @Req()
        request: Request,
    ): Promise<StreamableFile> {
        const image = this.authService.isAdmin(request)
            ? await this.mediaService.getImage(imageId)
            : await this.mediaService.getPublicImage(imageId);

        return new StreamableFile(image.buffer, {
            type: image.contentType,
            length: image.buffer.length,
        });
    }
}
