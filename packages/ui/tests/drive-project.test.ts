import { createHash } from "node:crypto";
import { describe, expect, it, vi } from "vitest";
import { createEmptyBoardSnapshot, parseBoardSnapshot, type BoardSnapshot } from "@meldrift/board-data/board-state";
import { driveFolderMimeType, type DriveClient, type DriveFile } from "../src/features/google-drive/drive-api";
import type { DriveDraft } from "../src/features/google-drive/drive-drafts";
import {
    moveDriveEntry, openDriveDocument, openDriveWorkspace, PendingDriveCanvasError, saveDriveDocument, sortDriveFiles,
    uploadDriveMarkdown,
} from "../src/features/google-drive/drive-project";

const checksum = (bytes: Uint8Array) => createHash("sha256").update(bytes).digest("hex");
const folder = (id: string): DriveFile => ({ id, name: id, mimeType: driveFolderMimeType });

function fixture() {
    let nextId = 0;
    const workspace = { root: folder("root"), canvases: folder("canvases") };
    const original = new TextEncoder().encode("# Original\n");
    const document: DriveFile = {
        id: "notes", name: "notes.md", mimeType: "text/markdown", parents: ["project"], headRevisionId: "1",
        capabilities: { canModifyContent: true, canMoveItemWithinDrive: true }, sha256Checksum: checksum(original),
    };
    const files = new Map([
        ["notes", document],
        ["project", { ...folder("project"), parents: ["root"], capabilities: { canMoveItemWithinDrive: true, canAddChildren: true } }],
        ["root", { ...workspace.root, capabilities: { canAddChildren: true } }],
        ["destination", { ...folder("destination"), parents: ["project"], capabilities: { canAddChildren: true } }],
    ]);
    const contents = new Map<string, Uint8Array>([["notes", original]]);
    const list: DriveClient["list"] = async (query) => [...files.values()].filter((file) => {
        if (file.trashed) {
            return false;
        }
        const parent = query.match(/'([^']+)' in parents/)?.[1];
        const property = query.match(/key='([^']+)' and value='([^']+)'/);
        return (!parent || file.parents?.includes(parent)) && (!property || file.appProperties?.[property[1]] === property[2]);
    });
    const get: DriveClient["get"] = async (id) => {
        const file = files.get(id);
        if (!file) {
            throw new Error("Missing file");
        }
        return file;
    };
    const metadata = vi.fn<DriveClient["metadata"]>(async (id, details) => {
        const file = id ? { ...files.get(id)!, ...details } : (details as DriveFile);
        files.set(file.id, file);
        return file;
    });
    const upload = vi.fn<DriveClient["upload"]>(async (id, data, details) => {
        const bytes = new Uint8Array(await data.arrayBuffer());
        const existing = id ? files.get(id) : undefined;
        const file = {
            ...existing,
            ...details,
            capabilities: { canTrash: true, ...existing?.capabilities },
            mimeType: data.type,
            headRevisionId: String(++nextId),
            sha256Checksum: checksum(bytes),
        } as DriveFile;
        files.set(file.id, file);
        contents.set(file.id, bytes);
        return file;
    });
    const client = {
        list, get, metadata, upload,
        move: vi.fn<DriveClient["move"]>(async (file, parentId) => {
            const moved = { ...file, parents: [parentId] };
            files.set(file.id, moved);
            return moved;
        }),
        copy: vi.fn<DriveClient["copy"]>(async (id, details) => {
            const copy = { ...await get(id), ...details, id: `file-${++nextId}` };
            files.set(copy.id, copy);
            contents.set(copy.id, contents.get(id)!);
            return copy;
        }),
        newId: async () => `file-${++nextId}`,
        account: async () => ({ permissionId: "account" }),
        download: async (file: DriveFile) => new Uint8Array(contents.get(file.id)!).buffer,
    } satisfies DriveClient;
    const snapshot = createEmptyBoardSnapshot();
    snapshot.memos = [{
        id: 1, syncId: "memo", boardId: snapshot.board.boardId, content: "<h1>Updated</h1>",
        sortOrder: 1, color: "#ffffff", x: 0, y: 0, z: 1, width: 300, height: 200,
    }];
    const data = Uint8Array.of(12, 34, 56);
    snapshot.images = [{
        imageId: 2, syncId: "image", assetId: "asset-2", boardId: snapshot.board.boardId,
        data, mimeType: "image/webp", url: "", label: "Diagram", x: 300, y: 0, z: 2, width: 200, height: 120,
    }];
    const codec = {
        encode: async (value: BoardSnapshot) => new TextEncoder().encode(JSON.stringify(value)).buffer,
        decode: async (bytes: ArrayBuffer) => JSON.parse(new TextDecoder().decode(bytes)) as BoardSnapshot,
    };
    let latestDraft: DriveDraft = { snapshot, markdownRevision: "1", canvasRevision: null };
    const checkpoint = async (draft: DriveDraft) => {
        latestDraft = draft;
    };
    return {
        client, workspace, document, files, contents, codec,
        save: (draft: DriveDraft = latestDraft, canvasOnly = false) =>
            saveDriveDocument(client, workspace, codec, document, draft, checkpoint, canvasOnly),
        draft: () => latestDraft,
    };
}

