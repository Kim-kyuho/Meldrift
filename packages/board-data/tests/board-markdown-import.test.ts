import { describe, expect, it } from "vitest";
import { scatterMinGap } from "@meldrift/core/board-plan";
import { resolveMemoCornerLinks } from "@meldrift/core/cards";
import { buildBoardDocumentSections, compileBoardMarkdown } from "../src/board-markdown";
import {
    importMarkdownToBoard,
    parseMarkdownToSections,
} from "../src/board-markdown-import";
import { defaultBoard, type BoardSnapshot } from "../src/board-state";

type Box = { x: number; y: number; width: number; height: number };

// 섹션마다 메모와 연결된 첨부 카드를 감싸는 사각형.
function getSectionBoxes(snapshot: BoardSnapshot): Box[] {
    const cardsByKey = new Map<string, Box>([
        ...snapshot.tables.map((card) => [`table:${card.id}`, card] as const),
        ...snapshot.mermaids.map((card) => [`mermaid:${card.id}`, card] as const),
    ]);
    return buildBoardDocumentSections(snapshot).sections.map((section) => {
        const memo = snapshot.memos.find((item) => item.id === section.memoId)!;
        const cards: Box[] = [memo, ...section.attachments.map((att) => cardsByKey.get(`${att.kind}:${att.id}`)!)];
        const left = Math.min(...cards.map((card) => card.x));
        const top = Math.min(...cards.map((card) => card.y));
        const right = Math.max(...cards.map((card) => card.x + card.width));
        const bottom = Math.max(...cards.map((card) => card.y + card.height));
        return { x: left, y: top, width: right - left, height: bottom - top };
    });
}

function getPositions(snapshot: BoardSnapshot) {
    return [...snapshot.memos, ...snapshot.tables, ...snapshot.mermaids].map(({ x, y, width, height }) => ({ x, y, width, height }));
}

describe("parseMarkdownToSections", () => {
    it("splits ATX headings (# ~ ######) into separate sections while ignoring # inside fenced code blocks", () => {
        const md = [
            "Intro paragraph before first heading.",
            "",
            "# Section 1",
            "Body 1",
            "```bash",
            "# This comment is NOT a heading",
            "echo hello",
            "```",
            "",
            "###### Section 6",
            "Deep section",
        ].join("\n");

        const sections = parseMarkdownToSections(md);
        expect(sections).toHaveLength(3);
        expect(sections[0].headingLevel).toBeNull();
        expect(sections[0].markdown).toContain("Intro paragraph");
        expect(sections[1].headingLevel).toBe(1);
        expect(sections[1].markdown).toContain("# This comment is NOT a heading");
        expect(sections[2].headingLevel).toBe(6);
        expect(sections[2].headingTitle).toBe("Section 6");
    });

    it("extracts GFM tables and mermaid blocks as attachments while preserving non-mermaid code blocks", () => {
        const md = [
            "## Architecture",
            "Overview text",
            "",
            "| Name | Value |",
            "| --- | ---: |",
            "| Alpha \\| One | Line1<br>Line2 |",
            "| Beta | Two |",
            "",
            "```mermaid",
            "flowchart LR",
            "  A --> B",
            "```",
            "",
            "```ts",
            "const x = 1;",
            "```",
        ].join("\n");

        const sections = parseMarkdownToSections(md);
        expect(sections).toHaveLength(1);
        expect(sections[0].attachments).toHaveLength(2);

        const table = sections[0].attachments[0];
        expect(table.type).toBe("table");
        if (table.type === "table") {
            expect(table.source.columns.map((c) => c.name)).toEqual(["Name", "Value"]);
            expect(table.source.rows).toHaveLength(2);
            const [col0, col1] = table.source.columns;
            expect(table.source.rows[0].cells[col0.id]).toBe("Alpha | One");
            expect(table.source.rows[0].cells[col1.id]).toBe("Line1\nLine2");
        }

        const mermaid = sections[0].attachments[1];
        expect(mermaid.type).toBe("mermaid");
        if (mermaid.type === "mermaid") {
            expect(mermaid.source).toBe("flowchart LR\n  A --> B");
        }

        expect(sections[0].markdown).toContain("Overview text");
        expect(sections[0].markdown).toContain("const x = 1;");
        expect(sections[0].markdown).not.toContain("Alpha");
        expect(sections[0].markdown).not.toContain("flowchart LR");
    });
});

