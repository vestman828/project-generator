import { gql } from "graphql-request";

import { graphqlClient } from "@/app/graphql/client";
import type { UploadedImage, ImageReference } from "../media.types";

export async function uploadImage(file: File): Promise<UploadedImage> {
    const formData = new FormData();

    formData.append("file", file);

    const response = await fetch("/media/images", {
        method: "POST",
        credentials: "same-origin",
        headers: {
            "x-requested-with": "ProjectGenerator",
        },
        body: formData,
    });

    if (!response.ok) {
        throw new Error(`Image upload failed: ${response.status}`);
    }

    return (await response.json()) as UploadedImage;
}

export async function getImages(): Promise<ImageReference[]> {
    const result = await graphqlClient.request<{
        images: ImageReference[];
    }>(gql`
        query GetImages {
            images {
                imageId
                memoRefs
            }
        }
    `);

    return result.images;
}

export async function deleteImage(imageId: string): Promise<boolean> {
    const result = await graphqlClient.request<{ deleteImage: boolean }>(
        gql`
            mutation DeleteImage($imageId: ID!) {
                deleteImage(imageId: $imageId)
            }
        `,
        { imageId },
    );

    return result.deleteImage;
}
