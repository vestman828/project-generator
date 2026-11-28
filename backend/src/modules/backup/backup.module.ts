import { Module } from "@nestjs/common";

import { AuthModule } from "../auth/auth.module";
import { MemoModule } from "../memo/memo.module";
import { FolderRepositoryModule } from "../folder/folder-repository.module";
import { MediaModule } from "../media/media.module";

import { BackupController } from "./backup.controller";
import { BackupService } from "./backup.service";

@Module({
    imports: [AuthModule, MemoModule, FolderRepositoryModule, MediaModule],
    controllers: [BackupController],
    providers: [BackupService],
})
export class BackupModule {}
