import { Field, GraphQLISODateTime, ID, ObjectType } from "@nestjs/graphql";

@ObjectType("Folder")
export class FolderType {
    @Field(() => ID)
    id!: string;

    @Field()
    name!: string;

    @Field()
    isPublic!: boolean;

    @Field(() => [ID])
    memoIds!: string[];

    @Field(() => GraphQLISODateTime)
    createdAt!: Date;
}
