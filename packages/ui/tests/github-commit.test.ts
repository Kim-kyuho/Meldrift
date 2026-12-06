import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { parseCanvasFile } from "@meldrift/board-data/board-canvas-json";
import {
    gitBlobSha, GithubCommitError, type GithubClient, type GithubCommitInput, type GithubRepository, type GithubTreeEntry,
} from "../src/features/github/github-api";
import type { GithubChange } from "../src/features/github/github-changes";
import { commitDocuments, prepareCommit } from "../src/features/github/github-commit";
import { loadRepositoryTree, openGithubDocument } from "../src/features/github/github-project";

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

async function openChange(client: GithubClient, path: string): Promise<GithubChange> {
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
        expect(document).toMatchObject({ path: "docs/guide.md", kind: "M", markdownChanged: true, canvasChanged: true, blocked: null });
        expect(document.markdownAfter).toBe(guide.replace("- npm i", "- npm install").replace(/\n!\[old shot\][^\n]*\n/, ""));
        expect(document.addedImages.map((image) => image.path)).toEqual(["screenshot/image-fresh.png"]);
        expect(document.removedImages).toMatchObject([{ path: "screenshot/image-old.png", checked: true }]);

        const canvas = parseCanvasFile(document.canvasAfter!);
        expect(canvas.markdownSha).toBe(await gitBlobSha(encode(document.markdownAfter!)));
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
        expect(setup.markdownAfter).toBe(guide);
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
        const edit = (change: GithubChange) => ({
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
