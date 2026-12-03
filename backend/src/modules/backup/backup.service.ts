import { Injectable } from "@nestjs/common";

import { ZipArchive, type ZipEntryData } from "archiver";
import { once } from "node:events";
import { PassThrough, Readable, pipeline } from "node:stream";

import { stringify } from "yaml";

import { MemoRepository } from "../memo/memo.repository";
import { FolderRepository } from "../folder/folder.repository";
import { MediaService } from "../media/media.service";

import { createMemoFilename } from "./backup-filename";
import { rewriteImagePaths } from "./rewrite-image-paths";

@Injectable()
export class BackupService {
    constructor(
        private readonly memoRepository: MemoRepository,
        private readonly folderRepository: FolderRepository,
        private readonly mediaService: MediaService,
    ) {}

    create(): Readable {
        const archive = new ZipArchive({
            zlib: {
                level: 6,
            },
        });

        const output = new PassThrough();
        const abortController = new AbortController();

        archive.on("warning", (error) => {
            archive.destroy(error);
        });

        output.once("close", () => {
            if (!output.readableEnded) {
                abortController.abort();

                archive.abort();
                archive.destroy();
            }
        });

        pipeline(archive, output, (error) => {
            if (error) {
                abortController.abort(error);
                archive.abort();
            }
        });

        void this.writeArchive(archive, abortController.signal).catch(
            (error: unknown) => {
                abortController.abort(error);

                archive.abort();

                archive.destroy(
                    error instanceof Error ? error : new Error(String(error)),
                );
            },
        );

        return output;
    }

    private async appendEntry(
        archive: ZipArchive,
        source: string | Buffer | Readable,
        data: ZipEntryData,
        signal: AbortSignal,
    ): Promise<void> {
        const sourceStream = source instanceof Readable ? source : undefined;

        const onSourceError = (error: Error) => {
            archive.destroy(error);
        };

        try {
            signal.throwIfAborted();

            sourceStream?.once("error", onSourceError);

            const completed = once(archive, "entry", {
                signal,
            });

            try {
                archive.append(source, data);
            } catch (error) {
                archive.destroy(
                    error instanceof Error ? error : new Error(String(error)),
                );
            }

            await completed;
        } finally {
            sourceStream?.removeListener("error", onSourceError);
            sourceStream?.destroy();
        }
    }

    private async writeArchive(
        archive: ZipArchive,
        signal: AbortSignal,
    ): Promise<void> {
        const memoFilenameMap = new Map<string, string>();

        // 백업 디렉터리 생성
        for (const directory of ["memos/", "images/", "folders/"]) {
            await this.appendEntry(
                archive,
                Buffer.alloc(0),
                {
                    name: directory,
                    type: "directory",
                },
                signal,
            );
        }

        // Memo 백업
        for await (const memo of this.memoRepository.iterateForBackup()) {
            signal.throwIfAborted();

            const memoId = memo._id.toString();

            const filename = createMemoFilename(memo.title, memoId);

            const content = await rewriteImagePaths(memo.content);

            await this.appendEntry(
                archive,
                content,
                {
                    name: `memos/${filename}`,
                    store: false,
                },
                signal,
            );

            memoFilenameMap.set(memoId, filename);
        }

        signal.throwIfAborted();

        // 이미지 백업
        const imageIds = await this.mediaService.findAllImageIds();

        for (const imageId of imageIds) {
            signal.throwIfAborted();

            const stream = this.mediaService.openImageStream(imageId);

            await this.appendEntry(
                archive,
                stream,
                {
                    name: `images/${imageId}`,
                    store: true,
                },
                signal,
            );
        }

        signal.throwIfAborted();

        // Folder 백업
        const folders = await this.folderRepository.findAll();

        const folderData = folders.map((folder) => ({
            id: folder._id.toString(),
            name: folder.name,
            isPublic: folder.isPublic,
            memos: folder.memoIds
                .map((id) => memoFilenameMap.get(id.toString()))
                .filter(
                    (filename): filename is string => filename !== undefined,
                ),
        }));

        await this.appendEntry(
            archive,
            stringify({ folders: folderData }),
            {
                name: "folders/folders.yml",
                store: false,
            },
            signal,
        );

        signal.throwIfAborted();

        await archive.finalize();
    }
}
