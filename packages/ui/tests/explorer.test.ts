import { describe, expect, it } from "vitest";
import { explorerCanvasPath, indexExplorerFiles, readExplorerDisk, writeExplorerDisk, type ExplorerDirectory } from "../src/features/explorer/explorer-files";

function inputFile(path: string, contents = "") {
    const file = new File([contents], path.split("/").at(-1)!);
    return Object.defineProperty(file, "webkitRelativePath", { value: path });
}

function mockDirectory(disk: Map<string, ArrayBuffer>, dir = ""): ExplorerDirectory {
    return {
        getDirectoryHandle: async (name: string) => mockDirectory(disk, dir + name + "/"),
        getFileHandle: async (name: string, options?: { create?: boolean }) => {
            const key = dir + name;
            if (!disk.has(key) && !options?.create) {
                throw new DOMException("Not found", "NotFoundError");
            }
            return {
                getFile: async () => ({
                    size: disk.get(key)?.byteLength ?? 0,
                    arrayBuffer: async () => disk.get(key)?.slice(0) ?? new ArrayBuffer(0),
                }),
                createWritable: async () => {
                    let pending: ArrayBuffer;
                    return {
                        write: async (bytes: ArrayBuffer) => { pending = bytes; },
                        close: async () => { disk.set(key, pending); },
                        abort: async () => {},
                    };
                },
            };
        },
    } as unknown as ExplorerDirectory;
}

describe("Explorer 파일 인덱스", () => {
    it("하위 폴더의 동명 문서와 문서별 저장을 분리하고 공용 SQLite를 제외한다", () => {
        const saved = inputFile("project/.meldrift/canvases/docs/b/notes.md.sqlite");
        const { tree, sidecars } = indexExplorerFiles([
            inputFile("project/docs/b/notes.md"), inputFile("project/docs/a/notes.md"),
            inputFile("project/.meldrift/internal.md"), inputFile("project/.git/ignored.md"),
            inputFile("project/.meldrift/canvas.sqlite"), saved,
        ]);

        expect([...sidecars.keys()]).toEqual([explorerCanvasPath("docs/b/notes.md").join("/")]);
        expect(sidecars.values().next().value).toBe(saved);
        expect(tree.name).toBe("project");
        expect(tree.entries.get("docs")).toMatchObject({ children: ["docs/a", "docs/b"] });
        expect([...tree.entries.keys()]).toContain("docs/a/notes.md");
        expect([...tree.entries.keys()]).toContain("docs/b/notes.md");
        expect([...tree.entries.keys()].some((key) => key.includes(".meldrift") || key.includes(".git"))).toBe(false);
    });

    it("캔버스 경로에 원본 확장자를 보존하고 상대 경로 이탈을 거부한다", () => {
        expect(explorerCanvasPath("docs/Notes.markdown")).toEqual([".meldrift", "canvases", "docs", "Notes.markdown.sqlite"]);
        expect(() => explorerCanvasPath("../notes.md")).toThrow("invalid");
        expect(() => explorerCanvasPath("/notes.md")).toThrow("invalid");
        expect(() => explorerCanvasPath("docs//notes.md")).toThrow("invalid");
    });
});

describe("Explorer 디스크 저장", () => {
    it("같은 이름의 문서는 경로별로 저장하고 외부 변경을 덮어쓰지 않는다", async () => {
        const original = Uint8Array.of(9).buffer;
        const disk = new Map([[".meldrift/canvas.sqlite", original]]);
        const root = mockDirectory(disk);
        const a = "a/notes.md";
        const b = "b/notes.md";
        const bytes = Uint8Array.of(1, 2, 3).buffer;
        const other = Uint8Array.of(4, 5, 6).buffer;

        expect(await readExplorerDisk(root, a)).toBeNull();
        const version = await writeExplorerDisk(root, a, null, bytes);
        await writeExplorerDisk(root, b, null, other);
        expect(await readExplorerDisk(root, a)).toMatchObject({ version });
        expect(new Uint8Array((await readExplorerDisk(root, b))!.bytes)).toEqual(new Uint8Array(other));
        const aPath = explorerCanvasPath(a).join("/");
        disk.set(aPath, other);
        await expect(writeExplorerDisk(root, a, version, bytes)).rejects.toThrow("changed on disk");
        expect(disk.get(aPath)).toBe(other);
        expect(disk.get(".meldrift/canvas.sqlite")).toBe(original);
    });
});
