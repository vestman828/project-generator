import {
    BadRequestException,
    Injectable,
    NotFoundException,
} from "@nestjs/common";
import { Types } from "mongoose";
import { InjectConnection } from "@nestjs/mongoose";
import type { Connection } from "mongoose";

import { MemoRepository } from "../memo/memo.repository";

import { FolderRepository } from "./folder.repository";
import { FolderDocument } from "./folder.schema";
import { FolderType } from "./folder.type";

@Injectable()
export class FolderService {
    constructor(
        private readonly folderRepository: FolderRepository,
        private readonly memoRepository: MemoRepository,
        @InjectConnection()
        private readonly connection: Connection,
    ) {}

    async findAll(): Promise<FolderType[]> {
        const folders = await this.folderRepository.findAll();

        return folders.map((folder) => this.toType(folder));
    }

    async findById(id: string): Promise<FolderType | null> {
        if (!Types.ObjectId.isValid(id)) {
            throw new BadRequestException("Invalid folder ID");
        }

        const folder = await this.folderRepository.findById(
            new Types.ObjectId(id),
        );

        if (!folder) {
            return null;
        }

        return this.toType(folder);
    }

    async findPublicAll(): Promise<FolderType[]> {
        const folders = await this.folderRepository.findPublicAll();

        // folder.memoIds가 string[]임에 주의
        const memoIds = folders.flatMap((folder) => folder.memoIds);

        const publicMemoIds =
            await this.memoRepository.filterPrivateIds(memoIds);

        const publicMemoIdSet = new Set(
            publicMemoIds.map((memoId) => memoId.toString()),
        );

        return folders.map((folder) => this.toType(folder, publicMemoIdSet));
    }

    async findPublicById(id: string): Promise<FolderType | null> {
        if (!Types.ObjectId.isValid(id)) {
            throw new BadRequestException("Invalid folder ID");
        }

        const folder = await this.folderRepository.findPublicById(
            new Types.ObjectId(id),
        );

        if (!folder) {
            return null;
        }

        const publicMemoIds = await this.memoRepository.filterPrivateIds(
            folder.memoIds,
        );

        const publicMemoIdSet = new Set(
            publicMemoIds.map((memoId) => memoId.toString()),
        );

        return this.toType(folder, publicMemoIdSet);
    }

    async create(name: string, isPublic: boolean): Promise<FolderType> {
        const folder = await this.folderRepository.create(name, isPublic);

        return this.toType(folder);
    }

    async update(
        id: string,
        name: string,
        isPublic: boolean,
    ): Promise<FolderType> {
        if (!Types.ObjectId.isValid(id)) {
            throw new BadRequestException("Invalid folder ID");
        }

        const folder = await this.folderRepository.update(
            new Types.ObjectId(id),
            name,
            isPublic,
        );

        if (!folder) {
            throw new NotFoundException("Folder not found");
        }

        return this.toType(folder);
    }

    async updateMemoIds(
        folderId: string,
        memoIds: string[],
    ): Promise<FolderType> {
        if (!Types.ObjectId.isValid(folderId)) {
            throw new BadRequestException("Invalid folder ID");
        }

        if (memoIds.some((id) => !Types.ObjectId.isValid(id))) {
            throw new BadRequestException("Invalid memo ID");
        }

        const objectIds = memoIds.map((id) => new Types.ObjectId(id));

        return this.connection.transaction(async () => {
            for (const id of objectIds) {
                const exists = await this.memoRepository.lockMemo(id);

                if (!exists) {
                    throw new BadRequestException("Memo not found");
                }
            }

            const folder = await this.folderRepository.updateMemoIds(
                new Types.ObjectId(folderId),
                objectIds,
            );

            if (!folder) {
                throw new NotFoundException("Folder not found");
            }

            return this.toType(folder);
        });
    }

    async delete(id: string): Promise<boolean> {
        if (!Types.ObjectId.isValid(id)) {
            throw new BadRequestException("Invalid folder ID");
        }

        const folder = await this.folderRepository.delete(
            new Types.ObjectId(id),
        );

        if (!folder) {
            throw new NotFoundException("Folder not found");
        }

        return true;
    }

    private toType(
        folder: FolderDocument,
        allowedMemoIds?: Set<string>,
    ): FolderType {
        const memoIds =
            allowedMemoIds === undefined
                ? folder.memoIds
                : folder.memoIds.filter((memoId) =>
                      allowedMemoIds.has(memoId.toString()),
                  );

        return {
            id: folder._id.toString(),
            name: folder.name,
            isPublic: folder.isPublic,
            memoIds: memoIds.map((memoId) => memoId.toString()),
            createdAt: folder.createdAt,
        };
    }
}
