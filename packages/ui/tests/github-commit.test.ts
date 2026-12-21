import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { parseCanvasFile } from "@meldrift/board-data/board-canvas-json";
import {
    gitBlobSha, GithubCommitError, type GithubClient, type GithubCommitInput, type GithubRepository, type GithubTreeEntry,
} from "../src/features/github/github-api";
import type { GithubCodeChange, GithubImageChange, GithubMarkdownChange } from "../src/features/github/github-changes";
import { openGithubCode } from "../src/features/github/github-code";
import { commitDocuments, prepareCommit } from "../src/features/github/github-commit";
import { loadRepositoryTree, openGithubDocument, uploadedMarkdownChange } from "../src/features/github/github-project";

const repository: GithubRepository = { id: 1, owner: "octo", name: "notes", fullName: "octo/notes", defaultBranch: "main" };
const pixel = new Uint8Array([137, 80, 78, 71, 1, 2, 3]);
const encode = (text: string) => new TextEncoder().encode(text);

const guide = [
    "# Guide",
    "",
    "Intro text.",
    "",
    "![old shot](../screenshot/image-old.png)",
    "",
    "## Install",
    "",
    "- npm i",
    "",
].join("\n");

function fakeRepository(initial: Record<string, Uint8Array>) {
    const files = new Map(Object.entries(initial));
    const blobs = new Map<string, Uint8Array>();
    const commits: GithubCommitInput[] = [];
    let serial = 1;
    let stale = 0;

    async function entries() {
        const list: GithubTreeEntry[] = [];
        const folders = new Set<string>();
        for (const [path, bytes] of files) {
            const sha = await gitBlobSha(bytes);
            blobs.set(sha, bytes);
            list.push({ path, type: "blob", mode: "100644", sha, size: bytes.byteLength });
            const parts = path.split("/");
            for (let index = 1; index < parts.length; index += 1) {
                folders.add(parts.slice(0, index).join("/"));
            }
        }
        for (const folder of folders) {
            list.push({ path: folder, type: "tree", mode: "040000", sha: `tree-${folder}` });
        }
        return list;
    }

    const client = {
        head: vi.fn(async () => ({ commitSha: `commit-${serial}`, treeSha: `root-${serial}` })),
        tree: vi.fn(async () => ({ entries: await entries(), truncated: false })),
        blob: vi.fn(async (_repository: GithubRepository, sha: string) => blobs.get(sha)!),
        commit: vi.fn(async (input: GithubCommitInput) => {
            if (stale > 0) {
                stale -= 1;
                throw new GithubCommitError(true, "Expected branch to point to another commit");
            }
            expect(input.expectedHeadOid).toBe(`commit-${serial}`);
            commits.push(input);
            for (const path of input.deletions) {
                expect(files.has(path)).toBe(true);
                files.delete(path);
            }
            for (const file of input.additions) {
                files.set(file.path, file.contents);
            }
            serial += 1;
            return `commit-${serial}`;
        }),
    };

    return {
        files,
        commits,
        client: client as unknown as GithubClient,
        push(path: string, text: string) {
            files.set(path, encode(text));
            serial += 1;
        },
        failStale(times: number) {
            stale = times;
        },
    };
}

async function openChange(client: GithubClient, path: string): Promise<GithubMarkdownChange> {
    const tree = await loadRepositoryTree(client, repository, "main");
    const opened = await openGithubDocument(client, repository, tree, path);
    return { path, origin: opened.origin, deleted: false, snapshot: opened.snapshot, incompleteImport: false, updatedAt: 0 };
}

beforeEach(() => {
    vi.stubGlobal("createImageBitmap", async () => ({ width: 40, height: 30, close: () => undefined }));
});

afterEach(() => {
    vi.unstubAllGlobals();
});

