import { compileMarkdown } from "@meldrift/markdown-engine";
import { cornerLinkRadius } from "@meldrift/core/cards";
import {
    maxMemoHeight,
    memoWidth,
    mermaidSize,
    minMemoHeight,
    type Rect,
} from "@meldrift/core/board-plan";
import {
    createTableItemId,
    tableSourceSchema,
    type TableSource,
} from "@meldrift/core/table-card";
import { renderAttachmentMarkdown, sectionFingerprint, type BoardAttachmentContent, type MarkdownSource } from "./board-markdown";
import { createSeededRandom, findSectionPosition, type PreviousSection, type ScatterSection } from "./board-scatter";
import {
    createAssetId,
    createSyncId,
    parseBoardSnapshot,
    type BoardImage,
    type BoardInfo,
    type BoardMemo,
    type BoardMermaid,
    type BoardSnapshot,
    type BoardTable,
} from "./board-state";
import { fitImageSize } from "./image-file";
import { fitTableToContent } from "./table-fit";

export const maxMarkdownImportBytes = 2 * 1024 * 1024;
export const maxImportedSections = 100;
const maxTableColumns = 20;
const maxTableRows = 100;
const defaultMemoColor = "#fffadc";
const linkGap = 24;
// 위쪽 첨부(TL/TR) 카드 아래 끝과 아래쪽 꼭짓점(BL/BR) 사이의 최소 세로 간격.
// cornerLinkRadius보다 넓어야 위쪽 카드가 아래쪽 꼭짓점 반경에 잡혀 아래쪽 카드의 연결을 가로채지 않는다.
const stackedAttachmentGap = cornerLinkRadius + linkGap;
const maxAttachmentsPerMemo = 4;

export type MarkdownImageLink = {
    label: string | null;
    target: string;
};

export type ResolvedMarkdownImage = {
    data: Uint8Array;
    mimeType: string;
    width: number;
    height: number;
};

export type ImportedAttachment =
    | { type: "mermaid"; source: string }
    | { type: "table"; source: TableSource }
    | { type: "image"; link: MarkdownImageLink };

export type ImportedSection = {
    headingLevel: number | null;
    headingTitle: string;
    markdown: string;
    attachments: ImportedAttachment[];
    source: string;
};

export type MarkdownImportStats = {
    memos: number;
    tables: number;
    mermaids: number;
    images: number;
};

export type MarkdownImportResult = {
    snapshot: BoardSnapshot;
    stats: MarkdownImportStats;
    droppedSections: number;
    imageLinks: Record<string, string>;
};

type ImageLinkFilter = (link: MarkdownImageLink) => boolean;

