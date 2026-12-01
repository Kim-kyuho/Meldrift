import { useEffect, useEffectEvent, useRef, useState, type TouchEvent as ReactTouchEvent } from "react";

type ExplorerTouchDragOptions = {
    canDrag: (id: string) => boolean;
    canDrop: (id: string, targetId: string) => boolean;
    onDrop: (id: string, targetId: string) => void;
};

type TouchOrigin = {
    id: string;
    x: number;
    y: number;
    immediate: boolean;
    element: HTMLElement | null;
    wasDraggable: boolean;
};

export type TouchDragPoint = { x: number; y: number };

// 터치는 HTML5 끌기 이벤트를 내지 않고, iOS Safari에서는 draggable="true"가 길게 누르기 시
// 네이티브 드래그 리프트와 touchcancel을 유발하므로 터치 시작 시 잠시 비활성화한 뒤 직접 끌기를 처리한다.
const longPressMs = 300;
const moveTolerance = 8;

function dropTargetAt(x: number, y: number) {
    const element = document.elementFromPoint(x, y)?.closest<HTMLElement>("[data-drop-target]");
    return element?.dataset.dropTarget ?? null;
}

export function useExplorerTouchDrag({ canDrag, canDrop, onDrop }: ExplorerTouchDragOptions) {
    const [origin, setOrigin] = useState<TouchOrigin | null>(null);
    const [dragging, setDragging] = useState(false);
    const [targetId, setTargetId] = useState<string | null>(null);
    const [point, setPoint] = useState<TouchDragPoint | null>(null);
    const suppressClickUntilRef = useRef(0);
    const allowDrop = useEffectEvent(canDrop);
    const drop = useEffectEvent(onDrop);

    useEffect(() => {
        // touchend 뒤의 합성 click만 막고, 새 포인터·터치·키 입력이 시작되면 억제를 즉시 해제한다.
        const clearSuppression = () => {
            suppressClickUntilRef.current = 0;
        };
        window.addEventListener("pointerdown", clearSuppression, { capture: true, passive: true });
        window.addEventListener("touchstart", clearSuppression, { capture: true, passive: true });
        window.addEventListener("keydown", clearSuppression, { capture: true, passive: true });
        return () => {
            window.removeEventListener("pointerdown", clearSuppression, { capture: true });
            window.removeEventListener("touchstart", clearSuppression, { capture: true });
            window.removeEventListener("keydown", clearSuppression, { capture: true });
        };
    }, []);

    useEffect(() => {
        if (!origin) {
            return;
        }

        const { id, x, y, immediate, element, wasDraggable } = origin;
        let active = immediate;
        let target: string | null = null;
        let timer: number | undefined;

        if (!immediate) {
            timer = window.setTimeout(() => {
                active = true;
                setDragging(true);
                setPoint({ x, y });
                if (typeof navigator !== "undefined" && typeof navigator.vibrate === "function") {
                    navigator.vibrate(15);
                }
            }, longPressMs);
        }

        const restoreDraggable = () => {
            if (element && wasDraggable) {
                element.draggable = true;
            }
        };

        const finish = () => {
            restoreDraggable();
            setOrigin(null);
            setDragging(false);
            setTargetId(null);
            setPoint(null);
        };

        const handleContextMenu = (event: MouseEvent) => {
            event.preventDefault();
        };

        const handleSelectStart = (event: Event) => {
            if (active) {
                event.preventDefault();
            }
        };

        const handleMove = (event: TouchEvent) => {
            const touch = event.touches[0];
            if (!touch || event.touches.length > 1) {
                finish();
                return;
            }
            if (!active) {
                if (Math.hypot(touch.clientX - x, touch.clientY - y) > moveTolerance) {
                    finish();
                }
                return;
            }

            // 끄는 동안 목록이 스크롤되지 않게 막는다.
            if (event.cancelable) {
                event.preventDefault();
            }
            setPoint({ x: touch.clientX, y: touch.clientY });
            const next = dropTargetAt(touch.clientX, touch.clientY);
            target = next !== null && allowDrop(id, next) ? next : null;
            setTargetId(target);
        };

        const handleEnd = (event: TouchEvent) => {
            if (active) {
                // 놓은 뒤 따라오는 click이 항목을 열지 않게 막는다.
                if (event.cancelable) {
                    event.preventDefault();
                }
                suppressClickUntilRef.current = Date.now() + 350;
                if (target !== null) {
                    drop(id, target);
                }
            }
            finish();
        };

        window.addEventListener("touchmove", handleMove, { passive: false });
        window.addEventListener("touchend", handleEnd, { passive: false });
        window.addEventListener("touchcancel", finish);
        window.addEventListener("contextmenu", handleContextMenu, { capture: true });
        document.addEventListener("selectstart", handleSelectStart);

        return () => {
            if (timer !== undefined) {
                window.clearTimeout(timer);
            }
            restoreDraggable();
            window.removeEventListener("touchmove", handleMove);
            window.removeEventListener("touchend", handleEnd);
            window.removeEventListener("touchcancel", finish);
            window.removeEventListener("contextmenu", handleContextMenu, { capture: true });
            document.removeEventListener("selectstart", handleSelectStart);
        };
    }, [origin]);

    function start(event: ReactTouchEvent<HTMLElement>, id: string, immediate = false) {
        const touch = event.touches[0];
        if (event.touches.length !== 1 || !canDrag(id)) {
            return;
        }

        const element = event.currentTarget;
        const wasDraggable = element.draggable;
        if (wasDraggable) {
            // iOS/iPadOS Safari가 네이티브 HTML5 드래그로 가로채며 touchcancel을 내는 것을 동기적으로 차단한다.
            element.draggable = false;
        }

        if (immediate) {
            setDragging(true);
            setPoint({ x: touch.clientX, y: touch.clientY });
        }
        setOrigin({
            id,
            x: touch.clientX,
            y: touch.clientY,
            immediate,
            element,
            wasDraggable,
        });
    }

    function shouldSuppressClick() {
        if (Date.now() < suppressClickUntilRef.current) {
            suppressClickUntilRef.current = 0;
            return true;
        }
        return false;
    }

    return {
        pending: origin !== null,
        draggingId: dragging ? origin?.id : undefined,
        targetId,
        point: dragging ? point : null,
        start,
        shouldSuppressClick,
    };
}
