import { act, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { createEmptyBoardSnapshot, type BoardSnapshot } from "@meldrift/board-data/board-state";

const hoisted = vi.hoisted(() => {
    const persistenceCalls = vi.fn();
    const replace = vi.fn();
    let loadedSnapshot: BoardSnapshot | null = null;

    return {
        persistenceCalls,
        replace,
        getLoadedSnapshot: () => loadedSnapshot,
        setLoadedSnapshot: (next: BoardSnapshot | null) => {
            loadedSnapshot = next;
        },
        createDiagramRenderer: (container: HTMLElement) => {
            const root = document.createElement("div");
            root.className = "meldrift-diagram-renderer";
            container.append(root);
            return {
                element: root,
                getSource: () => "",
                setSource: vi.fn(async () => {}),
                setCursor: vi.fn(),
                destroy: vi.fn(() => root.remove()),
            };
        },
        createDiagramEditor: (container: HTMLElement) => {
            const root = document.createElement("div");
            root.className = "meldrift-diagram-editor";
            container.append(root);
            return {
                element: root,
                view: { dispatch: vi.fn() },
                setValue: vi.fn(),
                insertPaletteItem: vi.fn(),
                destroy: vi.fn(() => root.remove()),
            };
        },
    };
});

vi.mock("@meldrift/diagram-engine", () => ({
    createDiagramRenderer: hoisted.createDiagramRenderer,
    createDiagramEditor: hoisted.createDiagramEditor,
}));

vi.mock("next/navigation", () => ({
    useRouter: () => ({ replace: hoisted.replace }),
}));

vi.mock("@/features/board/useBoardLoad", () => ({
    useBoardLoad: () => ({
        initialSnapshot: hoisted.getLoadedSnapshot(),
        databaseError: "",
    }),
}));

vi.mock("@/features/board/board-storage", () => ({
    freeBoardStorage: {
        save: (snapshot: unknown) => {
            hoisted.persistenceCalls(snapshot);
        },
    },
}));

import BoardClient from "@/features/board/BoardClient";

function createPopulatedSnapshot(): BoardSnapshot {
    const empty = createEmptyBoardSnapshot();
    return {
        ...empty,
        memos: [
            {
                id: 1,
                syncId: "memo-1",
                boardId: empty.board.boardId,
                content: "Existing memo content",
                color: "#fffadc",
                sortOrder: 1,
                x: 100,
                y: 120,
                z: 1,
                width: 300,
                height: 200,
            },
        ],
    };
}

describe("Meldrift Interactive Tutorial", () => {
    beforeEach(() => {
        vi.clearAllMocks();
        window.localStorage.clear();
        window.history.replaceState(null, "", "/");
        Element.prototype.scrollIntoView = vi.fn();
        hoisted.setLoadedSnapshot(createEmptyBoardSnapshot());
        vi.stubGlobal(
            "fetch",
            vi.fn(async (input: RequestInfo | URL) => {
                const url = String(input);
                if (url.includes("Help_Meldrift.md")) {
                    return new Response("# Meldrift Help\nQuick guide");
                }
                return new Response(new Uint8Array([137, 80, 78, 71]), {
                    status: 200,
                    headers: { "Content-Type": "image/png" },
                });
            }),
        );
    });

    it("does not force help or tutorial for existing users with content, and shows 3 English menus only after HelpModal closes", async () => {
        hoisted.setLoadedSnapshot(createPopulatedSnapshot());

        render(<BoardClient />);

        expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
        expect(screen.queryByRole("navigation", { name: "Help quick actions" })).not.toBeInTheDocument();
        expect(screen.queryByLabelText("Interactive tutorial guide")).not.toBeInTheDocument();

        fireEvent.keyDown(document, { key: "p", code: "KeyP", ctrlKey: true, shiftKey: true });

        await screen.findByText(/Quick guide/);
        fireEvent.keyDown(document, { key: "Escape" });

        await waitFor(() => {
            expect(screen.queryByText(/Quick guide/)).not.toBeInTheDocument();
        });

        const quickActions = screen.getByRole("navigation", { name: "Help quick actions" });
        expect(quickActions).toBeInTheDocument();
        expect(screen.getByRole("button", { name: "Tutorial" })).toBeInTheDocument();
        expect(screen.queryByRole("button", { name: "Help" })).not.toBeInTheDocument();
        expect(screen.getByRole("button", { name: "Close (Esc)" })).toBeInTheDocument();

        fireEvent.click(screen.getByRole("button", { name: "Open help" }));
        await screen.findByText(/Quick guide/);

        fireEvent.click(screen.getByRole("button", { name: /close/i }));
        await waitFor(() => {
            expect(screen.getByRole("navigation", { name: "Help quick actions" })).toBeInTheDocument();
        });

        fireEvent.keyDown(document, { key: "Escape" });
        await waitFor(() => {
            expect(screen.queryByRole("navigation", { name: "Help quick actions" })).not.toBeInTheDocument();
        });

        const helpButton = screen.getByRole("button", { name: "Open help" });
        expect(helpButton).toHaveClass("right-5", "top-29");
        expect(helpButton.querySelector(".lucide-circle-help")).toBeInTheDocument();
        fireEvent.click(screen.getByRole("button", { name: "Open board menu" }));
        fireEvent.click(helpButton);
        await screen.findByText(/Quick guide/);
        expect(screen.queryByRole("button", { name: "Reorder Memos" })).not.toBeInTheDocument();
    });

    it("starts the sandbox tutorial when a new board is entered from About and returns cleanly without persistence writes or opening Help", async () => {
        hoisted.setLoadedSnapshot(createEmptyBoardSnapshot());
        window.history.replaceState(null, "", "/?start=tutorial");

        render(<BoardClient />);

        expect(await screen.findByLabelText("Interactive tutorial guide")).toBeInTheDocument();
        expect(window.location.search).toBe("");
        expect(hoisted.replace).not.toHaveBeenCalled();
        expect(screen.getByText("Create & Edit a Memo Card")).toBeInTheDocument();

        const persistenceCallCountOnEnter = hoisted.persistenceCalls.mock.calls.length;

        fireEvent.click(screen.getByRole("button", { name: "Create memo" }));
        await act(async () => {
            await new Promise((resolve) => setTimeout(resolve, 200));
        });
        expect(hoisted.persistenceCalls.mock.calls.length).toBe(persistenceCallCountOnEnter);

        fireEvent.click(screen.getByRole("button", { name: "Exit tutorial" }));

        await waitFor(() => {
            expect(screen.queryByLabelText("Interactive tutorial guide")).not.toBeInTheDocument();
        });
        expect(screen.queryByText(/Quick guide/)).not.toBeInTheDocument();
    });

    it("sends a first-time visitor to About without opening the board", () => {
        hoisted.setLoadedSnapshot(createEmptyBoardSnapshot());

        render(<BoardClient />);

        expect(hoisted.replace).toHaveBeenCalledWith("/about");
        expect(screen.getByRole("status")).toHaveTextContent("Loading...");
        expect(screen.queryByRole("button", { name: "Open board menu" })).not.toBeInTheDocument();
    });

    it("opens the board directly once it has been entered, and ignores the tutorial link afterwards", async () => {
        hoisted.setLoadedSnapshot(createEmptyBoardSnapshot());
        window.history.replaceState(null, "", "/?start=tutorial");
        const first = render(<BoardClient />);
        expect(await screen.findByLabelText("Interactive tutorial guide")).toBeInTheDocument();
        first.unmount();

        const second = render(<BoardClient />);
        expect(screen.getByRole("button", { name: "Open board menu" })).toBeInTheDocument();
        second.unmount();

        window.history.replaceState(null, "", "/?start=tutorial");
        render(<BoardClient />);
        await act(async () => {
            await Promise.resolve();
        });
        expect(hoisted.replace).not.toHaveBeenCalled();
        expect(screen.queryByLabelText("Interactive tutorial guide")).not.toBeInTheDocument();
        expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
    });

    it("does not treat a board as new after it has been opened with content, even once it becomes empty", async () => {
        hoisted.setLoadedSnapshot(createPopulatedSnapshot());
        const first = render(<BoardClient />);
        first.unmount();

        hoisted.setLoadedSnapshot(createEmptyBoardSnapshot());
        render(<BoardClient />);
        await act(async () => {
            await Promise.resolve();
        });
        expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
        expect(hoisted.replace).not.toHaveBeenCalled();
    });

    it("walks through Steps 1 to 6 in the tutorial sandbox, including showcase generation, 75px zone overlay, and Markdown compile modal", async () => {
        // Stub the browser API this flow does not test (Vitest issue #12288).
        const createObjectURL = vi.spyOn(URL, "createObjectURL").mockReturnValue("blob:tutorial-mascot");
        vi.spyOn(URL, "revokeObjectURL").mockImplementation(() => undefined);

        hoisted.setLoadedSnapshot(createEmptyBoardSnapshot());
        window.history.replaceState(null, "", "/?start=tutorial");

        render(<BoardClient />);
        expect(await screen.findByLabelText("Interactive tutorial guide")).toBeInTheDocument();

        // Step 1: Memo creation + padding glow highlight (no border ring)
        expect(screen.getByText("Create & Edit a Memo Card")).toBeInTheDocument();
        expect(screen.getByText("# Heading")).toBeInTheDocument();
        const highlightStyle = document.querySelector("style");
        expect(highlightStyle?.textContent).toContain('[data-tutorial="create-memo"]');
        expect(highlightStyle?.textContent).toContain("animation: var(--meldrift-attention-animation)");
        expect(highlightStyle?.textContent).toContain("box-shadow: var(--meldrift-attention-shadow)");
        fireEvent.click(screen.getByRole("button", { name: "Create memo" }));

        // Step 2: Table, Mermaid, and Image note
        fireEvent.click(screen.getByRole("button", { name: /Step/ }));
        expect(screen.getByText("Create Table & Mermaid Cards")).toBeInTheDocument();
        expect(screen.getByText(/Image cards:/)).toBeInTheDocument();

        // Step 3: Showcase auto-generation
        fireEvent.click(screen.getByRole("button", { name: /Step/ }));
        expect(screen.getByText("Meldrift Showcase Board")).toBeInTheDocument();
        await waitFor(() => {
            expect(screen.getByText(/Welcome to Meldrift/)).toBeInTheDocument();
            expect(screen.getByText("Structured grid data")).toBeInTheDocument();
            expect(createObjectURL).toHaveBeenCalledWith(expect.objectContaining({ type: "image/png" }));
        });

        // Step 4: 75px corner linking explanation + SVG 75px rings
        fireEvent.click(screen.getByRole("button", { name: /Step/ }));
        expect(screen.getByText("75px Memo Corner Linking")).toBeInTheDocument();
        expect(screen.getByText("75px Link Zone")).toBeInTheDocument();
        expect(screen.getByText(/Active links:/)).toBeInTheDocument();

        // Step 5: Markdown Editor download guidance
        fireEvent.click(screen.getByRole("button", { name: /Step/ }));
        expect(screen.getByText("Markdown Editor & Download")).toBeInTheDocument();

        fireEvent.click(screen.getByRole("button", { name: "Open board menu" }));
        fireEvent.click(screen.getByRole("button", { name: "Markdown Editor" }));

        const previewGuide = await screen.findByLabelText("Tutorial Markdown preview guide");
        expect(previewGuide.parentElement).toBe(document.body);
        expect(previewGuide).toHaveStyle({ zIndex: "60002" });
        expect(screen.getByRole("button", { name: "Download Markdown" })).toBeInTheDocument();
        expect(screen.getByText(/Download button at the top-right/i)).toBeInTheDocument();
        expect(screen.getByRole("button", { name: "Exit tutorial" })).not.toHaveClass("ui-button-menu");

        fireEvent.click(screen.getByRole("button", { name: "Close Markdown view" }));
        await waitFor(() => {
            expect(screen.queryByLabelText("Tutorial Markdown preview guide")).not.toBeInTheDocument();
        });

        // Step 6: Reorder Memos & Re-compile
        fireEvent.click(screen.getByRole("button", { name: "Next Step" }));
        expect(screen.getByText("Reorder Memos & Re-Compile")).toBeInTheDocument();

        fireEvent.click(screen.getByRole("button", { name: "Open board menu" }));
        fireEvent.click(screen.getByRole("button", { name: "Reorder Memos" }));
        expect(screen.getByText("Memo Order")).toBeInTheDocument();

        await act(async () => {
            fireEvent.click(screen.getByRole("button", { name: "Close Tutorial" }));
        });
        expect(screen.queryByLabelText("Interactive tutorial guide")).not.toBeInTheDocument();
        expect(screen.queryByText(/Quick guide/)).not.toBeInTheDocument();
    });

    it("keeps the Upload image file input label unique and hides HelpCanvasMenu when board panels open", () => {
        hoisted.setLoadedSnapshot(createPopulatedSnapshot());

        render(<BoardClient />);

        expect(screen.getAllByLabelText("Upload image")).toHaveLength(1);
        expect(screen.getByLabelText("Upload image").tagName).toBe("INPUT");
        expect(screen.getByRole("button", { name: "Add image" })).toHaveAttribute(
            "data-tutorial",
            "upload-image",
        );

        fireEvent.click(screen.getByRole("button", { name: "Open help" }));
        fireEvent.click(screen.getByRole("button", { name: "Close Help" }));
        const quickActions = screen.getByRole("navigation", { name: "Help quick actions" });
        expect(quickActions).toHaveClass("z-49999", "left-4", "top-17");

        fireEvent.click(screen.getByRole("button", { name: "Open board menu" }));
        expect(screen.queryByRole("navigation", { name: "Help quick actions" })).not.toBeInTheDocument();

        fireEvent.click(screen.getByRole("button", { name: "Reorder Memos" }));
        expect(screen.queryByRole("navigation", { name: "Help quick actions" })).not.toBeInTheDocument();

        fireEvent.click(screen.getByRole("button", { name: "Close memo order" }));
        expect(screen.getByRole("navigation", { name: "Help quick actions" })).toBeInTheDocument();
    });
});
