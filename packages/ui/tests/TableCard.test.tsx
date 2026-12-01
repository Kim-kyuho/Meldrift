import { fireEvent, render, screen } from "@testing-library/react";
import type { ReactNode } from "react";
import { describe, expect, it, vi } from "vitest";
import TableCard from "../src/features/table/TableCard";
import { getTableCardMinHeight } from "../src/features/table/table-layout";

vi.mock("react-rnd", () => ({
    Rnd: ({ children, minHeight, size }: { children: ReactNode; minHeight: number; size: { height: number } }) => (
        <div data-testid="table-card" style={{ minHeight, height: size.height }}>{children}</div>
    ),
}));

const table = {
    id: 1, boardId: 1, x: 0, y: 0, z: 1, width: 360, height: 180,
    source: {
        columns: [{ id: "name", name: "Name", width: 160 }],
        rows: [
            { id: "first", cells: { name: "First" } },
            { id: "second", cells: { name: "Second" } },
        ],
    },
};

const props = {
    zoom: 1, mode: "editing" as const,
    onEditing: vi.fn(), onEditingClear: vi.fn(), onInsert: vi.fn(), onUpdate: vi.fn(),
    onDelete: vi.fn(), onBringToFront: vi.fn(), onSendToBack: vi.fn(),
};

describe("테이블 카드 최소 높이", () => {
    it("툴바·머리글·행·테두리 높이를 모두 반영한다", () => {
        const rows = (count: number) => Array.from({ length: count }, (_, index) => ({ id: `row-${index}`, cells: {} }));

        expect(getTableCardMinHeight(rows(0))).toBe(128);
        expect(getTableCardMinHeight(rows(1))).toBe(131);
        expect(getTableCardMinHeight(rows(2))).toBe(168);
        expect(getTableCardMinHeight(rows(10))).toBe(464);
    });

    it("저장된 행 높이를 사용하되 최소 행 높이보다 줄이지 않는다", () => {
        expect(getTableCardMinHeight([
            { id: "tall", cells: {}, height: 100 },
            { id: "short", cells: {}, height: 10 },
        ])).toBe(49 + 40 + 5 + 100 + 37);
    });

    it("저장된 행 높이가 더 크면 카드를 확장한다", () => {
        const tallTable = {
            ...table,
            source: {
                ...table.source,
                rows: [{ ...table.source.rows[0], height: 120 }, table.source.rows[1]],
            },
        };

        render(<TableCard {...props} table={tallTable} />);
        expect(screen.getByTestId("table-card")).toHaveStyle({ minHeight: "251px", height: "251px" });
    });

    it("행을 추가하면 리사이즈 최소 높이를 갱신하고 카드를 확장한다", () => {
        render(<TableCard {...props} table={table} />);
        expect(screen.getByTestId("table-card")).toHaveStyle({ minHeight: "168px", height: "180px" });

        fireEvent.click(screen.getByRole("button", { name: /Row$/ }));
        expect(screen.getByTestId("table-card")).toHaveStyle({ minHeight: "205px", height: "205px" });

        fireEvent.click(screen.getAllByLabelText("Select row")[0]);
        fireEvent.click(screen.getByRole("button", { name: "Delete selected rows" }));
        expect(screen.getByTestId("table-card")).toHaveStyle({ minHeight: "168px" });
    });

    it("최소 크기보다 작은 저장 카드를 열면 모든 행에 맞춘다", () => {
        render(<TableCard {...props} table={{ ...table, height: 128 }} />);
        expect(screen.getByTestId("table-card")).toHaveStyle({ minHeight: "168px", height: "168px" });
    });
});

