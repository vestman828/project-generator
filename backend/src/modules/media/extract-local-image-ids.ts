import MarkdownIt from "markdown-it";

const markdown = new MarkdownIt({
    html: false,
});

const LOCAL_IMAGE_PATTERN =
    /^\/media\/images\/([0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}\.(?:jpg|jpeg|png|gif|webp))$/;

export function extractLocalImageIds(content: string): Set<string> {
    const imageIds = new Set<string>();

    const tokens = markdown.parse(content, {});

    for (const token of tokens) {
        if (token.type !== "inline") {
            continue;
        }

        for (const child of token.children ?? []) {
            if (child.type !== "image") {
                continue;
            }

            const src = child.attrGet("src");

            if (typeof src !== "string") {
                continue;
            }

            const match = LOCAL_IMAGE_PATTERN.exec(src);

            if (match) {
                imageIds.add(match[1]);
            }
        }
    }

    return imageIds;
}
