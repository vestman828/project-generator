import { Field, InputType } from "@nestjs/graphql";

@InputType()
export class CreateMemoInput {
    @Field()
    title!: string;

    @Field()
    content!: string;

    @Field()
    isPublic!: boolean;
}