describe("터치 환경 테이블 셀 드래그 선택", () => {
    const dispatchPointer = (
        target: EventTarget,
        type: string,
        init: { pointerId?: number; pointerType?: string; clientX?: number; clientY?: number } = {},
    ) => {
        const event = new MouseEvent(type, {
            bubbles: true,
            cancelable: true,
            clientX: init.clientX ?? 0,
            clientY: init.clientY ?? 0,
        });
        Object.defineProperty(event, "pointerId", { value: init.pointerId ?? 1 });
        Object.defineProperty(event, "pointerType", { value: init.pointerType ?? "touch" });
        target.dispatchEvent(event);
        return event;
    };

    const multiColumnTable = {
        ...table,
        source: {
            columns: [
                { id: "name", name: "Name", width: 140 },
                { id: "role", name: "Role", width: 140 },
            ],
            rows: [
                { id: "first", cells: { name: "A1", role: "B1" } },
                { id: "second", cells: { name: "A2", role: "B2" } },
            ],
        },
    };

    it("터치 드래그로 여러 셀을 범위 선택하고 touchmove 스크롤과 뒤따르는 click을 막는다", () => {
        const { container } = render(<TableCard {...props} table={multiColumnTable} />);
        const cells = Array.from(container.querySelectorAll<HTMLTableCellElement>("td.meldrift-table-cell"));
        expect(cells).toHaveLength(4);
        const [a1, , , b2] = cells;
        const scroller = container.querySelector<HTMLElement>(".meldrift-table-scroll")!;

        let hoveredElement: Element | null = a1;
        Object.defineProperty(document, "elementFromPoint", {
            configurable: true,
            value: () => hoveredElement,
        });

        try {
            dispatchPointer(a1, "pointerdown", { pointerId: 7, pointerType: "touch", clientX: 10, clientY: 10 });

            const touchMove = new Event("touchmove", { bubbles: true, cancelable: true });
            Object.defineProperty(touchMove, "touches", { value: [{ clientX: 140, clientY: 60 }] });
            scroller.dispatchEvent(touchMove);
            expect(touchMove.defaultPrevented).toBe(true);

            hoveredElement = b2;
            dispatchPointer(document, "pointermove", { pointerId: 7, pointerType: "touch", clientX: 140, clientY: 60 });
            dispatchPointer(document, "pointerup", { pointerId: 7, pointerType: "touch", clientX: 140, clientY: 60 });

            // 드래그 직후 합성 click이 발생해도 범위 선택이 단일 셀로 축소되지 않아야 한다.
            const trailingClick = new MouseEvent("click", { bubbles: true, cancelable: true });
            b2.dispatchEvent(trailingClick);
            expect(trailingClick.defaultPrevented).toBe(true);

            const selected = container.querySelectorAll("td.meldrift-table-cell.is-selected");
            expect(selected).toHaveLength(4);
            expect(container.querySelector(".meldrift-table")).toHaveClass("has-range");
        } finally {
            Reflect.deleteProperty(document, "elementFromPoint");
        }
    });

    it("두 손가락 터치가 시작되면 셀 드래그 선택을 중단해 핀치 줌을 방해하지 않는다", () => {
        const { container } = render(<TableCard {...props} table={multiColumnTable} />);
        const [a1, b1] = Array.from(container.querySelectorAll<HTMLTableCellElement>("td.meldrift-table-cell"));
        const scroller = container.querySelector<HTMLElement>(".meldrift-table-scroll")!;

        Object.defineProperty(document, "elementFromPoint", {
            configurable: true,
            value: () => b1,
        });

        try {
            dispatchPointer(a1, "pointerdown", { pointerId: 1, pointerType: "touch", clientX: 10, clientY: 10 });

            const pinchMove = new Event("touchmove", { bubbles: true, cancelable: true });
            Object.defineProperty(pinchMove, "touches", {
                value: [
                    { clientX: 10, clientY: 10 },
                    { clientX: 100, clientY: 10 },
                ],
            });
            scroller.dispatchEvent(pinchMove);
            expect(pinchMove.defaultPrevented).toBe(false);

            dispatchPointer(document, "pointermove", { pointerId: 1, pointerType: "touch", clientX: 140, clientY: 10 });
            expect(container.querySelectorAll("td.meldrift-table-cell.is-selected")).toHaveLength(0);
        } finally {
            Reflect.deleteProperty(document, "elementFromPoint");
        }
    });

    it("단일 터치 탭은 첫 탭에 셀 선택, 두 번째 탭에 편집 진입을 유지한다", () => {
        const { container } = render(<TableCard {...props} table={multiColumnTable} />);
        const [a1] = Array.from(container.querySelectorAll<HTMLTableCellElement>("td.meldrift-table-cell"));

        dispatchPointer(a1, "pointerdown", { pointerId: 2, pointerType: "touch", clientX: 10, clientY: 10 });
        dispatchPointer(document, "pointerup", { pointerId: 2, pointerType: "touch", clientX: 10, clientY: 10 });
        fireEvent.click(a1);

        expect(a1).toHaveClass("is-active");
        expect(a1).not.toHaveClass("is-editing");

        dispatchPointer(a1, "pointerdown", { pointerId: 3, pointerType: "touch", clientX: 10, clientY: 10 });
        dispatchPointer(document, "pointerup", { pointerId: 3, pointerType: "touch", clientX: 10, clientY: 10 });
        fireEvent.click(a1);

        expect(a1).toHaveClass("is-editing");
    });
});