describe("importMarkdownToBoard", () => {
    it("places table and mermaid cards within 75px memo corners and preserves order on Markdown round-trip", () => {
        const md = [
            "# Overview",
            "First memo summary.",
            "",
            "| Key | Role |",
            "| --- | --- |",
            "| A | First |",
            "",
            "```mermaid",
            "flowchart TD",
            "  Start --> End",
            "```",
            "",
            "## Next Step",
            "Second memo body.",
        ].join("\n");

        const { snapshot, stats, droppedSections } = importMarkdownToBoard(md, defaultBoard);
        expect(droppedSections).toBe(0);
        expect(stats).toEqual({ memos: 2, tables: 1, mermaids: 1, images: 0 });
        expect(snapshot.memos.map((m) => m.sortOrder)).toEqual([1, 2]);

        const links = resolveMemoCornerLinks(snapshot.memos, [
            ...snapshot.tables.map((t) => ({ type: "table" as const, id: t.id, x: t.x, y: t.y, z: t.z, width: t.width, height: t.height })),
            ...snapshot.mermaids.map((d) => ({ type: "mermaid" as const, id: d.id, x: d.x, y: d.y, z: d.z, width: d.width, height: d.height })),
        ]);
        expect(links).toHaveLength(2);
        expect(links.every((link) => link.memoId === snapshot.memos[0].id)).toBe(true);

        const recompiled = compileBoardMarkdown(snapshot);
        const idxOverview = recompiled.indexOf("# Overview");
        const idxTable = recompiled.indexOf("| Key | Role |");
        const idxMermaid = recompiled.indexOf("```mermaid");
        const idxNext = recompiled.indexOf("## Next Step");
        expect(idxOverview).toBeGreaterThanOrEqual(0);
        expect(idxTable).toBeGreaterThan(idxOverview);
        expect(idxMermaid).toBeGreaterThan(idxTable);
        expect(idxNext).toBeGreaterThan(idxMermaid);
    });

    it("auto-splits sections with more than 4 attachments into continuation memo cards", () => {
        const blocks = [
            "# Heavy Section",
            "```mermaid\nflowchart LR\n  A1 --> B1\n```",
            "```mermaid\nflowchart LR\n  A2 --> B2\n```",
            "```mermaid\nflowchart LR\n  A3 --> B3\n```",
            "```mermaid\nflowchart LR\n  A4 --> B4\n```",
            "```mermaid\nflowchart LR\n  A5 --> B5\n```",
        ].join("\n\n");

        const { snapshot, stats } = importMarkdownToBoard(blocks, defaultBoard);
        expect(stats.memos).toBe(2);
        expect(stats.mermaids).toBe(5);
        expect(snapshot.memos[1].content).toContain("Heavy Section (2)");

        const recompiled = compileBoardMarkdown(snapshot);
        expect(recompiled).toContain("A1 --> B1");
        expect(recompiled).toContain("A5 --> B5");
    });

    it("escapes raw HTML in imported Markdown to prevent XSS", () => {
        const md = "# Safe\n\n<script>alert(1)</script><img src=x onerror=alert(2)>";
        const { snapshot } = importMarkdownToBoard(md, defaultBoard);
        expect(snapshot.memos[0].content).not.toContain("<script>");
        expect(snapshot.memos[0].content).not.toContain("<img");
        expect(snapshot.memos[0].content).toContain("&lt;script&gt;");
    });

    it("removes formatting newlines between blocks but keeps soft breaks and code block text", () => {
        const md = "# Title\n\nPara one\nsoft line\n\nline  \nnext\n\n- a\n  - b\n\n> quote\n\n```\nx\n\n```";
        const { snapshot } = importMarkdownToBoard(md, defaultBoard);
        expect(snapshot.memos[0].content).toBe(
            '<h1 id="title">Title</h1><p>Para one\nsoft line</p><p>line<br>next</p>'
                + "<ul><li>a<ul><li>b</li></ul></li></ul><blockquote><p>quote</p></blockquote>"
                + "<pre><code>x\n\n</code></pre>",
        );
    });

    it("reserves full minimum height for tall GFM tables so following sections do not overlap", () => {
        const rows = Array.from({ length: 17 }, (_, index) => `| Row ${index + 1} | Detail ${index + 1} |`);
        const md = [
            "# Table Section",
            "",
            "| Name | Description |",
            "| --- | --- |",
            ...rows,
            "",
            "# Next Section",
            "Should not overlap the tall table.",
        ].join("\n");

        const { snapshot } = importMarkdownToBoard(md, defaultBoard);
        expect(snapshot.tables).toHaveLength(1);
        expect(snapshot.memos).toHaveLength(2);
        expect(snapshot.tables[0].height).toBeGreaterThanOrEqual(94 + 17 * 37);
        const [first, second] = getSectionBoxes(snapshot);
        const apart = first.x + first.width + scatterMinGap <= second.x
            || second.x + second.width + scatterMinGap <= first.x
            || first.y + first.height + scatterMinGap <= second.y
            || second.y + second.height + scatterMinGap <= first.y;
        expect(apart).toBe(true);
    });

    it("keeps the first section and its left attachments 400px inside the board edges", () => {
        const mermaid = (index: number) => ["```mermaid", "flowchart LR", `  A${index} --> B${index}`, "```", ""];
        const md = ["# Wide", "Body", "", ...mermaid(1), ...mermaid(2), ...mermaid(3), ...mermaid(4)].join("\n");

        const { snapshot } = importMarkdownToBoard(md, defaultBoard);
        const [box] = getSectionBoxes(snapshot);
        expect({ x: box.x, y: box.y }).toEqual({ x: 400, y: 400 });
        expect(snapshot.memos[0].x).toBe(400 + 480 + 24);
    });

    it("fits table columns to cell text up to 280px and grows rows for wrapped text so nothing is clipped", () => {
        const longText = "Supports social login and email login, and keeps the session across devices for thirty days.";
        const md = [
            "# Features",
            "",
            "| Area | Description | 상태 |",
            "| --- | --- | --- |",
            `| Login | ${longText} | 완료 |`,
            "| Payment | Card | 진행 중 |",
        ].join("\n");

        const { snapshot } = importMarkdownToBoard(md, defaultBoard);
        const [table] = snapshot.tables;
        const [area, description, status] = table.source.columns;
        expect(description.width).toBe(280);
        expect(area.width).toBeGreaterThanOrEqual(80);
        expect(area.width).toBeLessThan(280);
        expect(status.width).toBeLessThan(280);

        const [loginRow, paymentRow] = table.source.rows;
        expect(loginRow.height).toBeGreaterThan(37);
        expect(paymentRow.height).toBeUndefined();

        const columnsWidth = table.source.columns.reduce((sum, column) => sum + column.width!, 0);
        expect(table.width).toBe(Math.max(360, 42 + columnsWidth));
        expect(table.height).toBe(94 + loginRow.height! + 37);
    });

    it("chains sections 279-600px from the previous one, keeps them 279px apart from each other, puts left-moving sections fully below and upward sections fully right, and repeats the same layout for the same Markdown", () => {
        const md = Array.from({ length: 14 }, (_, index) => [
            `## Section ${index + 1}`,
            `Body ${index + 1}`,
            "",
            ...(index % 2 === 0 ? ["| Key | Value |", "| --- | --- |", `| K${index} | V${index} |`, ""] : []),
            ...(index % 3 === 0 ? ["```mermaid", "flowchart LR", `  A${index} --> B${index}`, "```", ""] : []),
        ].join("\n")).join("\n");

        const { snapshot, droppedSections } = importMarkdownToBoard(md, defaultBoard);
        expect(droppedSections).toBe(0);
        expect(new Set(snapshot.memos.map((memo) => memo.x)).size).toBeGreaterThan(1);
        expect(getPositions(importMarkdownToBoard(md, defaultBoard).snapshot)).toEqual(getPositions(snapshot));

        const boxes = getSectionBoxes(snapshot);
        const minSectionGap = scatterMinGap + 200;
        for (let i = 0; i < boxes.length; i += 1) {
            for (let j = i + 1; j < boxes.length; j += 1) {
                const apart = boxes[i].x + boxes[i].width + minSectionGap <= boxes[j].x
                    || boxes[j].x + boxes[j].width + minSectionGap <= boxes[i].x
                    || boxes[i].y + boxes[i].height + minSectionGap <= boxes[j].y
                    || boxes[j].y + boxes[j].height + minSectionGap <= boxes[i].y;
                expect(apart).toBe(true);
            }
        }
        // 섹션마다 앞 섹션과의 빈 간격(가로·세로 중 큰 값)이 600px 이하로 이어진다
        for (let index = 1; index < boxes.length; index += 1) {
            const [a, b] = [boxes[index - 1], boxes[index]];
            const horizontal = Math.max(0, b.x - (a.x + a.width), a.x - (b.x + b.width));
            const vertical = Math.max(0, b.y - (a.y + a.height), a.y - (b.y + b.height));
            expect(Math.max(horizontal, vertical)).toBeLessThanOrEqual(600);
            // 앞 섹션보다 왼쪽(묶음 중심 기준)으로 가면 묶음 전체가 앞 섹션 묶음 아래 끝보다 아래에 놓인다
            if (b.x + b.width / 2 < a.x + a.width / 2) {
                expect(b.y).toBeGreaterThanOrEqual(a.y + a.height);
            }
            // 앞 섹션보다 위(묶음 중심 기준)로 가면 묶음 전체가 앞 섹션 묶음 오른쪽 끝보다 오른쪽에 놓인다
            if (b.y + b.height / 2 < a.y + a.height / 2) {
                expect(b.x).toBeGreaterThanOrEqual(a.x + a.width);
            }
        }

        const sections = buildBoardDocumentSections(snapshot).sections;
        expect(sections.map((section) => section.attachments.length)).toEqual([2, 0, 1, 1, 1, 0, 2, 0, 1, 1, 1, 0, 2, 0]);

        // 첫 섹션은 보드 왼쪽·위에서 400px 안쪽, 다음 메모는 앞 메모 중심의 왼쪽 위 사분면으로 가지 않는다
        expect({ x: boxes[0].x, y: boxes[0].y }).toEqual({ x: 400, y: 400 });
        expect({ x: snapshot.memos[0].x, y: snapshot.memos[0].y }).toEqual({ x: 400, y: 400 });
        const centers = [...snapshot.memos]
            .sort((a, b) => a.sortOrder - b.sortOrder)
            .map((memo) => ({ x: memo.x + memo.width / 2, y: memo.y + memo.height / 2 }));
        for (let index = 1; index < centers.length; index += 1) {
            const upperLeft = centers[index].x < centers[index - 1].x && centers[index].y < centers[index - 1].y;
            expect(upperLeft).toBe(false);
        }
        const recompiled = compileBoardMarkdown(snapshot);
        const headingIndexes = Array.from({ length: 14 }, (_, index) => recompiled.indexOf(`## Section ${index + 1}`));
        expect(headingIndexes).toEqual([...headingIndexes].sort((a, b) => a - b));
    });

    it("throws on empty Markdown input", () => {
        expect(() => importMarkdownToBoard("   \n\t  ", defaultBoard)).toThrow("The Markdown file is empty.");
    });
});