describe("Google Drive 문서 저장", () => {
    it("문서 기준 image 폴더에 먼저 업로드하고 재저장 시 이미지 바이너리를 보내지 않는다", async () => {
        const f = fixture();
        const saved = await f.save();
        expect(f.client.upload.mock.calls.map(([, data]) => data.type)).toEqual([
            "image/webp", "text/markdown", "application/vnd.sqlite3",
        ]);
        expect(new TextDecoder().decode(f.contents.get("notes"))).toContain("![Diagram](./screenshot/image-asset-2.webp)");
        const folder = [...f.files.values()].find((file) => file.name === "screenshot");
        expect(folder?.parents).toEqual(["project"]);
        expect(f.client.upload.mock.calls[0][2]?.parents).toEqual([folder?.id]);
        const reopened = await openDriveDocument(f.client, f.workspace, f.codec, f.document);
        expect(reopened.draft.snapshot.images[0].data).toEqual(Uint8Array.of(12, 34, 56));
        const moved = { ...saved.snapshot, images: saved.snapshot.images.map((image) => ({ ...image, x: image.x + 10 })) };
        await f.save({ ...saved, snapshot: moved });
        expect(f.client.upload.mock.calls.slice(3).map(([, data]) => data.type)).toEqual(["application/vnd.sqlite3"]);
        const canvas = [...f.files.values()].find((file) => file.name === "notes.sqlite")!;
        const stored = await f.codec.decode(await f.client.download(canvas));
        expect(stored.images[0].data).toBeNull();
        expect(() => parseBoardSnapshot(stored)).toThrow("invalid Meldrift");
        expect(parseBoardSnapshot(stored, "references").images[0].assetId).toBe("asset-2");
    });

    it("이미지 전송이 실패하면 원본 Markdown을 수정하지 않는다", async () => {
        const f = fixture();
        f.client.upload.mockRejectedValueOnce(new Error("Network failure"));
        await expect(f.save()).rejects.toThrow("Network failure");
        expect(f.client.upload).toHaveBeenCalledTimes(1);
        expect(new TextDecoder().decode(f.contents.get("notes"))).toBe("# Original\n");
    });

    it("Markdown 성공 후 캔버스만 실패하면 나머지 저장을 재시도한다", async () => {
        const f = fixture();
        const upload = f.client.upload.getMockImplementation()!;
        f.client.upload.mockImplementationOnce(upload).mockImplementationOnce(upload).mockRejectedValueOnce(new Error("Offline"));
        await expect(f.save()).rejects.toBeInstanceOf(PendingDriveCanvasError);
        expect(f.draft().markdownRevision).not.toBe("1");
        await f.save();
        expect(f.client.upload.mock.calls.slice(3).map(([, data]) => data.type)).toEqual(["application/vnd.sqlite3"]);
    });

    it("열어 둔 뒤 Drive 원본이 바뀌었으면 업로드하지 않는다", async () => {
        const f = fixture();
        f.files.set("notes", { ...f.document, headRevisionId: "external" });
        await expect(f.save()).rejects.toThrow("The Drive file changed");
        expect(f.client.upload).not.toHaveBeenCalled();
    });
});

