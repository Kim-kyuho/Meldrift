import { act, cleanup, fireEvent, render, renderHook, screen, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { driveFolderMimeType, type DriveClient, type DriveFile } from "../src/features/google-drive/drive-api";
import DriveExplorer from "../src/features/google-drive/DriveExplorer";
import { useDriveProject } from "../src/features/google-drive/useDriveProject";

const mockResumeDriveClient = vi.fn();

vi.mock("../src/features/google-drive/drive-session", () => ({
    resumeDriveClient: (...args: unknown[]) => mockResumeDriveClient(...args),
    startDriveSession: vi.fn(),
    disconnectDriveSession: vi.fn(),
}));

vi.mock("@meldrift/board-data/browser-db/client", () => ({
    createBoardDatabase: () => ({
        encode: vi.fn(),
        decode: vi.fn(),
        close: vi.fn(),
    }),
}));

function makeFakeDriveClient() {
    let nextId = 0;
    const files = new Map<string, DriveFile>([
        ["ws-root", {
            id: "ws-root",
            name: "Meldrift",
            mimeType: driveFolderMimeType,
            parents: ["root"],
            appProperties: { meldriftRole: "workspace" },
            capabilities: { canRename: true, canAddChildren: true, canTrash: true },
        }],
        ["ws-meta", {
            id: "ws-meta",
            name: ".meldrift",
            mimeType: driveFolderMimeType,
            parents: ["ws-root"],
            appProperties: { meldriftRole: "metadata" },
            capabilities: { canRename: true, canAddChildren: true },
        }],
        ["ws-canvases", {
            id: "ws-canvases",
            name: "canvases",
            mimeType: driveFolderMimeType,
            parents: ["ws-meta"],
            appProperties: { meldriftRole: "canvases" },
            capabilities: { canRename: true, canAddChildren: true },
        }],
    ]);

    const list = vi.fn<DriveClient["list"]>(async (query) => [...files.values()].filter((file) => {
        if (file.trashed) {
            return false;
        }
        const parent = query.match(/'([^']+)' in parents/)?.[1];
        const property = query.match(/key='([^']+)' and value='([^']+)'/);
        return (!parent || file.parents?.includes(parent)) && (!property || file.appProperties?.[property[1]] === property[2]);
    }));

    const get = vi.fn<DriveClient["get"]>(async (id) => {
        const file = files.get(id);
        if (!file) {
            throw new Error("Missing file");
        }
        return file;
    });

    const metadata = vi.fn<DriveClient["metadata"]>(async (id, body) => {
        const file = id ? { ...files.get(id)!, ...body } : (body as DriveFile);
        files.set(file.id, file);
        return file;
    });

    const client: DriveClient = {
        get,
        list,
        metadata,
        upload: vi.fn(),
        move: vi.fn(),
        copy: vi.fn(),
        download: vi.fn(),
        newId: async () => `id-${++nextId}`,
        account: async () => ({ permissionId: "acc-1", displayName: "Tester" }),
    };

    return { client, files, list, metadata };
}

describe("Google Drive 메인 폴더 이름 변경", () => {
    const originalShowModal = HTMLDialogElement.prototype.showModal;
    const originalClose = HTMLDialogElement.prototype.close;

    beforeEach(() => {
        window.localStorage.clear();
        HTMLDialogElement.prototype.showModal = function showModal() {
            this.setAttribute("open", "");
        };
        HTMLDialogElement.prototype.close = function close() {
            this.removeAttribute("open");
        };
    });

    afterEach(() => {
        cleanup();
        vi.clearAllMocks();
        HTMLDialogElement.prototype.showModal = originalShowModal;
        HTMLDialogElement.prototype.close = originalClose;
    });

    it("useDriveProject.rename으로 메인 폴더 이름을 바꾸고 내부 시스템 폴더는 보호한다", async () => {
        const { client, files, list, metadata } = makeFakeDriveClient();
        mockResumeDriveClient.mockResolvedValue(client);
        const codec = { encode: vi.fn(), decode: vi.fn() };

        const { result } = renderHook(() => useDriveProject(undefined, codec, "/api/drive/session"));
        await waitFor(() => {
            expect(result.current.session?.storage.root.name).toBe("Meldrift");
        });

        list.mockClear();
        let renamed = false;
        await act(async () => {
            renamed = await result.current.rename("ws-root", "My Workspace");
        });

        expect(renamed).toBe(true);
        expect(metadata).toHaveBeenCalledWith("ws-root", { name: "My Workspace" });
        expect(result.current.session?.storage.root.name).toBe("My Workspace");
        expect(files.get("ws-root")?.name).toBe("My Workspace");
        // Drive 최상위("root") 목록을 불필요하게 다시 읽지 않는다.
        expect(list).not.toHaveBeenCalled();

        // 내부 시스템 폴더(.meldrift)는 여전히 이름 변경 불가
        let internalRenamed = true;
        await act(async () => {
            internalRenamed = await result.current.rename("ws-meta", "hacked");
        });
        expect(internalRenamed).toBe(false);
        expect(result.current.error).toBe("This item cannot be renamed.");
        expect(files.get("ws-meta")?.name).toBe(".meldrift");
    });

    it("DriveExplorer UI에서 메인 폴더 이름이나 아이콘을 더블클릭해 이름을 변경한다", async () => {
        const { client } = makeFakeDriveClient();
        mockResumeDriveClient.mockResolvedValue(client);

        render(<DriveExplorer homeHref="./" sessionEndpoint="/api/drive/session" />);

        await waitFor(() => {
            expect(screen.getByRole("button", { name: "Select Meldrift folder" })).toBeInTheDocument();
        });

        // 메인 폴더 선택 상태에서는 하단 액션 바를 표시하지 않는다.
        expect(screen.queryByRole("button", { name: "Move to Trash" })).not.toBeInTheDocument();
        expect(screen.queryByRole("button", { name: "Rename" })).not.toBeInTheDocument();

        // 메인 폴더 이름을 더블클릭하면 Rename 다이얼로그가 열린다.
        fireEvent.doubleClick(screen.getByText("Meldrift"));
        const input = screen.getByLabelText("Name");
        expect(input).toHaveValue("Meldrift");

        fireEvent.change(input, { target: { value: "Study Notes" } });
        fireEvent.submit(input.closest("form")!);

        await waitFor(() => {
            expect(screen.getByRole("button", { name: "Select Study Notes folder" })).toBeInTheDocument();
        });
        expect(screen.getByText("Study Notes")).toBeInTheDocument();

        // 루트 폴더 아이콘을 더블클릭해도 Rename 다이얼로그가 열린다.
        fireEvent.doubleClick(screen.getByRole("button", { name: "Select Study Notes folder" }));
        expect(screen.getByLabelText("Name")).toHaveValue("Study Notes");
    });
});
