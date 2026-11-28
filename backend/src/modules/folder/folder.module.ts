import { Module } from "@nestjs/common";

import { AuthModule } from "../auth/auth.module";
import { MemoModule } from "../memo/memo.module";

import { FolderRepositoryModule } from "./folder-repository.module";
import { FolderService } from "./folder.service";
import { FolderResolver } from "./folder.resolver";

@Module({
    imports: [AuthModule, MemoModule, FolderRepositoryModule],
    providers: [FolderResolver, FolderService],
})
export class FolderModule {}