describe("Google Drive 항목 이동", () => {
    it("문서와 저장한 이미지의 상대 경로를 유지하고 원래 이미지도 남긴다", async () => {
        const f = fixture();
        await f.save();
        const original = [...f.files.values()].find((file) => file.appProperties?.assetId === "asset-2")!;
        const moved = await moveDriveEntry(f.client, f.workspace, f.codec, f.document.id, "destination");
        expect(moved.parents).toEqual(["destination"]);
        expect(f.client.copy).toHaveBeenCalledTimes(1);
        expect(f.files.get(original.id)).toEqual(original);
        const reopened = await openDriveDocument(f.client, f.workspace, f.codec, moved);
        expect(reopened.draft.snapshot.images[0].data).toEqual(Uint8Array.of(12, 34, 56));
    });

    it("이미지 복사 실패나 자기 하위 폴더를 대상으로 한 이동은 원래 위치를 유지한다", async () => {
        const f = fixture();
        await f.save();
        f.client.copy.mockRejectedValueOnce(new Error("Copy failed"));
        await expect(moveDriveEntry(f.client, f.workspace, f.codec, f.document.id, "destination")).rejects.toThrow("Copy failed");
        await expect(moveDriveEntry(f.client, f.workspace, f.codec, "project", "destination")).rejects.toThrow("Choose another folder");
        expect(f.client.move).not.toHaveBeenCalled();
    });
});

