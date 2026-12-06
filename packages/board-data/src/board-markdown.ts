import TurndownService from "turndown";
import { cardTypeOrder, isCardWithinCornerRadius, type CardType } from "@meldrift/core/cards";
import type { BoardSnapshot } from "@meldrift/board-data/board-state";
import { sortMemosByOrder } from "@meldrift/core/memo-order";
import { tableSourceToMarkdown, type TableSource } from "@meldrift/core/table-card";

export const screenshotFolder = "screenshot";

export function boardMarkdownImagePath(imageId: number) {
    return `${screenshotFolder}/image-${imageId}.png`;
}

export type BoardMarkdownImageAsset = {
    path: string;
    data: Uint8Array;
    mimeType: string;
};

export type BoardMarkdownDocument = {
    markdown: string;
    imageAssets: BoardMarkdownImageAsset[];
};

export type BoardDocumentAttachment =
    | {
        kind: "table";
        key: string;
        id: number;
        syncId: string;
        cornerIndex: number;
        source: TableSource;
    }
    | {
        kind: "mermaid";
        key: string;
        id: number;
        syncId: string;
        cornerIndex: number;
        source: string;
    }
    | {
        kind: "image";
        key: string;
        id: number;
        syncId: string;
        cornerIndex: number;
        label: string | null;
        assetPath: string | null;
        url: string;
    };

export type BoardDocumentSection = {
    key: string;
    memoId: number;
    syncId: string;
    sortOrder: number;
    html: string;
    attachments: BoardDocumentAttachment[];
};

export type BoardAttachmentContent =
    | { kind: "table"; source: TableSource }
    | { kind: "mermaid"; source: string }
    | { kind: "image"; label: string | null; assetPath: string | null; url: string };

export type MarkdownSourceSection = {
    source: string;
    fingerprint: string | null;
};

export type MarkdownSource = {
    sections: MarkdownSourceSection[];
    eol: "\n" | "\r\n";
    bom: boolean;
    finalNewline: boolean;
};

export type BoardCompiledDocument = BoardMarkdownDocument & {
    sections: BoardDocumentSection[];
    unlinkedCardCount: number;
};

type BoardCard = {
    // 메모는 문서의 뼈대라 카드 후보가 아니다. 카드 종류가 늘면 여기서 컴파일 에러로 잡힌다.
    type: Exclude<CardType, "memo">;
    id: number;
    syncId: string;
    x: number;
    y: number;
    z: number;
    width: number;
    height: number;
    imageAsset: BoardMarkdownImageAsset | null;
    attachment: BoardDocumentAttachment;
};

function trimTrailingNewlines(text: string) {
    let end = text.length;
    while (end > 0 && text[end - 1] === "\n") {
        end -= 1;
    }
    return text.slice(0, end);
}

const turndown = new TurndownService({
    headingStyle: "atx",
    bulletListMarker: "-",
    codeBlockStyle: "fenced",
});

turndown.addRule("strikethrough", {
    filter: ["del", "s"],
    replacement: (content) => `~~${content}~~`,
});

turndown.addRule("listItem", {
    filter: "li",
    replacement: (content, node, options) => {
        const parent = node.parentNode as HTMLElement;
        let marker = `${options.bulletListMarker} `;
        if (parent.nodeName === "OL") {
            const start = parent.getAttribute("start");
            const index = Array.prototype.indexOf.call(parent.children, node);
            marker = `${start ? Number(start) + index : index + 1}. `;
        }

        const endsWithParagraph = /\n$/.test(content);
        const body = trimTrailingNewlines(content.replace(/^\n+/, "")) + (endsWithParagraph ? "\n" : "");
        const indented = body.replace(/\n(?=.)/g, `\n${" ".repeat(marker.length)}`);
        return `${marker}${indented}${node.nextSibling ? "\n" : ""}`;
    },
});

