import { cleanup, fireEvent, render, screen, within } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { driveFolderMimeType, type DriveFile } from "../src/features/google-drive/drive-api";
import DriveExplorer from "../src/features/google-drive/DriveExplorer";

const rootFile: DriveFile = {
    id: "root",
    name: "Meldrift",
    mimeType: driveFolderMimeType,
    capabilities: { canAddChildren: true },
};

const sampleChildren = new Map<string, DriveFile[]>([
    ["root", [
        { id: "doc-a", name: "a.md", mimeType: "text/markdown", parents: ["root"] },
        { id: "folder-z", name: "Zeta", mimeType: driveFolderMimeType, parents: ["root"] },
        { id: "doc-b", name: "b.md", mimeType: "text/markdown", parents: ["root"] },
        { id: "folder-a", name: "Alpha", mimeType: driveFolderMimeType, parents: ["root"] },
    ]],
    ["folder-a", [
        { id: "sub-doc", name: "a-child.md", mimeType: "text/markdown", parents: ["folder-a"] },
        { id: "sub-folder", name: "Sub", mimeType: driveFolderMimeType, parents: ["folder-a"] },
    ]],
]);

const mockProject = vi.fn();

vi.mock("@meldrift/board-data/browser-db/client", () => ({
    createBoardDatabase: () => ({
        encode: vi.fn(),
        decode: vi.fn(),
        close: vi.fn(),
    }),
}));

vi.mock("../src/features/google-drive/useDriveProject", () => ({
    useDriveProject: (...args: unknown[]) => mockProject(...args),
}));

function makeProjectState() {
    return {
        session: {
            id: "acc-1",
            name: "Tester",
            client: {},
            storage: { root: rootFile, canvases: { id: "canvases", name: "canvases", mimeType: driveFolderMimeType } },
        },
        children: sampleChildren,
        folderId: "root",
        setFolderId: vi.fn(),
        expandFolder: vi.fn(),
        active: null,
        canvasKey: 0,
        updateWorkspace: vi.fn(),
        blocked: false,
        busy: false,
        error: "",
        notice: "",
        dismissMessage: vi.fn(),
        dirty: false,
        expired: false,
        identityReady: true,
        connect: vi.fn(),
        disconnect: vi.fn(),
        refresh: vi.fn(),
        openDocument: vi.fn(),
        create: vi.fn(),
        uploadMarkdownFiles: vi.fn(),
        rename: vi.fn(),
        move: vi.fn(),
        trash: vi.fn(),
        trashFolder: vi.fn(),
        save: vi.fn(),
        restorePreviousCanvas: vi.fn(),
        download: vi.fn(),
    };
}

function visibleTreeNames() {
    const tree = screen.getByRole("tree", { name: "Markdown files" });
    return within(tree)
        .getAllByRole("treeitem")
        .map((item) => item.textContent?.trim());
}

describe("DriveExplorer 정렬 UI", () => {
    beforeEach(() => {
        window.localStorage.clear();
        mockProject.mockReturnValue(makeProjectState());
    });

    afterEach(() => {
        cleanup();
        vi.clearAllMocks();
    });

    it("이름순/종류순과 ASC/DESC 전환에 따라 트리와 하위 폴더를 즉시 재정렬한다", () => {
        render(<DriveExplorer homeHref="./" clientId="client-id" />);

        expect(screen.getByRole("button", { name: "Name" })).toHaveAttribute("aria-pressed", "true");
        expect(screen.getByRole("button", { name: "Kind" })).toHaveAttribute("aria-pressed", "false");
        expect(screen.getByRole("button", { name: /Sort ascending/i })).toHaveTextContent("");
        expect(visibleTreeNames()).toEqual(["a.md", "Alpha", "b.md", "Zeta"]);

        // Alpha 폴더를 펼쳐 하위 항목도 정렬되는지 확인한다.
        fireEvent.click(screen.getByRole("treeitem", { name: "Alpha" }));
        expect(visibleTreeNames()).toEqual(["a.md", "Alpha", "a-child.md", "Sub", "b.md", "Zeta"]);

        // 이름순 DESC
        fireEvent.click(screen.getByRole("button", { name: /Sort ascending/i }));
        expect(screen.getByRole("button", { name: /Sort descending/i })).toHaveTextContent("");
        expect(visibleTreeNames()).toEqual(["Zeta", "b.md", "Alpha", "Sub", "a-child.md", "a.md"]);

        // 종류순 DESC (파일 우선, 내림차순)
        fireEvent.click(screen.getByRole("button", { name: "Kind" }));
        expect(screen.getByRole("button", { name: "Kind" })).toHaveAttribute("aria-pressed", "true");
        expect(visibleTreeNames()).toEqual(["b.md", "a.md", "Zeta", "Alpha", "a-child.md", "Sub"]);

        // 종류순 ASC (폴더 우선, 오름차순)
        fireEvent.click(screen.getByRole("button", { name: /Sort descending/i }));
        expect(screen.getByRole("button", { name: /Sort ascending/i })).toHaveTextContent("");
        expect(visibleTreeNames()).toEqual(["Alpha", "Sub", "a-child.md", "Zeta", "a.md", "b.md"]);
    });

    it("선택한 정렬 설정을 localStorage에 저장하고 다시 열 때 복원한다", () => {
        const first = render(<DriveExplorer homeHref="./" clientId="client-id" />);
        fireEvent.click(screen.getByRole("button", { name: "Kind" }));
        fireEvent.click(screen.getByRole("button", { name: /Sort ascending/i }));
        first.unmount();

        render(<DriveExplorer homeHref="./" clientId="client-id" />);
        expect(screen.getByRole("button", { name: "Kind" })).toHaveAttribute("aria-pressed", "true");
        expect(screen.getByRole("button", { name: /Sort descending/i })).toHaveTextContent("");
        expect(visibleTreeNames()).toEqual(["b.md", "a.md", "Zeta", "Alpha"]);
    });
});
