import { Module } from "@nestjs/common";
import { MongooseModule } from "@nestjs/mongoose";

import { AuthModule } from "../auth/auth.module";
import { ImageReferenceModule } from "../media/image-reference.module";
import { FolderRepositoryModule } from "../folder/folder-repository.module";

import { MemoResolver } from "./memo.resolver";
import { MemoRepository } from "./memo.repository";
import { MemoService } from "./memo.service";
import { Memo, MemoSchema } from "./memo.schema";

@Module({
    imports: [
        // forFeature(): 모듈 범위 내에 Mongoose 스키마와 모델을 등록,
        // 등록한 모델은 @InjectModel() 데코레이터로 주입해 사용할 수 있음
        MongooseModule.forFeature([
            {
                name: Memo.name,
                schema: MemoSchema,
            },
        ]),
        // MemoResolver는 MemoModule 소속이다.
        // 그런데 MemoResolver 생성자에서 AuthService를 받는다면,
        // NestJS는 MemoResolver를 만들 때 MemoModule의 DI 범위 안에서 AuthService를 찾는다.
        // 그런데 AuthService는 AuthModule의 Provider이기 때문에,
        // AuthModule에서 exports 배열에 AuthService를 넣어 노출시킨 뒤
        // 이 주석 바로 아래처럼 import하는 것이다.
        AuthModule,
        ImageReferenceModule,
        FolderRepositoryModule,
    ],
    providers: [MemoResolver, MemoService, MemoRepository],
    exports: [MemoRepository],
})
export class MemoModule {}
