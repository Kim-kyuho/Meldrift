import { createHash } from "node:crypto";
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { driveFolderMimeType, type DriveClient, type DriveFile } from "../src/features/google-drive/drive-api";
import DriveExplorer from "../src/features/google-drive/DriveExplorer";

const mockResumeDriveClient = vi.fn();

vi.mock("../src/features/google-drive/drive-session", () => ({
    resumeDriveClient: (...args: unknown[]) => mockResumeDriveClient(...args),
    startDriveSession: vi.fn(),
    disconnectDriveSession: vi.fn(),
}));

vi.mock("../src/features/google-drive/drive-drafts", () => ({
    readDriveDraft: vi.fn().mockResolvedValue(undefined),
    writeDriveDraft: vi.fn().mockResolvedValue(undefined),
    clearDriveDraft: vi.fn().mockResolvedValue(undefined),
}));

vi.mock("../src/features/explorer/ExplorerWorkspace", () => ({
    default: ({ active }: { active: { name: string } | null }) => (
        <div data-testid="mock-explorer-workspace">{active ? active.name : "none"}</div>
    ),
}));

vi.mock("@meldrift/board-data/browser-db/client", () => ({
    createBoardDatabase: () => ({
        encode: vi.fn(),
        decode: vi.fn(),
        close: vi.fn(),
    }),
}));

const checksum = (bytes: Uint8Array) => createHash("sha256").update(bytes).digest("hex");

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
        }],
        ["ws-canvases", {
            id: "ws-canvases",
            name: "canvases",
            mimeType: driveFolderMimeType,
            parents: ["ws-meta"],
            appProperties: { meldriftRole: "canvases" },
        }],
    ]);
    const contents = new Map<string, Uint8Array>();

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

    const upload = vi.fn<DriveClient["upload"]>(async (id, data, details) => {
        const bytes = new Uint8Array(await data.arrayBuffer());
        const file = {
            ...(id ? files.get(id) : details),
            ...details,
            capabilities: { canModifyContent: true, canRename: true, canTrash: true },
            mimeType: data.type,
            headRevisionId: String(++nextId),
            sha256Checksum: checksum(bytes),
        } as DriveFile;
        files.set(file.id, file);
        contents.set(file.id, bytes);
        return file;
    });

    const client: DriveClient = {
        get,
        list,
        metadata: vi.fn(),
        upload,
        move: vi.fn(),
        copy: vi.fn(),
        download: async (file) => new Uint8Array(contents.get(file.id)!).buffer,
        newId: async () => `file-${++nextId}`,
        account: async () => ({ permissionId: "acc-1", displayName: "Tester" }),
    };

    return { client, upload };
}

describe("DriveExplorer Markdown 파일 업로드 UI", () => {
    beforeEach(() => {
        window.localStorage.clear();
    });

    afterEach(() => {
        cleanup();
        vi.clearAllMocks();
    });

    it("단일 .md 파일 업로드 시 목록에 추가하고 바로 캔버스로 연다", async () => {
        const { client, upload } = makeFakeDriveClient();
        mockResumeDriveClient.mockResolvedValue(client);

        render(<DriveExplorer homeHref="./" sessionEndpoint="/api/drive/session" />);
        await waitFor(() => {
            expect(screen.getByRole("button", { name: "Upload Markdown" })).toBeEnabled();
        });

        const input = screen.getByLabelText("Upload Markdown files");
        const mdFile = new File(["# Imported\n\nBody"], "imported.md", { type: "text/markdown" });
        fireEvent.change(input, { target: { files: [mdFile] } });

        await waitFor(() => {
            expect(screen.getByTestId("mock-explorer-workspace")).toHaveTextContent("imported.md");
        });
        expect(await screen.findByRole("treeitem", { name: "imported.md" })).toBeInTheDocument();
        expect(upload).toHaveBeenCalledOnce();
    });

    it("여러 .md 파일을 한 번에 업로드하면 모두 목록에 추가하고 완료 알림을 표시한다", async () => {
        const { client, upload } = makeFakeDriveClient();
        mockResumeDriveClient.mockResolvedValue(client);

        render(<DriveExplorer homeHref="./" sessionEndpoint="/api/drive/session" />);
        await waitFor(() => {
            expect(screen.getByRole("button", { name: "Upload Markdown" })).toBeEnabled();
        });

        const input = screen.getByLabelText("Upload Markdown files");
        const first = new File(["# One"], "one.md", { type: "text/markdown" });
        const second = new File(["# Two"], "two.markdown", { type: "text/markdown" });
        fireEvent.change(input, { target: { files: [first, second] } });

        await waitFor(() => {
            expect(screen.getByText("Uploaded 2 Markdown files")).toBeInTheDocument();
        });
        expect(await screen.findByRole("treeitem", { name: "one.md" })).toBeInTheDocument();
        expect(await screen.findByRole("treeitem", { name: "two.markdown" })).toBeInTheDocument();
        expect(upload).toHaveBeenCalledTimes(2);
    });
});