const fenceOpenPattern = /^ {0,3}(`{3,}|~{3,})([^\n]*)$/;
const atxHeadingPattern = /^ {0,3}(#{1,6})(?:[ \t]+(.*?))?[ \t]*#*$/;
const wideCharacterPattern = /[\u1100-\u11FF\u2E80-\uA4CF\uAC00-\uD7A3\uF900-\uFAFF\uFE30-\uFE4F\uFF00-\uFF60]/;
const headingHeightScale: Record<number, number> = { 1: 2, 2: 1.7, 3: 1.4, 4: 1.2, 5: 1.1, 6: 1 };
const blockTagNewlinePattern = /\n*(<\/?(?:p|h[1-6]|ul|ol|li|blockquote|pre|hr|br|nav|aside|section)\b[^>]*>)\n*/g;
const imageLinePattern = /^ {0,3}!\[((?:[^\\[\]]|\\.)*)\]\(([^()\s]+)\)[ \t]*$/;
const imageDisplayWidth = 400;
const imageDisplayHeight = 300;

const clamp = (value: number, min: number, max: number) => Math.min(Math.max(value, min), max);

// compileMarkdown은 블록 태그마다 줄바꿈을 넣는다. 메모는 공백을 그대로 보여 주므로(pre-wrap) 지우지 않으면 보기 화면에만 빈 줄이 생긴다.
function compileMemoContent(markdown: string): string {
    return compileMarkdown(markdown).replace(blockTagNewlinePattern, "$1");
}

function isFenceClose(line: string, markerChar: string, markerLength: number): boolean {
    const trimmed = line.replace(/^ {0,3}/, "");
    if (!trimmed.startsWith(markerChar.repeat(markerLength))) {
        return false;
    }
    let index = 0;
    while (index < trimmed.length && trimmed[index] === markerChar) {
        index += 1;
    }
    return trimmed.slice(index).trim().length === 0;
}

function unescapeTableCell(value: string): string {
    return value
        .trim()
        .replace(/\\\|/g, "|")
        .replace(/<br\s*\/?>/gi, "\n");
}

function splitPipeRow(line: string): string[] | null {
    if (!line.includes("|")) {
        return null;
    }
    const trimmed = line.trim();
    if (!trimmed) {
        return null;
    }
    const cells: string[] = [];
    let current = "";
    let escaped = false;
    for (let index = 0; index < trimmed.length; index += 1) {
        const ch = trimmed[index];
        if (escaped) {
            current += `\\${ch}`;
            escaped = false;
            continue;
        }
        if (ch === "\\") {
            escaped = true;
            continue;
        }
        if (ch === "|") {
            cells.push(current);
            current = "";
            continue;
        }
        current += ch;
    }
    if (escaped) {
        current += "\\";
    }
    cells.push(current);

    if (trimmed.startsWith("|")) {
        cells.shift();
    }
    if (trimmed.endsWith("|") && !trimmed.endsWith("\\|")) {
        cells.pop();
    }
    return cells.length > 0 ? cells : null;
}

function isBlockBoundary(line: string | undefined): boolean {
    return line === undefined || line.trim().length === 0 || atxHeadingPattern.test(line);
}

// 앞뒤가 빈 줄(또는 제목, 문서 끝)인 줄에 이미지 문법 하나만 있을 때만 이미지로 본다. 문단 속 이미지는 글자로 남긴다.
function readImageLine(lines: string[], index: number): MarkdownImageLink | null {
    const match = imageLinePattern.exec(lines[index]);
    if (!match || !isBlockBoundary(lines[index - 1]) || !isBlockBoundary(lines[index + 1])) {
        return null;
    }
    const label = match[1].replace(/\\([\\[\]])/g, "$1");
    return { label: label || null, target: match[2] };
}

function isSeparatorCell(cell: string): boolean {
    return /^:?-{3,}:?$/.test(cell.trim());
}

function isTableSeparatorLine(line: string, expectedColumns: number): boolean {
    const cells = splitPipeRow(line);
    if (!cells || cells.length !== expectedColumns) {
        return false;
    }
    return cells.every(isSeparatorCell);
}

function parseGfmTable(headerCells: string[], bodyLines: string[]): TableSource | null {
    const normalizedHeaders = headerCells
        .slice(0, maxTableColumns)
        .map((cell) => unescapeTableCell(cell));
    if (normalizedHeaders.length === 0) {
        return null;
    }

    const columns = normalizedHeaders.map((name) => ({
        id: createTableItemId(),
        name,
    }));

    const parsedBodyRows = bodyLines
        .slice(0, maxTableRows)
        .map((line) => splitPipeRow(line) ?? [])
        .map((cells) => ({
            id: createTableItemId(),
            cells: Object.fromEntries(
                columns.map((column, index) => [
                    column.id,
                    unescapeTableCell(cells[index] ?? ""),
                ]),
            ),
        }));

    const rows = parsedBodyRows.length > 0
        ? parsedBodyRows
        : [{
            id: createTableItemId(),
            cells: Object.fromEntries(columns.map((column) => [column.id, ""])),
        }];

    const validated = tableSourceSchema.safeParse({ columns, rows });
    return validated.success ? validated.data : null;
}

/**
 * 마크다운을 제목 단위 섹션으로 나눈다. 섹션의 source는 원문에서 그 섹션이 차지하는 줄 전체(뒤의 빈 줄과 줄바꿈 포함)라서,
 * 모든 섹션의 source를 이어 붙이면 줄 끝을 LF로 바꾼 원문이 된다.
 * isImageLink가 받아들인 이미지 줄은 이미지 첨부가 되고, 그 밖의 이미지 문법은 메모 글자로 남는다.
 */
export function parseMarkdownToSections(markdown: string, isImageLink?: ImageLinkFilter): ImportedSection[] {
    const lines = normalizeLineEndings(markdown).split("\n");
    const sections: ImportedSection[] = [];

    let headingLevel: number | null = null;
    let headingTitle = "";
    let markdownLines: string[] = [];
    let attachments: ImportedAttachment[] = [];
    let sourceStart = 0;

    const flushSection = (end: number) => {
        const joined = markdownLines.join("\n").trim();
        if (joined.length === 0 && attachments.length === 0) {
            return;
        }
        const sourceLines = lines.slice(sourceStart, end).join("\n");
        sections.push({
            headingLevel,
            headingTitle,
            markdown: joined,
            attachments,
            source: end < lines.length ? `${sourceLines}\n` : sourceLines,
        });
        headingLevel = null;
        headingTitle = "";
        markdownLines = [];
        attachments = [];
        sourceStart = end;
    };

    let index = 0;
    while (index < lines.length) {
        const line = lines[index];

        // 1. Fenced code block (``` or ~~~)
        const openFence = fenceOpenPattern.exec(line);
        if (openFence) {
            const marker = openFence[1];
            const markerChar = marker[0];
            const markerLength = marker.length;
            const infoString = openFence[2].trim();
            const language = infoString.split(/\s+/)[0]?.toLowerCase() ?? "";
            const isMermaid = language === "mermaid";

            const blockBody: string[] = [];
            let cursor = index + 1;
            let closed = false;
            while (cursor < lines.length) {
                if (isFenceClose(lines[cursor], markerChar, markerLength)) {
                    closed = true;
                    break;
                }
                blockBody.push(lines[cursor]);
                cursor += 1;
            }

            if (isMermaid && closed) {
                const mermaidSource = blockBody.join("\n").trim();
                if (mermaidSource.length > 0) {
                    attachments.push({ type: "mermaid", source: mermaidSource });
                }
                index = cursor + 1;
                continue;
            }

            // Keep non-mermaid (or unclosed) fenced blocks intact in the memo markdown.
            const end = closed ? cursor : lines.length - 1;
            for (let copy = index; copy <= end; copy += 1) {
                markdownLines.push(lines[copy]);
            }
            index = end + 1;
            continue;
        }

        // 2. ATX Heading (# ~ ######)
        const headingMatch = atxHeadingPattern.exec(line);
        if (headingMatch) {
            flushSection(index);
            headingLevel = headingMatch[1].length;
            headingTitle = (headingMatch[2] ?? "").trim();
            markdownLines.push(line);
            index += 1;
            continue;
        }

        // 3. GFM Pipe Table (header + separator + 0..N rows)
        if (index + 1 < lines.length) {
            const headerCells = splitPipeRow(line);
            if (headerCells && isTableSeparatorLine(lines[index + 1], headerCells.length)) {
                const bodyLines: string[] = [];
                let cursor = index + 2;
                while (cursor < lines.length) {
                    const candidate = lines[cursor];
                    if (
                        candidate.trim().length === 0
                        || fenceOpenPattern.test(candidate)
                        || atxHeadingPattern.test(candidate)
                        || !splitPipeRow(candidate)
                    ) {
                        break;
                    }
                    bodyLines.push(candidate);
                    cursor += 1;
                }
                const tableSource = parseGfmTable(headerCells, bodyLines);
                if (tableSource) {
                    attachments.push({ type: "table", source: tableSource });
                    index = cursor;
                    continue;
                }
            }
        }

        // 4. Image-only line
        const image = isImageLink ? readImageLine(lines, index) : null;
        if (image && isImageLink?.(image)) {
            attachments.push({ type: "image", link: image });
            index += 1;
            continue;
        }

        // 5. Plain markdown line
        markdownLines.push(line);
        index += 1;
    }

    flushSection(lines.length);
    return sections;
}