// 마크다운 엔진은 이미지 문법을 변환하지 않아 메모 글자로 남는다. 그대로 써야 다시 가져올 때 이미지 줄로 읽힌다.
const imageSyntaxPattern = /!\[[^\]\n]*\]\([^)\s]*\)/g;
const escapeText = TurndownService.prototype.escape.bind(turndown);
turndown.escape = (text: string) => {
    const images: string[] = [];
    const masked = text.replace(imageSyntaxPattern, (image) => {
        images.push(image);
        return `\uE000${images.length - 1}\uE001`;
    });
    return escapeText(masked).replace(/\uE000(\d+)\uE001/g, (_, index: string) => images[Number(index)]);
};

const escapeImageLabel = (label: string) => label.replaceAll("[", "\\[").replaceAll("]", "\\]");

export function renderAttachmentMarkdown(attachment: BoardAttachmentContent, imagePaths?: ReadonlyMap<string, string>) {
    if (attachment.kind === "image") {
        const src = attachment.assetPath
            ? imagePaths?.get(attachment.assetPath) ?? attachment.assetPath
            : attachment.url;
        return `![${escapeImageLabel(attachment.label?.trim() || "Image")}](${src})`;
    }
    if (attachment.kind === "mermaid") {
        return `\`\`\`mermaid\n${attachment.source.trim()}\n\`\`\``;
    }
    return tableSourceToMarkdown(attachment.source);
}

export function buildBoardDocumentSections(snapshot: BoardSnapshot): {
    sections: BoardDocumentSection[];
    imageAssets: BoardMarkdownImageAsset[];
    unlinkedCardCount: number;
} {
    const cards: BoardCard[] = [
        ...snapshot.images.map((image) => {
            const imageAsset = image.data && image.mimeType
                ? {
                    path: boardMarkdownImagePath(image.imageId),
                    data: image.data,
                    mimeType: image.mimeType,
                }
                : null;
            const assetPath = imageAsset ? `./${imageAsset.path}` : null;

            return {
                type: "image" as const,
                id: image.imageId,
                syncId: image.syncId,
                x: image.x,
                y: image.y,
                z: image.z,
                width: image.width,
                height: image.height,
                imageAsset,
                attachment: {
                    kind: "image" as const,
                    key: `image:${image.syncId}`,
                    id: image.imageId,
                    syncId: image.syncId,
                    cornerIndex: 0,
                    label: image.label,
                    assetPath,
                    url: image.url,
                },
            };
        }),
        ...snapshot.mermaids.map((mermaid) => ({
            type: "mermaid" as const,
            id: mermaid.id,
            syncId: mermaid.syncId,
            x: mermaid.x,
            y: mermaid.y,
            z: mermaid.z,
            width: mermaid.width,
            height: mermaid.height,
            imageAsset: null,
            attachment: {
                kind: "mermaid" as const,
                key: `mermaid:${mermaid.syncId}`,
                id: mermaid.id,
                syncId: mermaid.syncId,
                cornerIndex: 0,
                source: mermaid.source,
            },
        })),
        ...snapshot.tables.map((table) => ({
            type: "table" as const,
            id: table.id,
            syncId: table.syncId,
            x: table.x,
            y: table.y,
            z: table.z,
            width: table.width,
            height: table.height,
            imageAsset: null,
            attachment: {
                kind: "table" as const,
                key: `table:${table.syncId}`,
                id: table.id,
                syncId: table.syncId,
                cornerIndex: 0,
                source: table.source,
            },
        })),
    ];

    const sections: BoardDocumentSection[] = [];
    const imageAssets: BoardMarkdownImageAsset[] = [];
    const renderedCards = new Set<string>();

    sortMemosByOrder(snapshot.memos).forEach((memo) => {
        const attachments: BoardDocumentAttachment[] = [];
        const corners: [number, number][] = [
            [memo.x, memo.y],
            [memo.x + memo.width, memo.y],
            [memo.x, memo.y + memo.height],
            [memo.x + memo.width, memo.y + memo.height],
        ];

        corners.forEach(([cornerX, cornerY], cornerIndex) => {
            const card = cards
                .filter((candidate) => isCardWithinCornerRadius(candidate, cornerX, cornerY))
                .sort((left, right) =>
                    right.z - left.z
                    || cardTypeOrder[left.type] - cardTypeOrder[right.type]
                    || left.id - right.id)[0];
            if (!card) {
                return;
            }

            const key = `${card.type}:${card.id}`;
            if (renderedCards.has(key)) {
                return;
            }
            renderedCards.add(key);
            attachments.push({ ...card.attachment, cornerIndex });
            if (card.imageAsset) {
                imageAssets.push(card.imageAsset);
            }
        });

        sections.push({
            key: `memo:${memo.syncId}`,
            memoId: memo.id,
            syncId: memo.syncId,
            sortOrder: memo.sortOrder,
            html: memo.content,
            attachments,
        });
    });

    return {
        sections,
        imageAssets,
        unlinkedCardCount: Math.max(0, cards.length - renderedCards.size),
    };
}

