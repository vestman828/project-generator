// 기존 FolderModule은 MemoModule을 import하고 있으므로
// MemoModule에서 FolderModule을 다시 import하면 순환 의존성이 발생한다.
// 따라서 Repository를 제공하는 부분만 분리하도록 한다.
/*
의존성 관계를 이렇게 두는 것이 목표다:

FolderModule
├─ AuthModule
├─ MemoModule
└─ FolderRepositoryModule

MemoModule
├─ AuthModule
├─ ImageReferenceModule
└─ FolderRepositoryModule

MediaModule
├─ AuthModule
├─ MemoModule
└─ ImageReferenceModule
*/

import { Module } from "@nestjs/common";
import { MongooseModule } from "@nestjs/mongoose";

import { Folder, FolderSchema } from "./folder.schema";
import { FolderRepository } from "./folder.repository";

@Module({
    imports: [
        MongooseModule.forFeature([
            {
                name: Folder.name,
                schema: FolderSchema,
            },
        ]),
    ],
    providers: [FolderRepository],
    exports: [FolderRepository],
})
export class FolderRepositoryModule {}
