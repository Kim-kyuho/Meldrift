import { describe, expect, it } from "vitest";
import { parseCanvasFile, serializeCanvasFile } from "../src/board-canvas-json";
import { importMarkdownToBoard } from "../src/board-markdown-import";
import { defaultBoard } from "../src/board-state";

const markdownSha = "a".repeat(40);
const images = new Map([["shot.png", { data: new Uint8Array([1, 2]), mimeType: "image/png", width: 10, height: 10 }]]);
const imported = importMarkdownToBoard("# A\n\n![shot](shot.png)\n\n| x | y |\n| --- | --- |\n| 1 | 2 |\n", defaultBoard, images);

describe("배치 파일", () => {
    it("이미지 바이트 없이 쓰고 같은 보드로 읽는다", () => {
        const text = serializeCanvasFile({ markdownSha, imageLinks: imported.imageLinks, snapshot: imported.snapshot });
        expect(text).not.toContain("\"data\": {");
        expect(text.startsWith("{\n  \"format\": \"meldrift-canvas\",\n  \"version\": 1,\n  \"markdownSha\"")).toBe(true);

        const canvas = parseCanvasFile(text);
        expect(canvas.markdownSha).toBe(markdownSha);
        expect(canvas.imageLinks).toEqual(imported.imageLinks);
        expect(canvas.snapshot.memos).toEqual(imported.snapshot.memos);
        expect(canvas.snapshot.tables).toEqual(imported.snapshot.tables);
        expect(canvas.snapshot.images[0]).toEqual({ ...imported.snapshot.images[0], data: null });
        expect(serializeCanvasFile(canvas)).toBe(text);
    });

    it("키 순서가 입력 순서와 상관없이 같다", () => {
        const memo = imported.snapshot.memos[0];
        const shuffled = Object.fromEntries(Object.entries(memo).reverse()) as typeof memo;
        const snapshot = { ...imported.snapshot, memos: [shuffled] };
        expect(serializeCanvasFile({ markdownSha, imageLinks: {}, snapshot }))
            .toBe(serializeCanvasFile({ markdownSha, imageLinks: {}, snapshot: { ...imported.snapshot, memos: [memo] } }));
    });

    it("형식이나 버전이 다르면 읽지 않는다", () => {
        const text = serializeCanvasFile({ markdownSha, imageLinks: {}, snapshot: imported.snapshot });
        expect(() => parseCanvasFile(text.replace("\"version\": 1", "\"version\": 2"))).toThrow("unsupported format");
        expect(() => parseCanvasFile(text.replace(markdownSha, "short"))).toThrow("invalid");
        expect(() => parseCanvasFile("null")).toThrow("unsupported format");
    });
});
