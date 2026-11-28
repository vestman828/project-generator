import { Field, ID, ObjectType } from "@nestjs/graphql";

@ObjectType("ImageReference")
export class ImageReferenceType {
    @Field(() => ID)
    imageId!: string;

    @Field(() => [ID])
    memoRefs!: string[];
}
