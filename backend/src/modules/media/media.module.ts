import { Module } from "@nestjs/common";

import { AuthModule } from "../auth/auth.module";
import { MemoModule } from "../memo/memo.module";

import { ImageReferenceModule } from "./image-reference.module";
import { MediaController } from "./media.controller";
import { MediaService } from "./media.service";
import { MediaResolver } from "./media.resolver";

@Module({
    imports: [AuthModule, MemoModule, ImageReferenceModule],
    controllers: [MediaController],
    providers: [MediaService, MediaResolver],
    exports: [MediaService],
})
export class MediaModule {}