function normalizeLineEndings(markdown: string) {
    return markdown.replace(/\r\n?/g, "\n");
}

/** 메모 카드 경계 안에 따로 있는 이미지 줄을 찾는다. 이 가운데 카드로 만들 이미지를 고를 때 쓴다. */
export function findMarkdownImageLinks(markdown: string): MarkdownImageLink[] {
    const links: MarkdownImageLink[] = [];
    parseMarkdownToSections(markdown, (link) => {
        links.push(link);
        return false;
    });
    return links;
}

function importedAttachmentContent(attachment: ImportedAttachment): BoardAttachmentContent {
    if (attachment.type === "image") {
        return { kind: "image", label: attachment.link.label, assetPath: attachment.link.target, url: "" };
    }
    return attachment.type === "table"
        ? { kind: "table", source: attachment.source }
        : { kind: "mermaid", source: attachment.source };
}

function compileSectionContent(section: ImportedSection) {
    return section.markdown ? compileMemoContent(section.markdown) : "";
}

/**
 * 가져온 보드를 다시 마크다운으로 쓸 때 고치지 않은 섹션의 원문을 그대로 쓰도록 섹션 원문과 지문을 만든다.
 * isImageLink는 가져올 때와 같아야 한다. 한 메모에 다 넣지 못해 나뉘는 섹션은 지문을 만들지 않는다.
 */
