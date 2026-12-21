import { describe, expect, it, vi } from "vitest";
import { maxMarkdownImportBytes } from "@meldrift/board-data/board-markdown-import";
import { maxStoredImageBytes, prepareImageFile } from "@meldrift/board-data/image-file";
import type { GithubClient, GithubRepository } from "../src/features/github/github-api";
import type { GithubChange } from "../src/features/github/github-changes";
import { maxCodeFileBytes } from "../src/features/github/github-code";
import type { GithubRepositoryTree } from "../src/features/github/github-project";
import { imageMimeTypeOf, prepareGithubUpload, uploadedChanges } from "../src/features/github/github-upload";

vi.mock("@meldrift/board-data/image-file", async (importOriginal) => ({
    ...await importOriginal<typeof import("@meldrift/board-data/image-file")>(),
    prepareImageFile: vi.fn(async () => ({ data: new Uint8Array([1, 2]), mimeType: "image/webp", label: "", width: 1, height: 1 })),
}));

const pngHeader = [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a];
const png = new Uint8Array([...pngHeader, 0, 0, 0, 0]);

describe("GitHub에 올릴 파일", () => {
    it("md와 텍스트 파일은 UTF-8 원문 그대로 읽는다", async () => {
        expect(await prepareGithubUpload(new File(["# Plan\r\n"], "plan.md"))).toEqual({ kind: "markdown", name: "plan.md", text: "# Plan\r\n" });
        expect(await prepareGithubUpload(new File(["a: 1\n"], "config.yml"))).toEqual({ kind: "code", name: "config.yml", text: "a: 1\n" });
        expect(await prepareGithubUpload(new File([""], "Dockerfile"))).toEqual({ kind: "code", name: "Dockerfile", text: "" });
    });

    it("크기 상한을 넘거나 UTF-8이 아니거나 받지 않는 형식이면 거부한다", async () => {
        await expect(prepareGithubUpload(new File([new Uint8Array(maxCodeFileBytes + 1)], "big.txt"))).rejects.toThrow("1 MiB");
        await expect(prepareGithubUpload(new File([new Uint8Array(maxMarkdownImportBytes + 1)], "big.md"))).rejects.toThrow("2 MiB");
        await expect(prepareGithubUpload(new File([new Uint8Array([0xff, 0xfe, 0xfd])], "latin1.txt"))).rejects.toThrow("UTF-8");
        await expect(prepareGithubUpload(new File(["%PDF-1.7"], "report.pdf"))).rejects.toThrow("Only text files");
        await expect(prepareGithubUpload(new File(["GIF89a"], "anim.gif"))).rejects.toThrow("Only text files");
    });

    it("이미지는 내용이 확장자와 맞을 때만 받고, 상한 안이면 원본 그대로 둔다", async () => {
        expect(await prepareGithubUpload(new File([png], "logo.png"))).toEqual({ kind: "image", name: "logo.png", data: png, mimeType: "image/png" });
        await expect(prepareGithubUpload(new File([png], "logo.jpg"))).rejects.toThrow("does not match");
        await expect(prepareGithubUpload(new File(["<svg></svg>"], "logo.png"))).rejects.toThrow("does not match");
        expect(prepareImageFile).not.toHaveBeenCalled();
    });

    it("상한을 넘는 이미지는 보드처럼 줄이고, 형식이 바뀌면 확장자도 바꾼다", async () => {
        const large = new Uint8Array(maxStoredImageBytes + 1);
        large.set(pngHeader);
        const uploaded = await prepareGithubUpload(new File([large], "photo.png", { type: "" }));
        expect(uploaded).toEqual({ kind: "image", name: "photo.webp", data: new Uint8Array([1, 2]), mimeType: "image/webp" });
        expect(vi.mocked(prepareImageFile).mock.calls[0][0].type).toBe("image/png");
    });

    it("앞부분 바이트로 JPEG·PNG·WebP를 알아낸다", () => {
        const webp = new Uint8Array([0x52, 0x49, 0x46, 0x46, 0, 0, 0, 0, 0x57, 0x45, 0x42, 0x50]);
        expect(imageMimeTypeOf(png)).toBe("image/png");
        expect(imageMimeTypeOf(new Uint8Array([0xff, 0xd8, 0xff, 0xe0]))).toBe("image/jpeg");
        expect(imageMimeTypeOf(webp)).toBe("image/webp");
        expect(imageMimeTypeOf(new Uint8Array([0x52, 0x49, 0x46, 0x46, 0, 0, 0, 0, 0x57, 0x41, 0x56, 0x45]))).toBeNull();
        expect(imageMimeTypeOf(new Uint8Array())).toBeNull();
    });
});

describe("GitHub에 올릴 파일 기록", () => {
    const client = {} as GithubClient;
    const repository: GithubRepository = { id: 1, owner: "octo", name: "notes", fullName: "octo/notes", defaultBranch: "main" };
    const tree: GithubRepositoryTree = {
        head: { commitSha: "commit-1", treeSha: "tree-1" },
        entries: new Map([["docs/keep.md", { path: "docs/keep.md", type: "blob", mode: "100644", sha: "keep" }]]),
        loadedDirectories: new Set([""]),
        complete: true,
    };

    it("고른 폴더에 둘 새 기록을 만든다", async () => {
        const changes = await uploadedChanges(client, repository, tree, "docs", [
            new File(["# Plan\n"], "plan.md"),
            new File(["a: 1\n"], "config.yml"),
            new File([png], "logo.png"),
        ], []);
        expect(changes.map((change) => [change.kind ?? "markdown", change.path, change.origin, change.deleted])).toEqual([
            ["markdown", "docs/plan.md", null, false],
            ["code", "docs/config.yml", null, false],
            ["image", "docs/logo.png", null, false],
        ]);
        expect(changes[0]).toMatchObject({ uploaded: { imageLinks: {} }, incompleteImport: false });
    });

    it("이미 있는 이름이나 같이 올리는 파일끼리 겹치는 이름은 파일 이름을 붙여 거부한다", async () => {
        const deleted: GithubChange = { kind: "code", path: "docs/old.ts", origin: null, deleted: true, text: null, updatedAt: 0 };
        await expect(uploadedChanges(client, repository, tree, "docs", [new File(["x"], "keep.md")], []))
            .rejects.toThrow("keep.md: A file with this name already exists.");
        await expect(uploadedChanges(client, repository, tree, "docs", [new File(["x"], "old.ts")], [deleted]))
            .rejects.toThrow("old.ts: A file with this name already exists.");
        await expect(uploadedChanges(client, repository, tree, "docs", [new File(["a"], "a.txt"), new File(["b"], "a.txt")], []))
            .rejects.toThrow("a.txt: A file with this name already exists.");
        await expect(uploadedChanges(client, repository, tree, "docs", [new File(["a"], "a.txt"), new File(["%PDF"], "b.pdf")], []))
            .rejects.toThrow("b.pdf: Only text files");
    });
});
