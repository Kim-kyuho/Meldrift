import { describe, expect, it } from "vitest";
import {
    buildBoardDocumentSections,
    renderBoardMarkdownSections,
    renderBoardMarkdownWithSource,
} from "../src/board-markdown";
import {
    findMarkdownImageLinks,
    importMarkdownToBoard,
    readMarkdownSource,
    type ResolvedMarkdownImage,
} from "../src/board-markdown-import";
import { defaultBoard, type BoardSnapshot } from "../src/board-state";

const document = [
    "Intro with *emphasis* and a [link](https://example.com).",
    "",
    "",
    "# Setup",
    "",
    "* first",
    "* second",
    "",
    "| Name | Value |",
    "|------|-------|",
    "| a    | 1     |",
    "",
    "## Diagram",
    "```mermaid",
    "flowchart LR",
    "  A --> B",
    "```",
    "Trailing text   ",
    "## Code",
    "",
    "```ts",
    "const x = 1;",
    "```",
].join("\n");

const pixel: ResolvedMarkdownImage = { data: new Uint8Array([1, 2, 3]), mimeType: "image/png", width: 800, height: 600 };

function exportWithSource(snapshot: BoardSnapshot, markdown: string, images: ReadonlyMap<string, ResolvedMarkdownImage> = new Map()) {
    const source = readMarkdownSource(markdown, (link) => images.has(link.target));
    const sections = buildBoardDocumentSections(snapshot).sections;
    return { sections, source };
}

function imagePathsFor(snapshot: BoardSnapshot, imageLinks: Record<string, string>) {
    return new Map(snapshot.images.map((image) => [`./screenshot/image-${image.imageId}.png`, imageLinks[image.assetId]]));
}

describe("원문을 기준으로 마크다운 내보내기", () => {
    it("고치지 않은 문서는 원문과 같다", () => {
        for (const markdown of [document, `${document}\n`, `﻿${document.replaceAll("\n", "\r\n")}\r\n`]) {
            const { snapshot } = importMarkdownToBoard(markdown, defaultBoard);
            const { sections, source } = exportWithSource(snapshot, markdown);
            expect(renderBoardMarkdownWithSource(sections, source)).toBe(markdown);
        }
    });

    it("메모 하나를 고치면 그 섹션만 다시 쓴다", () => {
        const { snapshot } = importMarkdownToBoard(document, defaultBoard);
        const { sections, source } = exportWithSource(snapshot, document);
        const edited = sections.map((section) => section.html.includes("Setup")
            ? { ...section, html: "<h1>Setup</h1><ul><li>first</li><li>changed</li></ul>" }
            : section);

        const lines = renderBoardMarkdownWithSource(edited, source).split("\n");
        expect(lines.slice(0, 3)).toEqual(document.split("\n").slice(0, 3));
        expect(lines).toContain("- changed");
        expect(lines).toContain("| Name | Value |");
        expect(lines.slice(-10)).toEqual(document.split("\n").slice(-10));
    });

    it("지운 메모의 섹션은 빠지고 나머지 원문은 남는다", () => {
        const { snapshot } = importMarkdownToBoard(document, defaultBoard);
        const { sections, source } = exportWithSource(snapshot, document);
        const markdown = renderBoardMarkdownWithSource(sections.filter((section) => !section.html.includes("Diagram")), source);

        expect(markdown).not.toContain("flowchart LR");
        expect(markdown).toContain("Intro with *emphasis*");
        expect(markdown.endsWith("```")).toBe(true);
    });

    it("순서를 바꾼 섹션은 빈 줄로 나눈다", () => {
        const markdown = "# A\na\n# B\nb\n";
        const { snapshot } = importMarkdownToBoard(markdown, defaultBoard);
        const { sections, source } = exportWithSource(snapshot, markdown);
        expect(renderBoardMarkdownWithSource([...sections].reverse(), source)).toBe("# B\nb\n\n# A\na\n");
    });

    it("새로 만든 문서는 원문 없이 마지막 줄바꿈을 붙인다", () => {
        const { snapshot } = importMarkdownToBoard("# New\ntext", defaultBoard);
        const sections = buildBoardDocumentSections(snapshot).sections;
        const empty = readMarkdownSource("");
        expect(renderBoardMarkdownWithSource(sections, empty)).toBe(`${renderBoardMarkdownSections(sections)}\n`);
    });
});

describe("이미지 줄", () => {
    const markdown = [
        "# Shots",
        "",
        "![first shot](../screenshot/a.png)",
        "",
        "Inline ![not a card](b.png) image.",
        "",
        "![missing](c.png)",
    ].join("\n");

    it("받은 이미지만 이미지 카드가 되고 원래 링크를 기록한다", () => {
        expect(findMarkdownImageLinks(markdown)).toEqual([
            { label: "first shot", target: "../screenshot/a.png" },
            { label: "missing", target: "c.png" },
        ]);

        const images = new Map([["../screenshot/a.png", pixel]]);
        const { snapshot, imageLinks, stats } = importMarkdownToBoard(markdown, defaultBoard, images);
        expect(stats.images).toBe(1);
        expect(snapshot.images[0]).toMatchObject({ label: "first shot", url: "", mimeType: "image/png", width: 400, height: 300 });
        expect(imageLinks).toEqual({ [snapshot.images[0].assetId]: "../screenshot/a.png" });
        expect(snapshot.memos[0].content).toContain("![missing](c.png)");
        expect(snapshot.memos[0].content).not.toContain("first shot");

        const { sections, source } = exportWithSource(snapshot, markdown, images);
        expect(renderBoardMarkdownWithSource(sections, source, imagePathsFor(snapshot, imageLinks))).toBe(markdown);
    });

    it("섹션을 다시 쓸 때 이미지 문법을 이스케이프하지 않는다", () => {
        const images = new Map([["../screenshot/a.png", pixel]]);
        const { snapshot, imageLinks } = importMarkdownToBoard(markdown, defaultBoard, images);
        const { sections, source } = exportWithSource(snapshot, markdown, images);
        const edited = sections.map((section) => ({ ...section, html: `${section.html}<p>more</p>` }));

        const rendered = renderBoardMarkdownWithSource(edited, source, imagePathsFor(snapshot, imageLinks));
        expect(rendered).toContain("![missing](c.png)");
        expect(rendered).toContain("Inline ![not a card](b.png) image.");
        expect(rendered).toContain("![first shot](../screenshot/a.png)");
        expect(rendered).not.toContain("\\[");
    });
});

describe("다시 쓰는 섹션의 목록 규칙", () => {
    it("목록 기호 뒤에 공백 하나를 쓴다", () => {
        const { snapshot } = importMarkdownToBoard("# List\n\n- a\n  - b\n- c\n\n1. one\n2. two\n", defaultBoard);
        const sections = buildBoardDocumentSections(snapshot).sections;
        expect(renderBoardMarkdownSections(sections)).toBe("# List\n\n- a\n  - b\n- c\n\n1. one\n2. two");
    });
});
