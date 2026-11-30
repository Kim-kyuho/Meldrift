import { useEffect, useEffectEvent, useState, type TouchEvent as ReactTouchEvent } from "react";

type ExplorerTouchDragOptions = {
    canDrag: (id: string) => boolean;
    canDrop: (id: string, targetId: string) => boolean;
    onDrop: (id: string, targetId: string) => void;
};

type TouchOrigin = { id: string; x: number; y: number };

// 터치는 HTML5 끌기 이벤트를 내지 않아 길게 누르기로 직접 끌기를 시작한다.
const longPressMs = 400;
const moveTolerance = 8;

function dropTargetAt(x: number, y: number) {
    const element = document.elementFromPoint(x, y)?.closest<HTMLElement>("[data-drop-target]");
    return element?.dataset.dropTarget ?? null;
}

export function useExplorerTouchDrag({ canDrag, canDrop, onDrop }: ExplorerTouchDragOptions) {
    const [origin, setOrigin] = useState<TouchOrigin | null>(null);
    const [dragging, setDragging] = useState(false);
    const [targetId, setTargetId] = useState<string | null>(null);
    const allowDrop = useEffectEvent(canDrop);
    const drop = useEffectEvent(onDrop);

    useEffect(() => {
        if (!origin) {
            return;
        }

        const { id, x, y } = origin;
        let active = false;
        let target: string | null = null;
        const timer = window.setTimeout(() => {
            active = true;
            setDragging(true);
        }, longPressMs);

        const finish = () => {
            setOrigin(null);
            setDragging(false);
            setTargetId(null);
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
            event.preventDefault();
            const next = dropTargetAt(touch.clientX, touch.clientY);
            target = next !== null && allowDrop(id, next) ? next : null;
            setTargetId(target);
        };

        const handleEnd = (event: TouchEvent) => {
            if (active) {
                // 놓은 뒤 따라오는 click이 항목을 열지 않게 막는다.
                event.preventDefault();
                if (target !== null) {
                    drop(id, target);
                }
            }
            finish();
        };

        window.addEventListener("touchmove", handleMove, { passive: false });
        window.addEventListener("touchend", handleEnd);
        window.addEventListener("touchcancel", finish);

        return () => {
            window.clearTimeout(timer);
            window.removeEventListener("touchmove", handleMove);
            window.removeEventListener("touchend", handleEnd);
            window.removeEventListener("touchcancel", finish);
        };
    }, [origin]);

    function start(event: ReactTouchEvent<HTMLElement>, id: string) {
        const touch = event.touches[0];
        if (event.touches.length !== 1 || !canDrag(id)) {
            return;
        }

        setOrigin({ id, x: touch.clientX, y: touch.clientY });
    }

    return {
        pending: origin !== null,
        draggingId: dragging ? origin?.id : undefined,
        targetId,
        start,
    };
}