describe("Google Drive 삭제된 이미지 휴지통 이동", () => {
    it("사진을 지우고 저장하면 Drive 이미지도 휴지통으로 이동하고, Undo 후 재저장하면 다시 업로드한다", async () => {
        const f = fixture();
        const saved = await f.save();
        const uploadedImage = [...f.files.values()].find((file) => file.appProperties?.assetId === "asset-2")!;
        expect(uploadedImage.trashed).toBeUndefined();

        const withoutImage = await f.save({
            ...saved,
            snapshot: { ...saved.snapshot, images: [] },
        });
        expect(f.files.get(uploadedImage.id)?.trashed).toBe(true);
        expect(new TextDecoder().decode(f.contents.get("notes"))).not.toContain("image-asset-2.webp");

        // 같은 세션에서 Undo 후 다시 저장하면 휴지통 파일을 무시하고 새로 업로드한다.
        await f.save({
            ...withoutImage,
            snapshot: saved.snapshot,
        });
        const activeImages = [...f.files.values()].filter(
            (file) => file.appProperties?.assetId === "asset-2" && !file.trashed,
        );
        expect(activeImages).toHaveLength(1);
        expect(activeImages[0].id).not.toBe(uploadedImage.id);
    });

    it("같은 폴더의 다른 Markdown 문서가 참조 중인 이미지는 휴지통으로 보내지 않는다", async () => {
        const f = fixture();
        const saved = await f.save();
        const uploadedImage = [...f.files.values()].find((file) => file.appProperties?.assetId === "asset-2")!;

        const siblingBytes = new TextEncoder().encode("# Other\n\n![Shared](./screenshot/image-asset-2.webp)\n");
        f.files.set("other", {
            id: "other",
            name: "other.md",
            mimeType: "text/markdown",
            parents: ["project"],
            headRevisionId: "1",
            sha256Checksum: checksum(siblingBytes),
        });
        f.contents.set("other", siblingBytes);

        await f.save({ ...saved, snapshot: { ...saved.snapshot, images: [] } });
        expect(f.files.get(uploadedImage.id)?.trashed).toBeUndefined();
    });

    it("같은 폴더의 다른 문서 캔버스가 참조 중인 이미지는 휴지통으로 보내지 않는다", async () => {
        const f = fixture();
        const saved = await f.save();
        const uploadedImage = [...f.files.values()].find((file) => file.appProperties?.assetId === "asset-2")!;

        const siblingMd = new TextEncoder().encode("# Other\n");
        f.files.set("other", {
            id: "other",
            name: "other.md",
            mimeType: "text/markdown",
            parents: ["project"],
            headRevisionId: "1",
            sha256Checksum: checksum(siblingMd),
        });
        f.contents.set("other", siblingMd);

        const siblingSnapshot = createEmptyBoardSnapshot();
        siblingSnapshot.images = [{
            imageId: 9,
            syncId: "other-image",
            assetId: "asset-2",
            boardId: siblingSnapshot.board.boardId,
            data: null,
            mimeType: "image/webp",
            url: "",
            label: "Shared",
            x: 1000,
            y: 1000,
            z: 1,
            width: 200,
            height: 120,
        }];
        const siblingCanvasBytes = new Uint8Array(await f.codec.encode(siblingSnapshot));
        f.files.set("other-canvas", {
            id: "other-canvas",
            name: "other.sqlite",
            mimeType: "application/vnd.sqlite3",
            parents: [f.workspace.canvases.id],
            headRevisionId: "1",
            sha256Checksum: checksum(siblingCanvasBytes),
            appProperties: { documentId: "other", markdownRevision: "1" },
        });
        f.contents.set("other-canvas", siblingCanvasBytes);

        await f.save({ ...saved, snapshot: { ...saved.snapshot, images: [] } });
        expect(f.files.get(uploadedImage.id)?.trashed).toBeUndefined();
    });

    it("캔버스 저장이 실패하면 이미지를 지우지 않고, 재시도 성공 후 휴지통으로 보낸다", async () => {
        const f = fixture();
        const saved = await f.save();
        const uploadedImage = [...f.files.values()].find((file) => file.appProperties?.assetId === "asset-2")!;

        const upload = f.client.upload.getMockImplementation()!;
        f.client.upload
            .mockImplementationOnce(upload) // Markdown upload succeeds
            .mockRejectedValueOnce(new Error("Offline")); // Canvas upload fails

        await expect(f.save({
            ...saved,
            snapshot: { ...saved.snapshot, images: [] },
        })).rejects.toBeInstanceOf(PendingDriveCanvasError);
        expect(f.files.get(uploadedImage.id)?.trashed).toBeUndefined();

        await f.save();
        expect(f.files.get(uploadedImage.id)?.trashed).toBe(true);
    });

    it("canvasOnly 저장 시 원본 Markdown이 참조 중인 이미지는 유지하고 캔버스 전용 이미지만 정리한다", async () => {
        const f = fixture();
        const unlinkedData = Uint8Array.of(99, 88, 77);
        const initialDraft = f.draft();
        const withTwoImages: BoardSnapshot = {
            ...initialDraft.snapshot,
            images: [
                ...initialDraft.snapshot.images,
                {
                    imageId: 3,
                    syncId: "image-unlinked",
                    assetId: "asset-unlinked",
                    boardId: initialDraft.snapshot.board.boardId,
                    data: unlinkedData,
                    mimeType: "image/png",
                    url: "",
                    label: "Loose",
                    x: 2000,
                    y: 2000,
                    z: 3,
                    width: 200,
                    height: 120,
                },
            ],
        };
        const saved = await f.save({ ...initialDraft, snapshot: withTwoImages });
        const linkedFile = [...f.files.values()].find((file) => file.appProperties?.assetId === "asset-2")!;
        const unlinkedFile = [...f.files.values()].find((file) => file.appProperties?.assetId === "asset-unlinked")!;
        expect(new TextDecoder().decode(f.contents.get("notes"))).toContain("image-asset-2.webp");
        expect(new TextDecoder().decode(f.contents.get("notes"))).not.toContain("image-asset-unlinked.png");

        await f.save({ ...saved, snapshot: { ...saved.snapshot, images: [] } }, true);
        expect(f.files.get(linkedFile.id)?.trashed).toBeUndefined();
        expect(f.files.get(unlinkedFile.id)?.trashed).toBe(true);
    });

    it("이미지 휴지통 권한이 없거나 정리 요청이 실패해도 문서 저장은 완료된다", async () => {
        const f = fixture();
        const saved = await f.save();
        const uploadedImage = [...f.files.values()].find((file) => file.appProperties?.assetId === "asset-2")!;
        f.files.set(uploadedImage.id, { ...uploadedImage, capabilities: { canTrash: false } });

        const savedReadOnly = await f.save({ ...saved, snapshot: { ...saved.snapshot, images: [] } });
        expect(savedReadOnly.attempt).toBeUndefined();
        expect(f.files.get(uploadedImage.id)?.trashed).toBeUndefined();

        // 권한이 있는 이미지에 대해 metadata 호출이 실패해도 저장 결과는 반환한다.
        const f2 = fixture();
        const saved2 = await f2.save();
        const uploadedImage2 = [...f2.files.values()].find((file) => file.appProperties?.assetId === "asset-2")!;
        f2.client.metadata.mockRejectedValueOnce(new Error("Temporary error"));

        const savedAfterError = await f2.save({ ...saved2, snapshot: { ...saved2.snapshot, images: [] } });
        expect(savedAfterError.attempt).toBeUndefined();
        expect(f2.files.get(uploadedImage2.id)?.trashed).toBeUndefined();
    });
});