export function readMarkdownSource(markdown: string, isImageLink?: ImageLinkFilter): MarkdownSource {
    const bom = markdown.startsWith("\uFEFF");
    const text = bom ? markdown.slice(1) : markdown;
    const normalized = normalizeLineEndings(text);
    const sections = parseMarkdownToSections(text, isImageLink).map((section) => {
        const fingerprint = section.attachments.length > maxAttachmentsPerMemo
            ? null
            : sectionFingerprint(
                compileSectionContent(section),
                section.attachments.map((attachment) => renderAttachmentMarkdown(importedAttachmentContent(attachment))),
            );
        return { source: section.source, fingerprint };
    });

    return {
        sections,
        eol: text.includes("\r\n") ? "\r\n" : "\n",
        bom,
        finalNewline: normalized.length === 0 || normalized.endsWith("\n"),
    };
}

function splitOversizedAttachments(sections: ImportedSection[]): ImportedSection[] {
    const result: ImportedSection[] = [];
    for (const section of sections) {
        if (section.attachments.length <= maxAttachmentsPerMemo) {
            result.push(section);
            continue;
        }
        const totalChunks = Math.ceil(section.attachments.length / maxAttachmentsPerMemo);
        for (let chunkIndex = 0; chunkIndex < totalChunks; chunkIndex += 1) {
            const chunk = section.attachments.slice(
                chunkIndex * maxAttachmentsPerMemo,
                (chunkIndex + 1) * maxAttachmentsPerMemo,
            );
            if (chunkIndex === 0) {
                result.push({
                    ...section,
                    attachments: chunk,
                });
                continue;
            }
            const hashes = "#".repeat(section.headingLevel ?? 3);
            const title = section.headingTitle
                ? `${section.headingTitle} (${chunkIndex + 1})`
                : `Continued (${chunkIndex + 1})`;
            result.push({
                headingLevel: section.headingLevel ?? 3,
                headingTitle: title,
                markdown: `${hashes} ${title}`,
                attachments: chunk,
                source: "",
            });
        }
    }
    return result;
}

function visualUnits(text: string): number {
    let total = 0;
    for (const ch of text) {
        total += wideCharacterPattern.test(ch) ? 2 : 1;
    }
    return total;
}

function estimateMemoCardHeight(markdown: string): number {
    if (!markdown.trim()) {
        return minMemoHeight;
    }
    const lines = markdown.split("\n");
    const unitsPerLine = 46;
    let estimatedLines = 0;
    let blockTransitions = 0;
    for (const rawLine of lines) {
        const line = rawLine.trim();
        if (!line) {
            blockTransitions += 1;
            continue;
        }
        const heading = atxHeadingPattern.exec(line);
        if (heading) {
            const scale = headingHeightScale[heading[1].length] ?? 1;
            const body = (heading[2] ?? "").trim();
            estimatedLines += Math.max(1, Math.ceil(visualUnits(body) / Math.max(8, unitsPerLine / scale))) * scale;
            blockTransitions += 1;
            continue;
        }
        estimatedLines += Math.max(1, Math.ceil(visualUnits(line) / (unitsPerLine - 4)));
    }
    const estimated = 40 + estimatedLines * 28 + blockTransitions * 12;
    return clamp(Math.round(estimated), minMemoHeight, maxMemoHeight);
}

// 표는 모든 열과 행이 보이도록 열 너비·행 높이를 내용에 맞춘 표로 바꿔 카드 크기를 정한다.
function sizeAttachment(
    attachment: ImportedAttachment,
    images: ReadonlyMap<string, ResolvedMarkdownImage>,
): { attachment: ImportedAttachment; width: number; height: number } {
    if (attachment.type === "mermaid") {
        return { attachment, ...mermaidSize };
    }
    if (attachment.type === "image") {
        const image = images.get(attachment.link.target)!;
        return { attachment, ...fitImageSize(image.width, image.height, imageDisplayWidth, imageDisplayHeight) };
    }
    const fitted = fitTableToContent(attachment.source);
    return {
        attachment: { type: "table", source: fitted.source },
        width: fitted.width,
        height: fitted.height,
    };
}

type CornerSlot = "TL" | "TR" | "BL" | "BR";

