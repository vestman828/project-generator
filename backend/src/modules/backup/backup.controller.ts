import {
    Controller,
    Get,
    Header,
    Res,
    StreamableFile,
    UseGuards,
} from "@nestjs/common";

import type { Response } from "express";

import { AdminGuard } from "../../common/guards/admin.guard";
import { BackupService } from "./backup.service";

@Controller("backup")
export class BackupController {
    constructor(private readonly backupService: BackupService) {}

    @Get()
    @UseGuards(AdminGuard)
    @Header("Cache-Control", "private, no-store")
    download(
        @Res({ passthrough: true })
        response: Response,
    ): StreamableFile {
        const stream = this.backupService.create();

        response.once("close", () => {
            if (!response.writableFinished) {
                stream.destroy();
            }
        });

        stream.once("error", () => {
            if (!response.destroyed) {
                response.destroy();
            }
        });

        if (response.destroyed) {
            stream.destroy();
        }

        return new StreamableFile(stream, {
            type: "application/zip",
            disposition: 'attachment; filename="backup.zip"',
        });
    }
}
