/*
마크다운 본문 속 기존 Memo의 이미지 참조가 다음과 같다면,
![image](/media/images/b797dfae-a6be-4e56-9545-95286e715e77.png)

백업 Markdown에서는 다음과 같이 변경되도록 바꾼다:
![image](../images/b797dfae-a6be-4e56-9545-95286e715e77.png)
*/

const LOCAL_IMAGE_PATTERN =
    /^\/media\/images\/([0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}\.(?:jpg|jpeg|png|gif|webp))$/;

function escapeMarkdownText(value: string): string {
    return value
        .replace(/\\/g, "\\\\")
        .replace(/[[\]`*_!<>|&~]/g, "\\$&")
        .replace(/\r?\n/g, " ");
}

export async function rewriteImagePaths(content: string): Promise<string> {
    const { fromMarkdown } = await import("mdast-util-from-markdown");
    const { gfmFromMarkdown } = await import("mdast-util-gfm");
    const { gfm } = await import("micromark-extension-gfm");

    const root = fromMarkdown(content, {
        extensions: [
            gfm(),
            {
                disable: {
                    null: ["htmlFlow", "htmlText"],
                },
            },
        ],
        mdastExtensions: [gfmFromMarkdown()],
    });

    type MarkdownNode = typeof root | (typeof root.children)[number];

    const nodes: MarkdownNode[] = [];
    const pending: MarkdownNode[] = [root];

    while (pending.length > 0) {
        const node = pending.pop()!;

        nodes.push(node);

        if ("children" in node) {
            for (let i = node.children.length - 1; i >= 0; i--) {
                pending.push(node.children[i]);
            }
        }
    }

    const definitions = new Map<
        string,
        { url: string; title?: string | null }
    >();

    for (const node of nodes) {
        if (node.type === "definition" && !definitions.has(node.identifier)) {
            definitions.set(node.identifier, {
                url: node.url,
                title: node.title,
            });
        }
    }

    const replacements: {
        start: number;
        end: number;
        value: string;
    }[] = [];

    for (const node of nodes) {
        if (node.type !== "image" && node.type !== "imageReference") {
            continue;
        }

        const resource =
            node.type === "image" ? node : definitions.get(node.identifier);

        if (!resource) {
            continue;
        }

        const match = LOCAL_IMAGE_PATTERN.exec(resource.url);

        if (!match) {
            continue;
        }

        const start = node.position?.start.offset;
        const end = node.position?.end.offset;

        if (start === undefined || end === undefined) {
            continue;
        }

        const imageId = match[1];
        const alt = escapeMarkdownText(node.alt ?? "");

        const title =
            resource.title == null
                ? ""
                : ` "${resource.title
                      .replace(/\\/g, "\\\\")
                      .replace(/"/g, '\\"')
                      .replace(/\|/g, "\\|")
                      .replace(/\r?\n/g, " ")}"`;

        replacements.push({
            start,
            end,
            value: `![${alt}](../images/${imageId}${title})`,
        });
    }

    // 뒤에서부터 변환하여 앞쪽 원문의 위치가 바뀌지 않도록 처리
    replacements.sort((a, b) => b.start - a.start);

    let result = content;

    for (const replacement of replacements) {
        result =
            result.slice(0, replacement.start) +
            replacement.value +
            result.slice(replacement.end);
    }

    return result;
}