function cornerSlotsForCount(count: number): CornerSlot[] {
    if (count === 1) {
        return ["TR"];
    }
    if (count === 2) {
        return ["TR", "BR"];
    }
    if (count === 3) {
        return ["TR", "BL", "BR"];
    }
    if (count >= 4) {
        return ["TL", "TR", "BL", "BR"];
    }
    return [];
}

type PlacedAttachment = {
    attachment: ImportedAttachment;
    x: number;
    y: number;
    width: number;
    height: number;
};

type SectionLayout = {
    memoWidth: number;
    memoHeight: number;
    memoOffsetX: number;
    totalWidth: number;
    totalHeight: number;
    attachments: Array<{
        attachment: ImportedAttachment;
        offsetX: number;
        offsetY: number;
        width: number;
        height: number;
    }>;
};

function computeSectionLayout(section: ImportedSection, images: ReadonlyMap<string, ResolvedMarkdownImage>): SectionLayout {
    const slots = cornerSlotsForCount(section.attachments.length);
    const sized = section.attachments.map((attachment, index) => ({
        slot: slots[index],
        ...sizeAttachment(attachment, images),
    }));

    const tl = sized.find((item) => item.slot === "TL");
    const tr = sized.find((item) => item.slot === "TR");
    const bl = sized.find((item) => item.slot === "BL");
    const br = sized.find((item) => item.slot === "BR");

    let height = estimateMemoCardHeight(section.markdown);
    if (tr && br) {
        height = Math.max(height, tr.height + stackedAttachmentGap);
    }
    if (tl && bl) {
        height = Math.max(height, tl.height + stackedAttachmentGap);
    }

    const leftWidth = Math.max(tl?.width ?? 0, bl?.width ?? 0);
    const leftWing = leftWidth > 0 ? leftWidth + linkGap : 0;
    const rightWidth = Math.max(tr?.width ?? 0, br?.width ?? 0);
    const rightWing = rightWidth > 0 ? rightWidth + linkGap : 0;

    const placedAttachments = sized.map((item) => {
        if (item.slot === "TL") {
            return {
                attachment: item.attachment,
                offsetX: leftWing - linkGap - item.width,
                offsetY: 0,
                width: item.width,
                height: item.height,
            };
        }
        if (item.slot === "TR") {
            return {
                attachment: item.attachment,
                offsetX: leftWing + memoWidth + linkGap,
                offsetY: 0,
                width: item.width,
                height: item.height,
            };
        }
        if (item.slot === "BL") {
            return {
                attachment: item.attachment,
                offsetX: leftWing - linkGap - item.width,
                offsetY: height,
                width: item.width,
                height: item.height,
            };
        }
        return {
            attachment: item.attachment,
            offsetX: leftWing + memoWidth + linkGap,
            offsetY: height,
            width: item.width,
            height: item.height,
        };
    });

    const bottomExtent = placedAttachments.reduce(
        (maxY, item) => Math.max(maxY, item.offsetY + item.height),
        height,
    );

    return {
        memoWidth,
        memoHeight: height,
        memoOffsetX: leftWing,
        totalWidth: leftWing + memoWidth + rightWing,
        totalHeight: bottomExtent,
        attachments: placedAttachments,
    };
}

// 섹션 배치에 쓰는 크기와, 묶음 왼쪽 위에서 메모 중심까지의 거리.
function toScatterSection(layout: SectionLayout): ScatterSection {
    return {
        width: layout.totalWidth,
        height: layout.totalHeight,
        memoCenter: { x: layout.memoOffsetX + layout.memoWidth / 2, y: layout.memoHeight / 2 },
    };
}

/**
 * Markdown을 메모·표·Mermaid 카드로 바꿔 보드에 놓는다.
 * 섹션(메모와 첨부 카드 묶음)은 일렬로 쌓지 않고, 앞 섹션에서 정해진 간격 안의 빈자리에 무작위로 이어 놓는다.
 * 첫 섹션은 보드 왼쪽 위에서 안쪽에 두고, 다음 섹션은 앞 섹션 메모의 왼쪽 위로 가지 않는다(findSectionPosition).
 * 문서 순서는 메모 sortOrder가 정하므로 자리와 상관없다. 난수 시드가 Markdown이라 같은 문서는 같은 배치가 된다.
 * images에 있는 링크 대상의 이미지 줄은 이미지 카드가 된다. 결과의 imageLinks는 카드의 assetId와 원래 링크 대상이다.
 */