describe("Google Drive 목록 정렬", () => {
    const items: DriveFile[] = [
        { id: "f-b", name: "Beta", mimeType: driveFolderMimeType },
        { id: "d-10", name: "10-note.md", mimeType: "text/markdown" },
        { id: "d-2", name: "2-note.md", mimeType: "text/markdown" },
        { id: "f-a", name: "Alpha", mimeType: driveFolderMimeType },
        { id: "d-c", name: "charlie.md", mimeType: "text/markdown" },
    ];

    it("이름순 오름차순/내림차순으로 정렬하고 원본 배열을 변경하지 않는다", () => {
        const snapshot = [...items];
        expect(sortDriveFiles(items, { by: "name", order: "asc" }).map((item) => item.name)).toEqual([
            "2-note.md", "10-note.md", "Alpha", "Beta", "charlie.md",
        ]);
        expect(sortDriveFiles(items, { by: "name", order: "desc" }).map((item) => item.name)).toEqual([
            "charlie.md", "Beta", "Alpha", "10-note.md", "2-note.md",
        ]);
        expect(items).toEqual(snapshot);
    });

    it("종류순 오름차순/내림차순으로 폴더와 파일을 구분해 정렬한다", () => {
        expect(sortDriveFiles(items, { by: "kind", order: "asc" }).map((item) => item.name)).toEqual([
            "Alpha", "Beta", "2-note.md", "10-note.md", "charlie.md",
        ]);
        expect(sortDriveFiles(items, { by: "kind", order: "desc" }).map((item) => item.name)).toEqual([
            "charlie.md", "10-note.md", "2-note.md", "Beta", "Alpha",
        ]);
    });
});

describe("Google Drive 워크스페이스 메인 폴더", () => {
    it("이름이 변경된 메인 폴더도 meldriftRole 기준으로 다시 연다", async () => {
        const f = fixture();
        f.files.set("ws-root", {
            id: "ws-root",
            name: "My Notes",
            mimeType: driveFolderMimeType,
            parents: ["root"],
            appProperties: { meldriftRole: "workspace" },
            capabilities: { canRename: true, canAddChildren: true },
        });

        const opened = await openDriveWorkspace(f.client);
        expect(opened.root.id).toBe("ws-root");
        expect(opened.root.name).toBe("My Notes");
    });
});

describe("Google Drive Markdown 파일 업로드", () => {
    it("로컬 .md 파일을 지정 폴더에 업로드하고 바로 캔버스로 열 수 있다", async () => {
        const f = fixture();
        const file = new File(["# Uploaded Title\n\nHello Meldrift\n"], "guide.md", { type: "text/markdown" });

        const uploaded = await uploadDriveMarkdown(f.client, "project", file);
        expect(uploaded.name).toBe("guide.md");
        expect(uploaded.parents).toEqual(["project"]);
        expect(uploaded.mimeType).toBe("text/markdown");

        const opened = await openDriveDocument(f.client, f.workspace, f.codec, uploaded);
        expect(opened.draft.snapshot.memos).toHaveLength(1);
        expect(opened.draft.snapshot.memos[0].content).toContain("Uploaded Title");
    });

    it("지원하지 않는 확장자·2 MiB 초과·잘못된 UTF-8 파일은 업로드하지 않고 차단한다", async () => {
        const f = fixture();

        await expect(uploadDriveMarkdown(f.client, "project", new File(["hello"], "note.txt", { type: "text/plain" })))
            .rejects.toThrow("Only Markdown");

        const oversized = new File([new Uint8Array(2 * 1024 * 1024 + 1)], "huge.md", { type: "text/markdown" });
        await expect(uploadDriveMarkdown(f.client, "project", oversized))
            .rejects.toThrow("2 MiB or smaller");

        const invalidUtf8 = new File([new Uint8Array([0xff, 0xfe, 0xfd])], "broken.md", { type: "text/markdown" });
        await expect(uploadDriveMarkdown(f.client, "project", invalidUtf8))
            .rejects.toThrow("valid UTF-8");

        expect(f.client.upload).not.toHaveBeenCalled();
    });
});
