"use client";

import { useEffect, useRef } from "react";
import { createTable, TABLE_HEADER_ROW_ID, type CellRef, type Table } from "@meldrift/table-engine";
import type { TableSource } from "@meldrift/core/table-card";

type TableGridProps = {
    source: TableSource;
    isEditing: boolean;
    onChange: (source: TableSource) => void;
};

const CELL_SELECTOR = "td.meldrift-table-cell, th.meldrift-table-column";
const NON_CELL_CONTROL_SELECTOR =
    "input, button, .meldrift-table-editor, .meldrift-table-grip, .meldrift-table-column-resize, .meldrift-table-row-resize";
const TOUCH_DRAG_THRESHOLD = 6;

const sameCell = (a: CellRef, b: CellRef) => a.rowId === b.rowId && a.columnId === b.columnId;

const cellElementAt = (target: EventTarget | null): HTMLTableCellElement | null => {
    const element = target instanceof Element ? target : null;
    if (!element || element.closest(NON_CELL_CONTROL_SELECTOR)) {
        return null;
    }
    const cell = element.closest<HTMLTableCellElement>(CELL_SELECTOR);
    if (!cell || cell.classList.contains("is-editing")) {
        return null;
    }
    return cell;
};

const cellRefOf = (cell: HTMLTableCellElement): CellRef | null => {
    const columnId = cell.dataset.columnId;
    if (!columnId) {
        return null;
    }
    if (cell.tagName === "TH") {
        return { rowId: TABLE_HEADER_ROW_ID, columnId };
    }
    const rowId = cell.parentElement?.dataset.rowId;
    return rowId ? { rowId, columnId } : null;
};

/**
 * `@meldrift/table-engine`은 터치 포인터를 스크롤용으로 남겨두고 셀 드래그 선택을 건너뛴다.
 * 편집 중인 표에서 손가락 드래그가 보드 패닝으로 새지 않고 셀 범위 선택으로 동작하도록 보완한다.
 */
function attachTouchCellSelection(table: Table): () => void {
    const root = table.element;
    const scroller = root.querySelector<HTMLElement>(".meldrift-table-scroll");
    const grid = root.querySelector<HTMLTableElement>(".meldrift-table-grid");
    const thead = grid?.querySelector<HTMLElement>("thead");
    if (!scroller || !grid) {
        return () => {};
    }

    const doc = root.ownerDocument;
    const view = doc.defaultView ?? window;
    let drag: {
        pointerId: number;
        anchor: CellRef;
        startX: number;
        startY: number;
        dragging: boolean;
    } | null = null;
    let suppressClickTimer: number | null = null;
    let suppressClickHandler: ((event: MouseEvent) => void) | null = null;

    const clearSuppressClick = () => {
        if (suppressClickTimer !== null) {
            view.clearTimeout(suppressClickTimer);
            suppressClickTimer = null;
        }
        if (suppressClickHandler) {
            scroller.removeEventListener("click", suppressClickHandler, true);
            suppressClickHandler = null;
        }
    };

    const suppressNextClick = () => {
        clearSuppressClick();
        const stop = (event: MouseEvent) => {
            event.preventDefault();
            event.stopPropagation();
            clearSuppressClick();
        };
        suppressClickHandler = stop;
        scroller.addEventListener("click", stop, { capture: true, once: true });
        suppressClickTimer = view.setTimeout(clearSuppressClick, 400);
    };

    const autoScroll = (clientX: number, clientY: number) => {
        const box = scroller.getBoundingClientRect();
        const headerHeight = thead?.getBoundingClientRect().height ?? 0;
        const edge = 24;
        if (clientY < box.top + headerHeight + edge) {
            scroller.scrollTop -= 8;
        } else if (clientY > box.bottom - edge) {
            scroller.scrollTop += 8;
        }
        if (clientX < box.left + edge) {
            scroller.scrollLeft -= 8;
        } else if (clientX > box.right - edge) {
            scroller.scrollLeft += 8;
        }
    };

    const cellAtPoint = (clientX: number, clientY: number, clampToGrid: boolean): CellRef | null => {
        let hit = doc.elementFromPoint(clientX, clientY)?.closest<HTMLTableCellElement>(CELL_SELECTOR) ?? null;
        if ((!hit || !grid.contains(hit)) && clampToGrid) {
            const rect = grid.getBoundingClientRect();
            if (rect.width > 2 && rect.height > 2) {
                const clampedX = Math.min(rect.right - 1, Math.max(rect.left + 1, clientX));
                const clampedY = Math.min(rect.bottom - 1, Math.max(rect.top + 1, clientY));
                hit = doc.elementFromPoint(clampedX, clampedY)?.closest<HTMLTableCellElement>(CELL_SELECTOR) ?? null;
            }
        }
        if (!hit || !grid.contains(hit)) {
            return null;
        }
        return cellRefOf(hit);
    };

    const stopTracking = () => {
        doc.removeEventListener("pointermove", onPointerMove);
        doc.removeEventListener("pointerup", onPointerUp);
        doc.removeEventListener("pointercancel", onPointerCancel);
        drag = null;
    };

    const onPointerMove = (event: PointerEvent) => {
        if (!drag || event.pointerId !== drag.pointerId) {
            return;
        }
        if (!table.isEditable()) {
            stopTracking();
            return;
        }

        const movedEnough = Math.hypot(event.clientX - drag.startX, event.clientY - drag.startY) >= TOUCH_DRAG_THRESHOLD;
        const overCell = cellAtPoint(event.clientX, event.clientY, drag.dragging || movedEnough);

        if (!drag.dragging) {
            if (!overCell || sameCell(overCell, drag.anchor)) {
                return;
            }
            drag.dragging = true;
            try {
                scroller.setPointerCapture(drag.pointerId);
            } catch {
                // 포인터 캡처가 불가능한 환경에서도 document 리스너로 드래그를 이어간다.
            }
        }

        if (overCell) {
            table.model.select(drag.anchor, overCell);
        }
        autoScroll(event.clientX, event.clientY);
    };

    const onPointerUp = (event: PointerEvent) => {
        if (!drag || event.pointerId !== drag.pointerId) {
            return;
        }
        const wasDragging = drag.dragging;
        stopTracking();
        if (wasDragging) {
            // 드래그 직후 뒤따르는 합성 click이 범위 선택을 단일 셀로 되돌리지 않게 막는다.
            suppressNextClick();
            root.querySelector<HTMLElement>(".meldrift-table-editor")?.focus({ preventScroll: true });
        }
    };

    const onPointerCancel = (event: PointerEvent) => {
        if (!drag || event.pointerId !== drag.pointerId) {
            return;
        }
        stopTracking();
    };

    const onPointerDown = (event: PointerEvent) => {
        clearSuppressClick();
        if (!table.isEditable() || event.pointerType !== "touch") {
            return;
        }
        // 두 손가락 핀치 등 멀티터치가 시작되면 셀 드래그를 중단한다.
        if (drag && drag.pointerId !== event.pointerId) {
            stopTracking();
            return;
        }
        const cellElement = cellElementAt(event.target);
        const anchor = cellElement ? cellRefOf(cellElement) : null;
        if (!anchor) {
            return;
        }

        drag = {
            pointerId: event.pointerId,
            anchor,
            startX: event.clientX,
            startY: event.clientY,
            dragging: false,
        };
        doc.addEventListener("pointermove", onPointerMove);
        doc.addEventListener("pointerup", onPointerUp);
        doc.addEventListener("pointercancel", onPointerCancel);
    };

    const onTouchMove = (event: TouchEvent) => {
        if (!drag) {
            return;
        }
        if (event.touches.length > 1) {
            stopTracking();
            return;
        }
        if (event.cancelable) {
            event.preventDefault();
        }
    };

    scroller.addEventListener("pointerdown", onPointerDown);
    scroller.addEventListener("touchmove", onTouchMove, { passive: false });

    return () => {
        stopTracking();
        clearSuppressClick();
        scroller.removeEventListener("pointerdown", onPointerDown);
        scroller.removeEventListener("touchmove", onTouchMove);
    };
}