export function importMarkdownToBoard(
    markdown: string,
    targetBoard: BoardInfo,
    images: ReadonlyMap<string, ResolvedMarkdownImage> = new Map(),
): MarkdownImportResult {
    const rawSections = parseMarkdownToSections(markdown, (link) => images.has(link.target));
    if (rawSections.length === 0) {
        throw new Error("The Markdown file is empty.");
    }

    const expanded = splitOversizedAttachments(rawSections);
    const limited = expanded.slice(0, maxImportedSections);
    let droppedSections = Math.max(0, expanded.length - limited.length);

    const layouts = limited.map((section) => ({
        section,
        layout: computeSectionLayout(section, images),
    }));

    const memos: BoardMemo[] = [];
    const tables: BoardTable[] = [];
    const mermaids: BoardMermaid[] = [];
    const boardImages: BoardImage[] = [];
    const imageLinks: Record<string, string> = {};

    let nextZ = 1;
    let nextMemoId = 1;
    let nextTableId = 1;
    let nextMermaidId = 1;
    let nextImageId = 1;

    const random = createSeededRandom(markdown);
    const occupied: Rect[] = [];
    let previous: PreviousSection | null = null;

    const scatterSections = layouts.map(({ layout }) => toScatterSection(layout));

    for (const [index, { section, layout }] of layouts.entries()) {
        const scatterSection = scatterSections[index];
        const position = findSectionPosition(
            scatterSection,
            targetBoard,
            occupied,
            random,
            previous,
            scatterSections[index + 1] ?? null,
        );
        if (!position) {
            droppedSections += 1;
            continue;
        }
        const box = { x: position.x, y: position.y, width: scatterSection.width, height: scatterSection.height };
        occupied.push(box);
        previous = {
            box,
            memoCenter: { x: position.x + scatterSection.memoCenter.x, y: position.y + scatterSection.memoCenter.y },
        };

        const memoX = Math.round(position.x + layout.memoOffsetX);
        const memoY = Math.round(position.y);
        const content = compileSectionContent(section);

        memos.push({
            id: nextMemoId,
            syncId: createSyncId(),
            boardId: targetBoard.boardId,
            content,
            color: defaultMemoColor,
            sortOrder: nextMemoId,
            x: memoX,
            y: memoY,
            z: nextZ++,
            width: layout.memoWidth,
            height: layout.memoHeight,
        });
        nextMemoId += 1;

        for (const item of layout.attachments) {
            const placed: PlacedAttachment = {
                attachment: item.attachment,
                x: Math.round(position.x + item.offsetX),
                y: Math.round(position.y + item.offsetY),
                width: item.width,
                height: item.height,
            };
            if (placed.attachment.type === "table") {
                tables.push({
                    id: nextTableId++,
                    syncId: createSyncId(),
                    boardId: targetBoard.boardId,
                    source: placed.attachment.source,
                    x: placed.x,
                    y: placed.y,
                    z: nextZ++,
                    width: placed.width,
                    height: placed.height,
                });
            } else if (placed.attachment.type === "mermaid") {
                mermaids.push({
                    id: nextMermaidId++,
                    syncId: createSyncId(),
                    boardId: targetBoard.boardId,
                    source: placed.attachment.source,
                    x: placed.x,
                    y: placed.y,
                    z: nextZ++,
                    width: placed.width,
                    height: placed.height,
                });
            } else {
                const { link } = placed.attachment;
                const image = images.get(link.target)!;
                const assetId = createAssetId();
                imageLinks[assetId] = link.target;
                boardImages.push({
                    imageId: nextImageId++,
                    syncId: createSyncId(),
                    boardId: targetBoard.boardId,
                    assetId,
                    url: "",
                    data: image.data,
                    mimeType: image.mimeType,
                    label: link.label,
                    x: placed.x,
                    y: placed.y,
                    z: nextZ++,
                    width: placed.width,
                    height: placed.height,
                });
            }
        }
    }

    if (memos.length === 0) {
        throw new Error("The Markdown content could not fit on this board.");
    }

    const snapshot = parseBoardSnapshot({
        board: targetBoard,
        memos,
        images: boardImages,
        mermaids,
        tables,
        strokes: [],
    });

    return {
        snapshot,
        stats: {
            memos: memos.length,
            tables: tables.length,
            mermaids: mermaids.length,
            images: boardImages.length,
        },
        droppedSections,
        imageLinks,
    };
}