describe("GitHub 커밋 계획", () => {
    it("고친 섹션만 diff에 나오고 새 이미지는 추가, 지운 이미지는 삭제 후보가 된다", async () => {
        const repo = fakeRepository({
            "docs/guide.md": encode(guide),
            "screenshot/image-old.png": pixel,
            "README.md": encode("# Readme\n"),
        });
        const change = await openChange(repo.client, "docs/guide.md");
        const snapshot = change.snapshot!;
        expect(snapshot.images).toHaveLength(1);

        const memos = snapshot.memos.map((memo) => memo.content.includes("Install")
            ? { ...memo, content: "<h2>Install</h2><ul><li>npm install</li></ul>" }
            : memo);
        const added = { ...snapshot.images[0], imageId: 9, syncId: "new-image", assetId: "fresh", x: 5000, y: 5000 };
        const edited = { ...change, snapshot: { ...snapshot, memos, images: [added] } };

        const tree = await loadRepositoryTree(repo.client, repository, "main");
        const plan = await prepareCommit(repo.client, repository, tree, [edited]);
        expect(plan.referencesChecked).toBe(true);
        const [document] = plan.documents;
        expect(document).toMatchObject({ path: "docs/guide.md", kind: "M", textChanged: true, canvasChanged: true, blocked: null });
        expect(document.textAfter).toBe(guide.replace("- npm i", "- npm install").replace(/\n!\[old shot\][^\n]*\n/, ""));
        expect(document.addedImages.map((image) => image.path)).toEqual(["screenshot/image-fresh.png"]);
        expect(document.removedImages).toMatchObject([{ path: "screenshot/image-old.png", checked: true }]);

        const canvas = parseCanvasFile(document.canvasAfter!);
        expect(canvas.markdownSha).toBe(await gitBlobSha(encode(document.textAfter!)));
        expect(canvas.imageLinks).toEqual({ fresh: "../screenshot/image-fresh.png" });

        const result = await commitDocuments(repo.client, repository, "main", plan.documents, new Set(["screenshot/image-old.png"]), {
            headline: "Update guide",
            body: "",
        });
        expect(result.committed).toEqual(["docs/guide.md"]);
        expect(repo.commits[0].additions.map((file) => file.path).sort()).toEqual([
            "docs/guide.md", "meldrift/canvases/docs/guide.md.json", "screenshot/image-fresh.png",
        ]);
        expect(repo.commits[0].deletions).toEqual(["screenshot/image-old.png"]);

        const reopened = await openChange(repo.client, "docs/guide.md");
        expect(reopened.snapshot!.memos.map((memo) => [memo.x, memo.y])).toEqual(memos.map((memo) => [memo.x, memo.y]));
        expect(reopened.snapshot!.images[0].data).toEqual(pixel);
    });

    it("다른 문서가 쓰는 이미지는 삭제 후보에서 빠진다", async () => {
        const repo = fakeRepository({
            "docs/guide.md": encode(guide),
            "docs/other.md": encode("See ![shared](../screenshot/image-old.png)\n"),
            "screenshot/image-old.png": pixel,
        });
        const change = await openChange(repo.client, "docs/guide.md");
        const edited = { ...change, snapshot: { ...change.snapshot!, images: [] } };
        const tree = await loadRepositoryTree(repo.client, repository, "main");
        const plan = await prepareCommit(repo.client, repository, tree, [edited]);
        expect(plan.documents[0].removedImages).toEqual([]);
    });

    it("이름 바꾸기와 삭제를 additions와 deletions로 바꾼다", async () => {
        const repo = fakeRepository({
            "docs/guide.md": encode(guide),
            "docs/old.md": encode("# Old\n"),
            "screenshot/image-old.png": pixel,
        });
        const guideChange = await openChange(repo.client, "docs/guide.md");
        const oldChange = await openChange(repo.client, "docs/old.md");
        const renamed = { ...guideChange, path: "docs/setup.md" };
        const deleted = { ...oldChange, deleted: true, snapshot: null };

        const tree = await loadRepositoryTree(repo.client, repository, "main");
        const plan = await prepareCommit(repo.client, repository, tree, [renamed, deleted]);
        const setup = plan.documents.find((document) => document.path === "docs/setup.md")!;
        expect(setup.kind).toBe("R");
        expect(setup.textAfter).toBe(guide);
        expect(setup.removedImages).toEqual([]);

        await commitDocuments(repo.client, repository, "main", plan.documents, new Set(), { headline: "Move", body: "" });
        expect([...repo.files.keys()].sort()).toEqual([
            "docs/setup.md", "meldrift/canvases/docs/setup.md.json", "screenshot/image-old.png",
        ]);
    });

    it("head가 움직여도 다른 파일만 바뀌었으면 커밋하고, 같은 파일이 바뀌었으면 그 문서만 뺀다", async () => {
        const repo = fakeRepository({ "a.md": encode("# A\n"), "b.md": encode("# B\n") });
        const a = await openChange(repo.client, "a.md");
        const b = await openChange(repo.client, "b.md");
        const edit = (change: GithubMarkdownChange) => ({
            ...change,
            snapshot: { ...change.snapshot!, memos: change.snapshot!.memos.map((memo) => ({ ...memo, content: `${memo.content}<p>more</p>` })) },
        });
        const tree = await loadRepositoryTree(repo.client, repository, "main");
        const plan = await prepareCommit(repo.client, repository, tree, [edit(a), edit(b)]);

        repo.push("b.md", "# B changed elsewhere\n");
        repo.push("c.md", "# C\n");
        repo.failStale(1);
        const result = await commitDocuments(repo.client, repository, "main", plan.documents, new Set(), { headline: "Edit", body: "" });
        expect(result.committed).toEqual(["a.md"]);
        expect(result.conflicts).toEqual([{ path: "b.md", reason: "The Markdown file changed on GitHub." }]);
        expect(new TextDecoder().decode(repo.files.get("a.md"))).toBe("# A\n\nmore\n");
    });

    it("이미 지워진 이미지는 삭제 목록에서 뺀다", async () => {
        const repo = fakeRepository({ "docs/guide.md": encode(guide), "screenshot/image-old.png": pixel });
        const change = await openChange(repo.client, "docs/guide.md");
        const tree = await loadRepositoryTree(repo.client, repository, "main");
        const plan = await prepareCommit(repo.client, repository, tree, [{ ...change, deleted: true, snapshot: null }]);
        expect(plan.documents[0].removedImages.map((image) => image.path)).toEqual(["screenshot/image-old.png"]);

        repo.files.delete("screenshot/image-old.png");
        await commitDocuments(repo.client, repository, "main", plan.documents, new Set(["screenshot/image-old.png"]), {
            headline: "Delete",
            body: "",
        });
        expect(repo.commits[0].deletions).toEqual(["docs/guide.md"]);
    });
});

