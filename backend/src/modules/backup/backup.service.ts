import { Injectable } from "@nestjs/common";

import JSZip from "jszip";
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

    async create(): Promise<Buffer> {
        const [memos, folders, images] = await Promise.all([
            this.memoRepository.findAll(),
            this.folderRepository.findAll(),
            this.mediaService.findAllImages(),
        ]);

        const zip = new JSZip();

        zip.folder("memos");
        zip.folder("images");
        zip.folder("folders");

        const memoFilenameMap = new Map<string, string>();

        // Memo 백업
        for (const memo of memos) {
            const memoId = memo._id.toString();

            const filename = createMemoFilename(memo.title, memoId);

            const content = await rewriteImagePaths(memo.content);

            zip.file(`memos/${filename}`, content);

            memoFilenameMap.set(memoId, filename);
        }

        // 이미지 백업
        for (const image of images) {
            const { buffer } = await this.mediaService.getImage(image.imageId);

            zip.file(`images/${image.imageId}`, buffer, {
                compression: "STORE",
            });
        }

        // Folder 백업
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

        zip.file("folders/folders.yml", stringify({ folders: folderData }));

        return zip.generateAsync({
            type: "nodebuffer",
            compression: "DEFLATE",
        });
    }
}
