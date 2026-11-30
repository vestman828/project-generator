export interface UploadedImage {
    imageId: string;
    path: string;
}

export interface ImageReference {
    imageId: string;
    memoRefs: string[];
}
