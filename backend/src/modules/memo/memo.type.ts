import { Field, GraphQLISODateTime, ID, ObjectType } from "@nestjs/graphql";

@ObjectType("Memo")
export class MemoType {
    @Field(() => ID)
    id!: string;

    @Field()
    title!: string;

    @Field()
    content!: string;

    @Field()
    isPublic!: boolean;

    @Field(() => GraphQLISODateTime)
    createdAt!: Date;

    @Field(() => GraphQLISODateTime)
    updatedAt!: Date;
}
