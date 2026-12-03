import {
    BadRequestException,
    Injectable,
    NotFoundException,
} from "@nestjs/common";

import { ConfigService } from "@nestjs/config";
import { randomUUID } from "node:crypto";
import {
    mkdir,
    readFile,
    writeFile,
    rm,
    readdir,
    lstat,
    unlink,
} from "node:fs/promises";
import { extname, resolve } from "node:path";
import { createReadStream, type ReadStream } from "node:fs";

import { MemoRepository } from "../memo/memo.repository";
import { ImageReferenceRepository } from "./image-reference.repository";
import { ImageReferenceType } from "./image-reference.type";

export const MAX_IMAGE_BYTES = 25_000_000;

const IMAGE_MIME_TYPES = {
    jpg: "image/jpeg",
    jpeg: "image/jpeg",
    png: "image/png",
    gif: "image/gif",
    webp: "image/webp",
} as const;

type ImageExtension = keyof typeof IMAGE_MIME_TYPES;

const IMAGE_ID_PATTERN =
    /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}\.(jpg|jpeg|png|gif|webp)$/;

@Injectable()
export class MediaService {
    private readonly storageDir: string;

    constructor(
        private readonly memoRepository: MemoRepository,
        private readonly imageReferenceRepository: ImageReferenceRepository,
        configService: ConfigService,
    ) {
        this.storageDir = resolve(
            configService.get<string>("IMAGE_STORAGE_DIR") ??
                "./storage/images",
        );
    }

    async findAllImageIds(): Promise<string[]> {
        await mkdir(this.storageDir, { recursive: true });

        const entries = await readdir(this.storageDir, {
            withFileTypes: true,
        });

        return entries
            .filter(
                (entry) => entry.isFile() && IMAGE_ID_PATTERN.test(entry.name),
            )
            .map((entry) => entry.name)
            .sort();
    }

    async findAllImages(): Promise<ImageReferenceType[]> {
        const imageIds = await this.findAllImageIds();

        const references = await this.imageReferenceRepository.findAllImages();

        const referenceMap = new Map(
            references.map((reference) => [
                reference.imageId,
                reference.memoRefs.map((id) => id.toString()),
            ]),
        );

        return imageIds.map((imageId) => ({
            imageId,
            memoRefs: referenceMap.get(imageId) ?? [],
        }));
    }

    async upload(buffer: Buffer): Promise<{
        imageId: string;
        path: string;
    }> {
        if (buffer.length === 0) {
            throw new BadRequestException("Image is required");
        }

        if (buffer.length > MAX_IMAGE_BYTES) {
            throw new BadRequestException("Image exceeds the 25 MB limit");
        }

        const extension = this.detectImageExtension(buffer);
        const imageId = `${randomUUID()}.${extension}`;
        const filePath = this.getImagePath(imageId);

        await mkdir(this.storageDir, {
            recursive: true,
        });

        await writeFile(filePath, buffer, {
            flag: "wx",
        });

        try {
            await this.imageReferenceRepository.createImage(imageId);
        } catch (error) {
            await rm(filePath, { force: true });
            throw error;
        }

        return {
            imageId,
            path: `/media/images/${imageId}`,
        };
    }

    async getImage(imageId: string): Promise<{
        buffer: Buffer;
        contentType: string;
    }> {
        const filePath = this.getImagePath(imageId);

        let buffer: Buffer;

        try {
            buffer = await readFile(filePath);
        } catch (error) {
            if ((error as NodeJS.ErrnoException).code === "ENOENT") {
                throw new NotFoundException("Image not found");
            }

            throw error;
        }

        const extension = extname(imageId).slice(1) as ImageExtension;

        return {
            buffer,
            contentType: IMAGE_MIME_TYPES[extension],
        };
    }

    // 만약 이미지가 비공개 메모에만 Ref되는 중이면, 이미지 URL에 직접 접근하는 것을 막기
    // 어느 메모에게도 Ref 되지 않는 유령 이미지도 마찬가지로 접근을 차단.
    async getPublicImage(imageId: string): Promise<{
        buffer: Buffer;
        contentType: string;
    }> {
        const memoRefs =
            await this.imageReferenceRepository.findMemoRefs(imageId);

        const publicMemoIds =
            await this.memoRepository.filterPrivateIds(memoRefs);

        if (publicMemoIds.length === 0) {
            throw new NotFoundException("Image not found");
        }

        return this.getImage(imageId);
    }

    async deleteImage(imageId: string): Promise<boolean> {
        const filePath = this.getImagePath(imageId);

        try {
            const stats = await lstat(filePath);

            if (!stats.isFile()) {
                throw new BadRequestException("Invalid image file");
            }

            await unlink(filePath);
        } catch (error) {
            if ((error as NodeJS.ErrnoException).code === "ENOENT") {
                throw new NotFoundException("Image not found");
            }

            throw error;
        }

        await this.imageReferenceRepository.deleteImage(imageId);

        return true;
    }

    private getImagePath(imageId: string): string {
        if (!IMAGE_ID_PATTERN.test(imageId)) {
            throw new BadRequestException("Invalid image ID");
        }

        return resolve(this.storageDir, imageId);
    }

    private detectImageExtension(buffer: Buffer): ImageExtension {
        // JPEG
        if (buffer.subarray(0, 3).equals(Buffer.from([0xff, 0xd8, 0xff]))) {
            return "jpg";
        }

        // PNG
        if (
            buffer
                .subarray(0, 8)
                .equals(
                    Buffer.from([
                        0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a,
                    ]),
                )
        ) {
            return "png";
        }

        // GIF
        const gifHeader = buffer.toString("latin1", 0, 6);

        if (gifHeader === "GIF87a" || gifHeader === "GIF89a") {
            return "gif";
        }

        // WebP
        if (
            buffer.toString("latin1", 0, 4) === "RIFF" &&
            buffer.toString("latin1", 8, 12) === "WEBP"
        ) {
            return "webp";
        }

        throw new BadRequestException("Unsupported image format");
    }

    openImageStream(imageId: string): ReadStream {
        const filePath = this.getImagePath(imageId);

        return createReadStream(filePath);
    }
}
