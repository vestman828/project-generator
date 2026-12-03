// 목록 전용 Type
import { Field, GraphQLISODateTime, ID, ObjectType } from "@nestjs/graphql";

@ObjectType("MemoSummary")
export class MemoSummaryType {
    @Field(() => ID)
    id!: string;

    @Field()
    title!: string;

    @Field()
    isPublic!: boolean;

    @Field(() => GraphQLISODateTime)
    createdAt!: Date;
}
