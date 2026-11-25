import { Field, InputType } from "@nestjs/graphql";

@InputType()
export class UpdateMemoInput {
    @Field()
    title!: string;

    @Field()
    content!: string;

    @Field()
    isPublic!: boolean;
}
