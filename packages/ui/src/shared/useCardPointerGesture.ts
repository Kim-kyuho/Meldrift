import {
    MouseEvent as ReactMouseEvent,
    PointerEvent as ReactPointerEvent,
    useCallback,
    useRef,
} from "react";
import type { DraggableData, RndDragEvent } from "react-rnd";
import type { CardInteractionMode } from "./card-interaction";

const TAP_MOVE_THRESHOLD = 8;
const DRAG_MOVE_THRESHOLD = 4;
const DOUBLE_TAP_MAX_MS = 320;
const DOUBLE_TAP_MIN_MS = 30;
const DOUBLE_TAP_MAX_DISTANCE = 24;

type UseCardPointerGestureOptions = {
    mode: CardInteractionMode;
    canEdit?: boolean;
    onSelect: () => void;
    onEdit?: () => void;
};

/**
 * 카드의 1회 클릭/탭(셀렉트)과 2회 클릭/더블탭(콘텐츠 편집)을
 * 보드 패닝·카드 드래그와 충돌 없이 구분하는 공통 포인터 제스처 훅.
 */
export function useCardPointerGesture({
    mode,
    canEdit = true,
    onSelect,
    onEdit,
}: UseCardPointerGestureOptions) {
    const pointerStartRef = useRef<{ pointerId: number; x: number; y: number } | null>(null);
    const movedRef = useRef(false);
    const suppressClickRef = useRef(false);
    const lastTouchTapRef = useRef<{ time: number; x: number; y: number } | null>(null);
    const dragOriginRef = useRef<{ x: number; y: number } | null>(null);

    const markDragged = useCallback(() => {
        movedRef.current = true;
        lastTouchTapRef.current = null;
    }, []);

    const handleDragStart = useCallback((_event: RndDragEvent, data: DraggableData) => {
        dragOriginRef.current = { x: data.x, y: data.y };
    }, []);

    // 카드를 실제로 옮겼다면 손을 뗀 뒤의 클릭·탭을 선택이나 편집으로 해석하지 않는다.
    const trackDrag = useCallback((data: DraggableData) => {
        const origin = dragOriginRef.current;
        if (origin && Math.hypot(data.x - origin.x, data.y - origin.y) >= DRAG_MOVE_THRESHOLD) {
            markDragged();
        }
    }, [markDragged]);

    const handlePointerDown = useCallback((event: ReactPointerEvent<HTMLElement>) => {
        if (event.pointerType === "mouse" && event.button !== 0) {
            return;
        }
        pointerStartRef.current = {
            pointerId: event.pointerId,
            x: event.clientX,
            y: event.clientY,
        };
        movedRef.current = false;
    }, []);

    const handlePointerMove = useCallback((event: ReactPointerEvent<HTMLElement>) => {
        const start = pointerStartRef.current;
        if (!start || start.pointerId !== event.pointerId || movedRef.current) {
            return;
        }
        if (Math.hypot(event.clientX - start.x, event.clientY - start.y) >= TAP_MOVE_THRESHOLD) {
            movedRef.current = true;
            lastTouchTapRef.current = null;
        }
    }, []);

    const handlePointerUp = useCallback((event: ReactPointerEvent<HTMLElement>) => {
        const start = pointerStartRef.current;
        const moved = movedRef.current
            || (start !== null
                && start.pointerId === event.pointerId
                && Math.hypot(event.clientX - start.x, event.clientY - start.y) >= TAP_MOVE_THRESHOLD);
        pointerStartRef.current = null;

        if (event.pointerType !== "touch") {
            return;
        }
        if (moved || document.documentElement.dataset.boardPanning === "true") {
            lastTouchTapRef.current = null;
            return;
        }

        const now = event.timeStamp;
        const prev = lastTouchTapRef.current;
        const isDoubleTap = prev !== null
            && now - prev.time > DOUBLE_TAP_MIN_MS
            && now - prev.time < DOUBLE_TAP_MAX_MS
            && Math.hypot(event.clientX - prev.x, event.clientY - prev.y) < DOUBLE_TAP_MAX_DISTANCE;

        if (isDoubleTap && onEdit) {
            lastTouchTapRef.current = null;
            suppressClickRef.current = true;
            event.preventDefault();
            onEdit();
            return;
        }

        lastTouchTapRef.current = { time: now, x: event.clientX, y: event.clientY };
        if (mode === "idle" && canEdit) {
            suppressClickRef.current = true;
            onSelect();
        }
    }, [canEdit, mode, onEdit, onSelect]);

    const handlePointerCancel = useCallback(() => {
        pointerStartRef.current = null;
        movedRef.current = false;
        lastTouchTapRef.current = null;
    }, []);

    const handleClick = useCallback((event: ReactMouseEvent<HTMLElement>) => {
        if (suppressClickRef.current) {
            suppressClickRef.current = false;
            return;
        }
        if (movedRef.current || document.documentElement.dataset.boardPanning === "true") {
            movedRef.current = false;
            return;
        }
        if (mode === "idle" && canEdit) {
            event.stopPropagation();
            onSelect();
        }
    }, [canEdit, mode, onSelect]);

    const handleDoubleClick = useCallback((event: ReactMouseEvent<HTMLElement>) => {
        if (movedRef.current || document.documentElement.dataset.boardPanning === "true") {
            movedRef.current = false;
            return;
        }
        if (onEdit) {
            event.stopPropagation();
            onEdit();
        }
    }, [onEdit]);

    return {
        markDragged,
        handleDragStart,
        trackDrag,
        pointerHandlers: {
            onPointerDown: handlePointerDown,
            onPointerMove: handlePointerMove,
            onPointerUp: handlePointerUp,
            onPointerCancel: handlePointerCancel,
            onClick: handleClick,
            onDoubleClick: handleDoubleClick,
        },
    };
}

export type CardPointerHandlers = ReturnType<typeof useCardPointerGesture>["pointerHandlers"];
