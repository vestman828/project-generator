import {
    Controller,
    Get,
    Header,
    StreamableFile,
    UseGuards,
} from "@nestjs/common";

import { AdminGuard } from "../../common/guards/admin.guard";
import { BackupService } from "./backup.service";

@Controller("backup")
export class BackupController {
    constructor(private readonly backupService: BackupService) {}

    @Get()
    @UseGuards(AdminGuard)
    @Header("Cache-Control", "private, no-store")
    async download(): Promise<StreamableFile> {
        const buffer = await this.backupService.create();

        return new StreamableFile(buffer, {
            type: "application/zip",
            disposition: 'attachment; filename="backup.zip"',
            length: buffer.length,
        });
    }
}
