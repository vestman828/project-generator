import { Module } from "@nestjs/common";
import { MongooseModule } from "@nestjs/mongoose";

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
    ],
    providers: [MemoResolver, MemoService, MemoRepository],
})
export class MemoModule {}