async function openCodeChange(client: GithubClient, path: string): Promise<GithubCodeChange> {
    const tree = await loadRepositoryTree(client, repository, "main");
    const opened = await openGithubCode(client, repository, tree, path);
    return { kind: "code", path, origin: opened.origin, deleted: false, text: opened.text, updatedAt: 0 };
}

describe("GitHub 코드 파일 커밋", () => {
    it("고친 코드 파일은 원문만 커밋하고 배치 파일은 만들지 않는다", async () => {
        const repo = fakeRepository({ "src/a.ts": encode("export const a = 1;\n"), "src/b.ts": encode("export const b = 2;\n") });
        const a = await openCodeChange(repo.client, "src/a.ts");
        const b = await openCodeChange(repo.client, "src/b.ts");
        const tree = await loadRepositoryTree(repo.client, repository, "main");
        const plan = await prepareCommit(repo.client, repository, tree, [{ ...a, text: "export const a = 10;\n" }, b]);

        expect(plan.documents).toHaveLength(1);
        expect(plan.documents[0]).toMatchObject({
            path: "src/a.ts",
            kind: "M",
            textBefore: "export const a = 1;\n",
            textAfter: "export const a = 10;\n",
            textChanged: true,
            canvasAfter: null,
            canvasChanged: false,
            blocked: null,
        });

        await commitDocuments(repo.client, repository, "main", plan.documents, new Set(), { headline: "Edit a", body: "" });
        expect(repo.commits[0].additions.map((file) => file.path)).toEqual(["src/a.ts"]);
        expect(repo.commits[0].deletions).toEqual([]);
        expect(new TextDecoder().decode(repo.files.get("src/a.ts"))).toBe("export const a = 10;\n");
    });

    it("이름 바꾸기와 삭제를 바꾸고, 원격에서 바뀐 코드 파일은 빼고 커밋한다", async () => {
        const repo = fakeRepository({
            "src/old.py": encode("def old():\n    pass\n"),
            "src/gone.py": encode("x = 1\n"),
            "src/edit.py": encode("y = 1\n"),
        });
        const renamed = { ...await openCodeChange(repo.client, "src/old.py"), path: "src/new.py" };
        const deleted = { ...await openCodeChange(repo.client, "src/gone.py"), deleted: true, text: null };
        const edited = { ...await openCodeChange(repo.client, "src/edit.py"), text: "y = 2\n" };
        const tree = await loadRepositoryTree(repo.client, repository, "main");
        const plan = await prepareCommit(repo.client, repository, tree, [renamed, deleted, edited]);
        expect(plan.documents.map((document) => [document.path, document.kind])).toEqual([
            ["src/edit.py", "M"], ["src/gone.py", "D"], ["src/new.py", "R"],
        ]);

        repo.push("src/edit.py", "y = 3\n");
        const result = await commitDocuments(repo.client, repository, "main", plan.documents, new Set(), { headline: "Move", body: "" });
        expect(result.conflicts).toEqual([{ path: "src/edit.py", reason: "The file changed on GitHub." }]);
        expect([...repo.files.keys()].sort()).toEqual(["src/edit.py", "src/new.py"]);
    });
});