export default function TableGrid({ source, isEditing, onChange }: TableGridProps) {
    const containerRef = useRef<HTMLDivElement>(null);
    const tableRef = useRef<Table | null>(null);
    const sourceRef = useRef(source);
    const isEditingRef = useRef(isEditing);
    const onChangeRef = useRef(onChange);

    useEffect(() => {
        onChangeRef.current = onChange;
    }, [onChange]);

    useEffect(() => {
        const container = containerRef.current;
        if (!container) {
            return;
        }

        const table = createTable(container, {
            source: sourceRef.current,
            editable: isEditingRef.current,
            markdown: true,
            onChange: (nextSource) => {
                sourceRef.current = nextSource;
                onChangeRef.current(nextSource);
            },
        });
        tableRef.current = table;
        const detachTouchCellSelection = attachTouchCellSelection(table);

        // 셀을 편집하거나 선택한 상태의 Esc는 입력한 값을 남긴 채 셀 선택만 푼다.
        // 선택한 셀이 없을 때의 Esc는 카드로 넘어가 메모처럼 선택 모드, 선택 해제가 된다.
        const handleEscape = (event: KeyboardEvent) => {
            if (event.key !== "Escape" || event.isComposing || event.keyCode === 229 || !table.model.getSelection()) {
                return;
            }
            event.preventDefault();
            event.stopPropagation();
            table.model.clearSelection();
        };
        container.addEventListener("keydown", handleEscape, true);

        return () => {
            container.removeEventListener("keydown", handleEscape, true);
            detachTouchCellSelection();
            table.destroy();
            tableRef.current = null;
        };
    }, []);

    useEffect(() => {
        isEditingRef.current = isEditing;
        tableRef.current?.setEditable(isEditing);
    }, [isEditing]);

    // 엔진이 알린 값과 같은 객체면 엔진이 무시하므로, 밖에서 바뀐 값만 다시 들어간다.
    useEffect(() => {
        sourceRef.current = source;
        tableRef.current?.setSource(source);
    }, [source]);

    return <div ref={containerRef} className="h-full" />;
}
