import { UseGuards } from "@nestjs/common";
import { Args, Context, ID, Mutation, Query, Resolver } from "@nestjs/graphql";
import type { Request } from "express";

import { AdminGuard } from "../../common/guards/admin.guard";
import { AuthService } from "../auth/auth.service";

import { FolderService } from "./folder.service";
import { FolderType } from "./folder.type";

@Resolver()
export class FolderResolver {
    constructor(
        private readonly folderService: FolderService,
        private readonly authService: AuthService,
    ) {}

    @Query(() => [FolderType], {
        name: "folders",
    })
    async getFolders(
        @Context("req")
        request: Request,
    ): Promise<FolderType[]> {
        if (this.authService.isAdmin(request)) {
            return this.folderService.findAll();
        }
        return this.folderService.findPublicAll();
    }

    @Query(() => FolderType, {
        name: "folder",
        nullable: true,
    })
    async getFolder(
        @Args("id", {
            type: () => ID,
        })
        id: string,

        @Context("req")
        request: Request,
    ): Promise<FolderType | null> {
        if (this.authService.isAdmin(request)) {
            return this.folderService.findById(id);
        }
        return this.folderService.findPublicById(id);
    }

    @UseGuards(AdminGuard)
    @Mutation(() => FolderType)
    async createFolder(
        @Args("name")
        name: string,
        @Args("isPublic", {
            type: () => Boolean,
        })
        isPublic: boolean,
    ): Promise<FolderType> {
        return this.folderService.create(name, isPublic);
    }

    @UseGuards(AdminGuard)
    @Mutation(() => FolderType)
    async updateFolder(
        @Args("id", {
            type: () => ID,
        })
        id: string,

        @Args("name")
        name: string,

        @Args("isPublic", {
            type: () => Boolean,
        })
        isPublic: boolean,
    ): Promise<FolderType> {
        return this.folderService.update(id, name, isPublic);
    }

    @UseGuards(AdminGuard)
    @Mutation(() => FolderType)
    async updateFolderMemoIds(
        @Args("folderId", {
            type: () => ID,
        })
        folderId: string,

        @Args("memoIds", {
            type: () => [ID],
        })
        memoIds: string[],
    ): Promise<FolderType> {
        return this.folderService.updateMemoIds(folderId, memoIds);
    }

    @UseGuards(AdminGuard)
    @Mutation(() => Boolean)
    async deleteFolder(
        @Args("id", {
            type: () => ID,
        })
        id: string,
    ): Promise<boolean> {
        return this.folderService.delete(id);
    }
}