export function compileBoardMarkdown(snapshot: BoardSnapshot) {
    return compileBoardMarkdownDocument(snapshot).markdown;
}

function renderSectionMarkdown(html: string, attachments: string[]) {
    return [turndown.turndown(html).trim(), ...attachments].filter(Boolean).join("\n\n");
}

export function renderBoardMarkdownSections(sections: BoardDocumentSection[], imagePaths?: ReadonlyMap<string, string>) {
    return sections
        .map((section) => {
            const attachments = section.attachments.map((attachment) => renderAttachmentMarkdown(attachment, imagePaths));
            return renderSectionMarkdown(section.html, attachments);
        })
        .filter(Boolean)
        .join("\n\n");
}

/** 메모 HTML과 첨부의 마크다운이 같으면 같은 섹션으로 본다. 가져올 때와 내보낼 때 같은 값을 만든다. */
export function sectionFingerprint(html: string, attachments: string[]) {
    return [html, ...attachments].join("\u0000");
}

function separateBlock(text: string) {
    if (!text || text.endsWith("\n\n")) {
        return text;
    }
    return text.endsWith("\n") ? `${text}\n` : `${text}\n\n`;
}

/**
 * 가져온 원문을 기준으로 마크다운을 쓴다. 내용이 바뀌지 않은 섹션은 원문 조각을 그대로 쓰고, 바뀐 섹션만 다시 만든다.
 * 원래 이어져 있던 조각끼리는 그대로 붙이고, 그 밖에는 빈 줄로 나눈다. 줄 끝과 BOM은 원래 파일을 따른다.
 */
export function renderBoardMarkdownWithSource(
    sections: BoardDocumentSection[],
    source: MarkdownSource,
    imagePaths?: ReadonlyMap<string, string>,
) {
    const unused = new Map<string, number[]>();
    source.sections.forEach((section, index) => {
        if (section.fingerprint !== null) {
            unused.set(section.fingerprint, [...unused.get(section.fingerprint) ?? [], index]);
        }
    });

    let text = "";
    let previousIndex: number | null = null;
    for (const section of sections) {
        const attachments = section.attachments.map((attachment) => renderAttachmentMarkdown(attachment, imagePaths));
        const index = unused.get(sectionFingerprint(section.html, attachments))?.shift();
        if (index !== undefined) {
            if (previousIndex === null || index !== previousIndex + 1) {
                text = separateBlock(text);
            }
            text += source.sections[index].source;
            previousIndex = index;
            continue;
        }

        const rendered = renderSectionMarkdown(section.html, attachments);
        if (rendered) {
            text = `${separateBlock(text)}${rendered}\n`;
            previousIndex = null;
        }
    }

    if (previousIndex === null || previousIndex !== source.sections.length - 1) {
        text = trimTrailingNewlines(text);
        if (text && source.finalNewline) {
            text += "\n";
        }
    }

    const withEol = source.eol === "\n" ? text : text.replaceAll("\n", source.eol);
    return source.bom ? `\uFEFF${withEol}` : withEol;
}

export function compileBoardMarkdownDocument(snapshot: BoardSnapshot): BoardCompiledDocument {
    const { sections, imageAssets, unlinkedCardCount } = buildBoardDocumentSections(snapshot);
    return { markdown: renderBoardMarkdownSections(sections), imageAssets, sections, unlinkedCardCount };
}
