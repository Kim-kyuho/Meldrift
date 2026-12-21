import { describe, expect, it } from "vitest";
import { gitBlobSha } from "../src/features/github/github-api";
import { changeKind, type GithubMarkdownChange, type GithubOrigin } from "../src/features/github/github-changes";
import { diffLines } from "../src/features/github/github-diff";
import {
    canvasPathFor, imageMimeTypeFor, isInternalPath, relativeLink, resolveLink, screenshotPathFor, withImageExtension,
} from "../src/features/github/github-paths";
import { newFilePath, renamedMarkdownPath, uploadPath } from "../src/features/github/github-project";

const origin = (path: string) => ({ path } as GithubOrigin);
const change = (path: string, values: Partial<GithubMarkdownChange> = {}): GithubMarkdownChange => ({
    path,
    origin: origin(path),
    deleted: false,
    snapshot: null,
    incompleteImport: false,
    updatedAt: 0,
    ...values,
});

describe("GitHub 경로", () => {
    it("md 위치에서 본 상대 링크를 만들고 다시 저장소 경로로 푼다", () => {
        expect(relativeLink("docs/guide/a.md", "screenshot/image-1.png")).toBe("../../screenshot/image-1.png");
        expect(relativeLink("a.md", "screenshot/image-1.png")).toBe("screenshot/image-1.png");
        expect(relativeLink("docs/a.md", "docs/img/my shot.png")).toBe("img/my%20shot.png");
        expect(resolveLink("docs/guide/a.md", "../../screenshot/image-1.png")).toBe("screenshot/image-1.png");
        expect(resolveLink("docs/a.md", "./img/my%20shot.png?raw=1")).toBe("docs/img/my shot.png");
        expect(resolveLink("docs/a.md", "/screenshot/x.png")).toBe("screenshot/x.png");
        expect(resolveLink("a.md", "../outside.png")).toBeNull();
        expect(resolveLink("a.md", "https://example.com/x.png")).toBeNull();
        expect(resolveLink("a.md", "//cdn.example.com/x.png")).toBeNull();
    });

    it("배치 파일과 이미지 경로를 정한다", () => {
        expect(canvasPathFor("docs/guide.md")).toBe("meldrift/canvases/docs/guide.md.json");
        expect(screenshotPathFor("3f2a", "image/jpeg")).toBe("screenshot/image-3f2a.jpg");
        expect(() => screenshotPathFor("../x", "image/png")).toThrow();
        expect(isInternalPath("meldrift/canvases/a.md.json")).toBe(true);
        expect(isInternalPath("meldrift-notes.md")).toBe(false);
    });

    it("이미지 형식은 확장자로 알고, 줄이며 형식이 바뀌면 확장자를 맞춘다", () => {
        expect(imageMimeTypeFor("screenshot/Shot.JPG")).toBe("image/jpeg");
        expect(imageMimeTypeFor("docs/png")).toBeNull();
        expect(imageMimeTypeFor("docs/anim.gif")).toBeNull();
        expect(withImageExtension("docs/photo.png", "image/webp")).toBe("docs/photo.webp");
        expect(withImageExtension("docs/photo.jpeg", "image/jpeg")).toBe("docs/photo.jpeg");
    });

    it("git과 같은 blob sha를 계산한다", async () => {
        expect(await gitBlobSha(new TextEncoder().encode("hello\n"))).toBe("ce013625030ba8dba906f756967f9e9ca394464a");
        expect(await gitBlobSha(new Uint8Array())).toBe("e69de29bb2d1d6434b8b29ae775ad8c2e48c5391");
    });
});

