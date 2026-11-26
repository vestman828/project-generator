import { Module } from "@nestjs/common";
import { MongooseModule } from "@nestjs/mongoose";

import { AuthModule } from "../auth/auth.module";

import { MemoModule } from "../memo/memo.module";

import { Folder, FolderSchema } from "./folder.schema";
import { FolderRepository } from "./folder.repository";
import { FolderService } from "./folder.service";
import { FolderResolver } from "./folder.resolver";

@Module({
    imports: [
        MongooseModule.forFeature([
            {
                name: Folder.name,
                schema: FolderSchema,
            },
        ]),
        AuthModule,
        MemoModule,
    ],
    providers: [FolderResolver, FolderService, FolderRepository],
})
export class FolderModule {}
