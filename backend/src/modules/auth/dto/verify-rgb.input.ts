import { Field, InputType, Int } from "@nestjs/graphql";

@InputType()
export class VerifyRgbInput {
    @Field(() => Int)
    r!: number;

    @Field(() => Int)
    g!: number;

    @Field(() => Int)
    b!: number;
}