describe("로컬 변경 기록", () => {
    it("종류를 계산한다", () => {
        expect(changeKind(change("a.md", { origin: null }))).toBe("A");
        expect(changeKind(change("a.md"))).toBe("M");
        expect(changeKind(change("b.md", { origin: origin("a.md") }))).toBe("R");
        expect(changeKind(change("a.md", { deleted: true }))).toBe("D");
    });

    it("새 파일은 이름 그대로 만들고, 겹치는 이름은 거부하고 삭제한 경로는 다시 만들 수 있다", () => {
        const changes = [change("docs/old.md", { deleted: true }), change("docs/new.md", { origin: origin("docs/moved.md") })];
        const remote = ["docs/old.md", "docs/moved.md", "docs/keep.md"];
        expect(newFilePath("docs", "notes.md", remote, changes)).toBe("docs/notes.md");
        expect(newFilePath("docs", "notes", remote, changes)).toBe("docs/notes");
        expect(newFilePath("docs", "app.ts", remote, changes)).toBe("docs/app.ts");
        expect(newFilePath("docs", "old.md", remote, changes)).toBe("docs/old.md");
        expect(() => newFilePath("docs", "keep.md", remote, changes)).toThrow("already exists");
        expect(() => newFilePath("docs", "moved.md", remote, changes)).toThrow("already exists");
        expect(() => newFilePath("docs", "logo.png", remote, changes)).toThrow("Upload it instead");
        expect(() => newFilePath("meldrift", "x.md", remote, changes)).toThrow("meldrift folder");
        expect(() => newFilePath("docs", "a/b", remote, changes)).toThrow("valid");
    });

    it("올릴 파일은 삭제 표시한 경로라도 덮지 않는다", () => {
        const changes = [change("docs/old.md", { deleted: true })];
        const remote = ["docs/old.md", "docs/keep.md"];
        expect(uploadPath("docs", "notes.txt", remote, changes)).toBe("docs/notes.txt");
        expect(() => uploadPath("docs", "old.md", remote, changes)).toThrow("already exists");
        expect(() => uploadPath("docs", "keep.md", remote, changes)).toThrow("already exists");
        expect(() => uploadPath("meldrift", "x.png", remote, changes)).toThrow("meldrift folder");
        expect(() => uploadPath("docs", "..", remote, changes)).toThrow("valid");
    });

    it("이름 바꾸기는 같은 폴더에서만 하고 원래 이름으로 되돌릴 수 있다", () => {
        const renamed = change("docs/new.md", { origin: origin("docs/moved.md") });
        const remote = ["docs/moved.md", "docs/keep.md"];
        expect(renamedMarkdownPath(renamed, "moved", remote, [renamed])).toBe("docs/moved.md");
        expect(renamedMarkdownPath(renamed, "third", remote, [renamed])).toBe("docs/third.md");
        expect(() => renamedMarkdownPath(renamed, "keep", remote, [renamed])).toThrow("already exists");
    });
});

describe("줄 diff", () => {
    it("바뀐 줄 주변만 hunk로 묶는다", () => {
        const before = Array.from({ length: 20 }, (_, index) => `line ${index + 1}`).join("\n");
        const after = before.replace("line 10", "line ten").replace("line 20", "line 20\nline 21");
        const diff = diffLines(`${before}\n`, `${after}\n`);
        expect(diff.added).toBe(2);
        expect(diff.removed).toBe(1);
        expect(diff.hunks).toHaveLength(2);
        expect(diff.hunks[0]).toMatchObject({ oldStart: 7, oldLines: 7, newStart: 7, newLines: 7 });
        expect(diff.hunks[0].lines.filter((line) => line.type !== "context").map((line) => `${line.type}:${line.text}`))
            .toEqual(["remove:line 10", "add:line ten"]);
        expect(diff.hunks[1].lines.at(-1)).toMatchObject({ type: "add", text: "line 21", newNumber: 21 });
    });

    it("새 파일은 전부 더한 줄이고 같은 내용은 hunk가 없다", () => {
        expect(diffLines("", "a\nb\n").hunks[0]).toMatchObject({ oldStart: 0, oldLines: 0, newStart: 1, newLines: 2 });
        expect(diffLines("a\n", "a\n").hunks).toEqual([]);
    });

    it("중간이 많이 바뀌어도 최소 편집을 찾는다", () => {
        const diff = diffLines("a\nb\nc\nd\ne\n", "a\nx\nc\ny\ne\n");
        expect(diff.hunks[0].lines.map((line) => line.type)).toEqual([
            "context", "remove", "add", "context", "remove", "add", "context",
        ]);
    });
});
