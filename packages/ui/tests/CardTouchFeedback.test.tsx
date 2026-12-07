import { fireEvent, render, screen } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { ReactNode } from "react";
import MemoCard from "../src/features/memo/MemoCard";
import { isMemoContentEmpty } from "../src/features/memo/memo-content";
import TableCard from "../src/features/table/TableCard";
import ImageCard from "../src/features/image/ImageCard";
import MermaidCard from "../src/features/mermaid/MermaidCard";
import type { CardInteractionMode } from "../src/shared/card-interaction";

vi.mock("react-rnd", () => ({
    Rnd: ({
        children,
        className,
        disableDragging,
        enableResizing,
        cancel,
        ...rest
    }: {
        children: ReactNode;
        className?: string;
        disableDragging?: boolean;
        enableResizing?: boolean;
        cancel?: string;
        [key: string]: unknown;
    }) => (
        <div
            data-testid="mock-rnd"
            className={className}
            data-disable-dragging={String(Boolean(disableDragging))}
            data-enable-resizing={String(Boolean(enableResizing))}
            data-cancel={cancel ?? ""}
            data-card-mode={rest["data-card-mode"] as string}
            data-card-active={String(rest["data-card-active"])}
            data-card-draggable={String(rest["data-card-draggable"])}
            data-editing={String(rest["data-editing"])}
        >
            {children}
        </div>
    ),
}));

vi.mock("../src/features/memo/MemoEditor", () => ({
    default: ({ content, onChange }: { content: string; onChange: (html: string) => void }) => (
        <textarea aria-label="Mock memo editor" value={content} onChange={(e) => onChange(e.target.value)} />
    ),
}));

vi.mock("../src/features/table/TableGrid", () => ({
    default: ({ isEditing }: { isEditing: boolean }) => (
        <div data-testid="mock-table-grid" data-grid-editing={String(isEditing)}>Table grid</div>
    ),
}));

