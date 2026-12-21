import { describe, expect, it, vi } from "vitest";
import { findFileLanguage } from "@meldrift/code-engine";
import { gitBlobSha, GithubError, type GithubClient, type GithubRepository, type GithubTreeEntry } from "../src/features/github/github-api";
import type { GithubChange } from "../src/features/github/github-changes";
import { GithubCodeFiles, maxIndexedCodeFiles, parseCodeLayout } from "../src/features/github/github-code";
import { isCodePath } from "../src/features/github/github-paths";
import { renamedCodePath, type GithubRepositoryTree } from "../src/features/github/github-project";

const repository: GithubRepository = { id: 1, owner: "octo", name: "app", fullName: "octo/app", defaultBranch: "main" };
const encode = (text: string) => new TextEncoder().encode(text);

async function fakeTree(files: Record<string, Uint8Array>, complete = true) {
    const blobs = new Map<string, Uint8Array>();
    const entries = new Map<string, GithubTreeEntry>();
    for (const [path, bytes] of Object.entries(files)) {
        const sha = await gitBlobSha(bytes);
        blobs.set(sha, bytes);
        entries.set(path, { path, type: "blob", mode: "100644", sha, size: bytes.byteLength });
    }
    const blob = vi.fn(async (_repository: GithubRepository, sha: string) => blobs.get(sha)!);
    const tree: GithubRepositoryTree = {
        head: { commitSha: "commit-1", treeSha: "tree-1" },
        entries,
        loadedDirectories: new Set([""]),
        complete,
    };
    return { tree, blob, client: { blob } as unknown as GithubClient };
}

const typescript = findFileLanguage("a.ts")!;
const python = findFileLanguage("a.py")!;

describe("GitHub 코드 파일 색인", () => {
    it("같은 언어 파일과 tsconfig만 받고, 로컬 기록과 제외 폴더는 원격에서 받지 않는다", async () => {
        const { tree, blob, client } = await fakeTree({
            "src/a.ts": encode("export const a = 1;\n"),
            "src/b.ts": encode("import { a } from \"./a\";\n"),
            "src/old.ts": encode("export const old = 1;\n"),
            "src/latin1.ts": new Uint8Array([0xff, 0xfe, 0x41]),
            "tsconfig.json": encode("{}"),
            "README.md": encode("# App\n"),
            "node_modules/x/index.ts": encode("export {};\n"),
            "dist/c.js": encode("export {};\n"),
            "meldrift/canvases/src/a.ts.json": encode("{}"),
        });
        const changes: GithubChange[] = [
            { kind: "code", path: "src/a.ts", origin: null, deleted: false, text: "export const a = 2;\n", updatedAt: 0 },
            { kind: "code", path: "src/old.ts", origin: null, deleted: true, text: null, updatedAt: 0 },
        ];
        const files = new GithubCodeFiles(client, repository, tree);
        const progress: number[] = [];

        expect(await files.index(typescript, changes, ({ loaded }) => progress.push(loaded))).toBe("indexed");
        expect(files.project.paths.sort()).toEqual(["/src/a.ts", "/src/b.ts", "/tsconfig.json"]);
        expect(files.read("src/a.ts")).toBe("export const a = 2;\n");
        expect(blob).toHaveBeenCalledTimes(3);
        expect(progress.at(-1)).toBe(3);
        expect(await files.index(typescript, changes, () => undefined)).toBe("indexed");
        expect(blob).toHaveBeenCalledTimes(3);
    });

    it("열린 파일의 내용은 원격 내용으로 덮지 않는다", async () => {
        const { tree, client } = await fakeTree({ "main.py": encode("x = 1\n"), "lib.py": encode("y = 1\n") });
        const files = new GithubCodeFiles(client, repository, tree);
        files.write("main.py", "x = 2\n");
        await files.index(python, [], () => undefined);
        expect(files.read("main.py")).toBe("x = 2\n");
        expect(files.read("lib.py")).toBe("y = 1\n");
    });

    it("파일이 상한보다 많거나 트리가 잘렸으면 받지 않는다", async () => {
        const many = Object.fromEntries(Array.from({ length: maxIndexedCodeFiles + 1 }, (_, index) => [`m${index}.py`, encode("")]));
        const large = await fakeTree(many);
        expect(await new GithubCodeFiles(large.client, repository, large.tree).index(python, [], () => undefined)).toBe("too-many-files");
        expect(large.blob).not.toHaveBeenCalled();

        const partial = await fakeTree({ "a.py": encode("") }, false);
        expect(await new GithubCodeFiles(partial.client, repository, partial.tree).index(python, [], () => undefined)).toBe("incomplete-tree");
    });

    it("요청 한도 오류는 색인을 멈추고 알린다", async () => {
        const { tree, blob, client } = await fakeTree({ "a.py": encode(""), "b.py": encode("") });
        blob.mockRejectedValue(new GithubError(403, 30));
        await expect(new GithubCodeFiles(client, repository, tree).index(python, [], () => undefined)).rejects.toThrow("limiting requests");
    });
});

describe("GitHub 코드 파일 경로와 배치", () => {
    it("md와 바이너리가 아닌 파일은 코드 파일로 열고, 이름을 바꿀 때도 md나 바이너리로 바꾸지 않는다", () => {
        expect(isCodePath("src/App.tsx")).toBe(true);
        expect(isCodePath("src/Main.java")).toBe(true);
        expect(isCodePath("package.json")).toBe(true);
        expect(isCodePath("Dockerfile")).toBe(true);
        expect(isCodePath(".github/workflows/ci.yml")).toBe(true);
        expect(isCodePath("docs/guide.md")).toBe(false);
        expect(isCodePath("assets/Logo.PNG")).toBe(false);
        expect(isCodePath("fonts/inter.woff2")).toBe(false);

        const change = { path: "src/a.ts", origin: { path: "src/a.ts", commitSha: "c", sha: "s", text: "" } };
        const remote = ["src/a.ts", "src/b.ts"];
        expect(renamedCodePath(change, "c.tsx", remote, [])).toBe("src/c.tsx");
        expect(renamedCodePath(change, "c.txt", remote, [])).toBe("src/c.txt");
        expect(() => renamedCodePath(change, "c.md", remote, [])).toThrow("Markdown or binary");
        expect(() => renamedCodePath(change, "c.png", remote, [])).toThrow("Markdown or binary");
        expect(() => renamedCodePath(change, "b.ts", remote, [])).toThrow("already exists");
    });

    it("저장한 배치에서 깨진 값은 버린다", () => {
        expect(parseCodeLayout({
            positions: { a: { x: 1, y: 2 }, b: { x: "1", y: 2 }, c: null },
            viewport: { zoom: 1.2, scrollLeft: 0, scrollTop: 10 },
        })).toEqual({ positions: { a: { x: 1, y: 2 } }, viewport: { zoom: 1.2, scrollLeft: 0, scrollTop: 10 } });
        expect(parseCodeLayout({ positions: {}, viewport: { zoom: Number.NaN, scrollLeft: 0, scrollTop: 0 } })).toEqual({ positions: {}, viewport: null });
        expect(parseCodeLayout({ viewport: null })).toBeNull();
        expect(parseCodeLayout("x")).toBeNull();
    });
});