describe("GitHub에 올린 파일 커밋", () => {
    it("올린 md는 고치지 않으면 원문 그대로 커밋하고, 저장소 이미지는 다시 올리지 않는다", async () => {
        const repo = fakeRepository({ "screenshot/image-old.png": pixel });
        const tree = await loadRepositoryTree(repo.client, repository, "main");
        const markdown = "# Plan\n\n* first\n* second\n\n![old shot](../screenshot/image-old.png)\n";
        const change = await uploadedMarkdownChange(repo.client, repository, tree, "docs/plan.md", markdown);
        expect(change.snapshot!.images).toHaveLength(1);

        const plan = await prepareCommit(repo.client, repository, tree, [change]);
        expect(plan.documents[0]).toMatchObject({ path: "docs/plan.md", kind: "A", textAfter: markdown, addedImages: [], blocked: null });

        await commitDocuments(repo.client, repository, "main", plan.documents, new Set(), { headline: "Add plan", body: "" });
        expect([...repo.files.keys()].sort()).toEqual([
            "docs/plan.md", "meldrift/canvases/docs/plan.md.json", "screenshot/image-old.png",
        ]);
        expect(new TextDecoder().decode(repo.files.get("docs/plan.md"))).toBe(markdown);
        expect(parseCanvasFile(new TextDecoder().decode(repo.files.get("meldrift/canvases/docs/plan.md.json"))).imageLinks)
            .toEqual(Object.fromEntries([[change.snapshot!.images[0].assetId, "../screenshot/image-old.png"]]));
    });

    it("올린 이미지는 원본 바이트를 그대로 더하고, 같은 이름이 생겼거나 LFS 저장소면 커밋하지 않는다", async () => {
        const image: GithubImageChange = {
            kind: "image", path: "assets/logo.png", origin: null, deleted: false, data: pixel, mimeType: "image/png", updatedAt: 0,
        };
        const repo = fakeRepository({ "README.md": encode("# Readme\n") });
        const tree = await loadRepositoryTree(repo.client, repository, "main");
        const plan = await prepareCommit(repo.client, repository, tree, [image]);
        expect(plan.documents[0]).toMatchObject({
            path: "assets/logo.png",
            kind: "A",
            textAfter: null,
            canvasAfter: null,
            image: { mimeType: "image/png", data: pixel },
            addedImages: [],
            blocked: null,
        });

        await commitDocuments(repo.client, repository, "main", plan.documents, new Set(), { headline: "Add logo", body: "" });
        expect(repo.commits[0].additions.map((file) => file.path)).toEqual(["assets/logo.png"]);
        expect(repo.commits[0].deletions).toEqual([]);
        expect(repo.files.get("assets/logo.png")).toEqual(pixel);

        const taken = fakeRepository({});
        const takenPlan = await prepareCommit(taken.client, repository, await loadRepositoryTree(taken.client, repository, "main"), [image]);
        taken.push("assets/logo.png", "other");
        const result = await commitDocuments(taken.client, repository, "main", takenPlan.documents, new Set(), { headline: "Add", body: "" });
        expect(result.conflicts).toEqual([{ path: "assets/logo.png", reason: "A file with this name was added on GitHub." }]);

        const lfs = fakeRepository({ ".gitattributes": encode("*.png filter=lfs diff=lfs merge=lfs -text\n") });
        const lfsPlan = await prepareCommit(lfs.client, repository, await loadRepositoryTree(lfs.client, repository, "main"), [image]);
        expect(lfsPlan.documents[0].blocked).toContain("Git LFS");
    });
});