vi.mock("@meldrift/diagram-engine", () => ({
    createDiagramRenderer: (container: HTMLElement) => {
        const root = document.createElement("div");
        root.className = "meldrift-diagram-renderer";
        const canvas = document.createElement("div");
        canvas.className = "meldrift-diagram-canvas";
        root.append(canvas);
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
}));

describe("카드 2단계 클릭·터치 피드백", () => {
    let portalContainer: HTMLElement;

    beforeEach(() => {
        portalContainer = document.createElement("div");
        portalContainer.id = "card-tool-portal";
        document.body.appendChild(portalContainer);
        delete document.documentElement.dataset.boardPanning;
    });

    afterEach(() => {
        portalContainer.remove();
        delete document.documentElement.dataset.boardPanning;
    });

    describe("MemoCard", () => {
        const baseMemo = {
            id: 1,
            boardId: 1,
            content: "",
            color: "#fffadc",
            sortOrder: 1,
            x: 80,
            y: 80,
            z: 1,
            width: 300,
            height: 200,
        };

        const renderMemo = (mode: CardInteractionMode, overrides: Partial<typeof baseMemo> = {}) => {
            const onSelect = vi.fn();
            const onEditing = vi.fn();
            const onEditingClear = vi.fn();
            const result = render(
                <MemoCard
                    memo={{ ...baseMemo, ...overrides }}
                    zoom={1}
                    mode={mode}
                    onSelect={onSelect}
                    onEditing={onEditing}
                    onEditingClear={onEditingClear}
                    onInsert={vi.fn()}
                    onUpdate={vi.fn()}
                    onDelete={vi.fn()}
                    onBringToFront={vi.fn()}
                    onSendToBack={vi.fn()}
                />,
            );
            return { ...result, onSelect, onEditing, onEditingClear };
        };

        it("1회 클릭으로 selected 모드에 진입하고 패닝 중 클릭은 무시한다", () => {
            const { container, onSelect } = renderMemo("idle", { content: "<p>Hello</p>" });
            const rnd = screen.getByTestId("mock-rnd");
            expect(rnd).not.toHaveClass("card-selected");
            expect(rnd).not.toHaveClass("memo-focused");
            expect(rnd).toHaveAttribute("data-disable-dragging", "true");
            expect(rnd).toHaveAttribute("data-enable-resizing", "false");

            // 보드 패닝 직후에는 선택하지 않는다
            document.documentElement.dataset.boardPanning = "true";
            fireEvent.click(screen.getByText("Hello"));
            expect(onSelect).not.toHaveBeenCalled();

            delete document.documentElement.dataset.boardPanning;
            fireEvent.click(screen.getByText("Hello"));
            expect(onSelect).toHaveBeenCalledOnce();
            expect(container.querySelector(".memo-drag-handle")).toBeNull();
        });

        it("selected 상태에서는 셀렉트 테두리·전체 드래그·리사이즈·빈 메모 Double-tap 안내를 표시하고 서식 툴바는 숨긴다", () => {
            const { container, onEditing } = renderMemo("selected", { content: "" });
            const rnd = screen.getByTestId("mock-rnd");
            expect(rnd).toHaveClass("card-selected");
            expect(rnd).toHaveAttribute("data-card-mode", "selected");
            expect(rnd).toHaveAttribute("data-card-active", "true");
            expect(rnd).toHaveAttribute("data-card-draggable", "true");
            expect(rnd).toHaveAttribute("data-editing", "false");
            expect(rnd).toHaveAttribute("data-disable-dragging", "false");
            expect(rnd).toHaveAttribute("data-enable-resizing", "true");
            expect(container.querySelector(".memo-drag-handle")).toBeNull();

            // 최초 생성 빈 메모 영문 피드백 표시
            expect(screen.getByText("Double-tap to edit text")).toBeInTheDocument();

            // 카드 툴바는 색상·레이어·삭제만 표시 (텍스트/블록 서식 숨김)
            expect(screen.getByRole("button", { name: "Memo color" })).toBeInTheDocument();
            expect(screen.getByRole("button", { name: "Delete memo" })).toBeInTheDocument();
            expect(screen.queryByRole("button", { name: "Text formatting" })).toBeNull();
            expect(screen.queryByRole("button", { name: "Block formatting" })).toBeNull();

            // 더블클릭 시 텍스트 편집 모드 진입 요청
            fireEvent.doubleClick(screen.getByText("Double-tap to edit text"));
            expect(onEditing).toHaveBeenCalledOnce();
        });

        it("editing 상태에서는 셀렉트 테두리가 사라지고 드래그·리사이즈를 비활성화하며 텍스트 편집기를 연다", () => {
            const { container } = renderMemo("editing", { content: "" });
            const rnd = screen.getByTestId("mock-rnd");
            expect(rnd).not.toHaveClass("card-selected");
            expect(rnd).toHaveAttribute("data-card-mode", "editing");
            expect(rnd).toHaveAttribute("data-card-draggable", "false");
            expect(rnd).toHaveAttribute("data-editing", "true");
            expect(rnd).toHaveAttribute("data-disable-dragging", "true");
            expect(rnd).toHaveAttribute("data-enable-resizing", "false");
            expect(container.querySelector(".memo-drag-handle")).toBeNull();
            expect(screen.queryByText("Double-tap to edit text")).toBeNull();
            expect(screen.getByLabelText("Mock memo editor")).toBeInTheDocument();
            expect(screen.getByRole("button", { name: "Text formatting" })).toBeInTheDocument();
            expect(screen.getByRole("button", { name: "Block formatting" })).toBeInTheDocument();
        });

        it("투명한 메모는 글이 없을 때만 회색 점선으로 자리를 보여 준다", () => {
            const frame = (container: HTMLElement) => container.querySelector(".memo-editor-content")?.parentElement;

            const empty = renderMemo("idle", { color: "transparent", content: "" });
            expect(frame(empty.container)).toHaveClass("outline-dashed");
            expect(frame(empty.container)).not.toHaveClass("shadow-md");
            empty.unmount();

            const written = renderMemo("idle", { color: "transparent", content: "<p>Label</p>" });
            expect(frame(written.container)).not.toHaveClass("outline-dashed");
            expect(frame(written.container)).not.toHaveClass("shadow-md");
            written.unmount();

            const colored = renderMemo("idle", { content: "" });
            expect(frame(colored.container)).not.toHaveClass("outline-dashed");
            expect(frame(colored.container)).toHaveClass("shadow-md");
        });
    });

    describe("TableCard", () => {
        const table = {
            id: 10,
            boardId: 1,
            x: 80,
            y: 80,
            z: 2,
            width: 360,
            height: 180,
            source: {
                columns: [{ id: "c1", name: "Col" }],
                rows: [{ id: "r1", cells: { c1: "Val" } }],
            },
        };

        it("selected에서는 셀렉트 테두리와 전체 이동·리사이즈를 켜고, editing에서는 테두리를 없애고 표 편집을 연다", () => {
            const onSelect = vi.fn();
            const onEditing = vi.fn();
            const common = {
                table,
                zoom: 1,
                onSelect,
                onEditing,
                onEditingClear: vi.fn(),
                onInsert: vi.fn(),
                onUpdate: vi.fn(),
                onDelete: vi.fn(),
                onBringToFront: vi.fn(),
                onSendToBack: vi.fn(),
            };

            const { container, rerender } = render(<TableCard {...common} mode="idle" />);
            fireEvent.click(screen.getByTestId("mock-table-grid"));
            expect(onSelect).toHaveBeenCalledOnce();
            expect(container.querySelector(".table-drag-handle")).toBeNull();

            rerender(<TableCard {...common} mode="selected" />);
            const rndSelected = screen.getByTestId("mock-rnd");
            expect(rndSelected).toHaveClass("card-selected");
            expect(rndSelected).toHaveAttribute("data-disable-dragging", "false");
            expect(rndSelected).toHaveAttribute("data-enable-resizing", "true");
            expect(screen.getByTestId("mock-table-grid")).toHaveAttribute("data-grid-editing", "false");
            expect(container.querySelector(".table-drag-handle")).toBeNull();
            fireEvent.doubleClick(screen.getByTestId("mock-table-grid"));
            expect(onEditing).toHaveBeenCalledOnce();

            rerender(<TableCard {...common} mode="editing" />);
            const rndEditing = screen.getByTestId("mock-rnd");
            expect(rndEditing).not.toHaveClass("card-selected");
            expect(rndEditing).toHaveAttribute("data-disable-dragging", "true");
            expect(rndEditing).toHaveAttribute("data-enable-resizing", "false");
            expect(screen.getByTestId("mock-table-grid")).toHaveAttribute("data-grid-editing", "true");
            expect(container.querySelector(".table-drag-handle")).toBeNull();
        });
    });

    describe("ImageCard", () => {
        const image = {
            imageId: 20,
            boardId: 1,
            url: "https://example.com/photo.png",
            data: null,
            mimeType: null,
            label: "Photo",
            x: 80,
            y: 80,
            z: 3,
            width: 300,
            height: 200,
        };

        it("1회 클릭 시 selected에 진입하고 2회 클릭해도 selected 상태를 그대로 유지한다", () => {
            const onSelect = vi.fn();
            const common = {
                image,
                zoom: 1,
                onSelect,
                onEditingClear: vi.fn(),
                onUpdate: vi.fn(),
                onDelete: vi.fn(),
                onBringToFront: vi.fn(),
                onSendToBack: vi.fn(),
            };
            const { rerender } = render(<ImageCard {...common} mode="idle" />);
            fireEvent.click(screen.getByAltText("Photo"));
            expect(onSelect).toHaveBeenCalledOnce();

            rerender(<ImageCard {...common} mode="selected" />);
            const rnd = screen.getByTestId("mock-rnd");
            expect(rnd).toHaveClass("card-selected");
            expect(rnd).toHaveAttribute("data-card-mode", "selected");
            expect(rnd).toHaveAttribute("data-disable-dragging", "false");
            expect(rnd).toHaveAttribute("data-enable-resizing", "true");

            // 더블클릭해도 추가 편집 모드로 전환되지 않고 selected 유지
            fireEvent.doubleClick(screen.getByAltText("Photo"));
            expect(onSelect).toHaveBeenCalledOnce();
            expect(rnd).toHaveAttribute("data-card-mode", "selected");
        });
    });

    describe("MermaidCard", () => {
        const mermaid = {
            id: 30,
            boardId: 1,
            source: "flowchart LR\nA-->B",
            x: 80,
            y: 80,
            z: 4,
            width: 480,
            height: 360,
        };

        it("selected에서는 코드창 없이 이동·리사이즈만 켜고, editing에서는 코드창과 함께 이동·리사이즈·테두리를 유지한다", () => {
            const onSelect = vi.fn();
            const onEditing = vi.fn();
            const common = {
                mermaid,
                zoom: 1,
                onSelect,
                onEditing,
                onEditingClear: vi.fn(),
                onInsert: vi.fn(),
                onUpdate: vi.fn(),
                onDelete: vi.fn(),
                onBringToFront: vi.fn(),
                onSendToBack: vi.fn(),
            };

            const { container, rerender } = render(<MermaidCard {...common} mode="idle" />);
            fireEvent.click(container.querySelector(".mermaid-card-diagram")!);
            expect(onSelect).toHaveBeenCalledOnce();
            expect(screen.queryByRole("region", { name: "Mermaid editor" })).toBeNull();

            rerender(<MermaidCard {...common} mode="selected" />);
            const rndSelected = screen.getByTestId("mock-rnd");
            expect(rndSelected).toHaveClass("card-selected");
            expect(rndSelected).toHaveAttribute("data-disable-dragging", "false");
            expect(rndSelected).toHaveAttribute("data-enable-resizing", "true");
            expect(rndSelected).toHaveAttribute("data-cancel", "");
            expect(screen.queryByRole("region", { name: "Mermaid editor" })).toBeNull();
            expect(container.querySelector(".mermaid-drag-handle")).toBeNull();

            fireEvent.doubleClick(container.querySelector(".mermaid-card-diagram")!);
            expect(onEditing).toHaveBeenCalledOnce();

            rerender(<MermaidCard {...common} mode="editing" />);
            const rndEditing = screen.getByTestId("mock-rnd");
            expect(rndEditing).toHaveClass("card-selected");
            expect(rndEditing).toHaveAttribute("data-disable-dragging", "false");
            expect(rndEditing).toHaveAttribute("data-enable-resizing", "true");
            expect(rndEditing.getAttribute("data-cancel")).toContain("g.node");
            expect(screen.getByRole("region", { name: "Mermaid editor" })).toBeInTheDocument();
            expect(container.querySelector(".mermaid-drag-handle")).toBeNull();
        });
    });

    describe("isMemoContentEmpty", () => {
        it("빈 HTML·공백 엔티티·일반 텍스트 및 긴 '<' 반복 입력을 선형 시간에 판별한다", () => {
            expect(isMemoContentEmpty("")).toBe(true);
            expect(isMemoContentEmpty("   \n\t ")).toBe(true);
            expect(isMemoContentEmpty("<p><br></p>")).toBe(true);
            expect(isMemoContentEmpty("<p>&nbsp;&#160;&#x00a0;\u200b</p>")).toBe(true);
            expect(isMemoContentEmpty("<p>Hello</p>")).toBe(false);
            expect(isMemoContentEmpty("<p>&lt;</p>")).toBe(false);
            expect(isMemoContentEmpty("<p>&#160abc;</p>")).toBe(false);
            expect(isMemoContentEmpty("<".repeat(100_000))).toBe(false);
        });
    });
});
