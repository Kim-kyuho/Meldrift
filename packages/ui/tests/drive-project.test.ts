import { createHash } from "node:crypto";
import { describe, expect, it, vi } from "vitest";
import { createEmptyBoardSnapshot, parseBoardSnapshot, type BoardSnapshot } from "@meldrift/board-data/board-state";
import { driveFolderMimeType, type DriveClient, type DriveFile } from "../src/features/explorer/drive-api";
import type { DriveDraft } from "../src/features/explorer/drive-drafts";
import { moveDriveEntry, openDriveDocument, PendingDriveCanvasError, saveDriveDocument } from "../src/features/explorer/drive-project";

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
    const metadata: DriveClient["metadata"] = async (_, details) => {
        const file = details as DriveFile;
        files.set(file.id, file);
        return file;
    };
    const upload = vi.fn<DriveClient["upload"]>(async (id, data, details) => {
        const bytes = new Uint8Array(await data.arrayBuffer());
        const file = { ...(id ? files.get(id) : details), ...details,
            mimeType: data.type, headRevisionId: String(++nextId), sha256Checksum: checksum(bytes),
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
        save: (draft: DriveDraft = latestDraft) => saveDriveDocument(client, workspace, codec, document, draft, checkpoint),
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
        expect(new TextDecoder().decode(f.contents.get("notes"))).toContain("![Diagram](./image/image-asset-2.webp)");
        const folder = [...f.files.values()].find((file) => file.name === "image");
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
