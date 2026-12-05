import { RefObject, useEffect, useRef } from "react";
import { getWheelDelta } from "./wheel-delta";

/** 핀치를 일으킨 입력. 터치 두 손가락, 트랙패드 핀치(ctrlKey wheel), Safari 트랙패드 핀치(gesture 이벤트). */
type PinchSource = "touch" | "wheel" | "gesture";

type PinchState = {
    source: PinchSource;
    distance: number;
    zoom: number;
    /** wheel 핀치가 쌓아 가는 반올림 전 배율. 1% 반올림에 작은 이동량이 묻히지 않게 따로 둔다. */
    rawZoom: number;
    offsetX: number;
    offsetY: number;
    scrollLeft: number;
    scrollTop: number;
    boardWidth: number;
    boardHeight: number;
};

type PendingPinchFrame = {
    zoom: number;
    scrollLeft: number;
    scrollTop: number;
};

type UseBoardPinchZoomOptions = {
    boardScrollRef: RefObject<HTMLDivElement | null>;
    boardZoom: number;
    setBoardZoom: (zoom: number) => void;
    minZoom?: number;
    maxZoom?: number;
    enabled?: boolean;
};

/** Safari의 GestureEvent. 표준 DOM 타입에 없어 쓰는 필드만 적는다. */
type SafariGestureEvent = Event & {
    scale: number;
    clientX: number;
    clientY: number;
};

// wheel 핀치는 끝을 알리는 이벤트가 없으므로 이 시간 동안 다음 wheel이 없으면 끝난 것으로 본다.
const wheelPinchEndDelay = 150;
const wheelZoomSpeed = 0.01;
// Ctrl + 마우스 휠 한 칸(100px)이 트랙패드 핀치보다 훨씬 크게 들어오므로 한 번에 바뀌는 양을 제한한다.
const maxWheelZoomDelta = 10;

const touchDistance = (touches: TouchList) =>
    Math.hypot(
        touches[0].clientX - touches[1].clientX,
        touches[0].clientY - touches[1].clientY,
    );

const touchMidpoint = (touches: TouchList) => ({
    clientX: (touches[0].clientX + touches[1].clientX) / 2,
    clientY: (touches[0].clientY + touches[1].clientY) / 2,
});

export function useBoardPinchZoom({
    boardScrollRef,
    boardZoom,
    setBoardZoom,
    minZoom = 0.25,
    maxZoom = 2,
    enabled = true,
}: UseBoardPinchZoomOptions) {
    const pinchRef = useRef<PinchState | null>(null);
    const pendingFrameRef = useRef<PendingPinchFrame | null>(null);
    const animationFrameRef = useRef<number | null>(null);
    const boardZoomRef = useRef(boardZoom);

    useEffect(() => {
        boardZoomRef.current = boardZoom;
    }, [boardZoom]);

    useEffect(() => {
        const boardScrollElement = boardScrollRef.current;

        if (!enabled || !boardScrollElement) {
            return;
        }

        const boardElement = boardScrollElement.querySelector<HTMLElement>(".meldrift-board");
        const boardSizeElement = boardScrollElement.querySelector<HTMLElement>(".board-size-layer");
        let previousOverflow: string | null = null;
        let wheelEndTimer: number | null = null;
        let activeTouchCount = 0;

        const clampZoom = (zoom: number) => Math.min(maxZoom, Math.max(minZoom, zoom));

        const clearWheelEndTimer = () => {
            if (wheelEndTimer !== null) {
                window.clearTimeout(wheelEndTimer);
                wheelEndTimer = null;
            }
        };

        const restoreOverflow = () => {
            if (previousOverflow !== null) {
                boardScrollElement.style.overflow = previousOverflow;
                previousOverflow = null;
            }
        };

        const applyPendingFrame = () => {
            animationFrameRef.current = null;

            const pending = pendingFrameRef.current;
            const pinch = pinchRef.current;
            if (!pending || !pinch || !boardElement) {
                return;
            }

            const translateX = pinch.scrollLeft - pending.scrollLeft;
            const translateY = pinch.scrollTop - pending.scrollTop;
            boardElement.style.transform =
                `translate(${translateX}px, ${translateY}px) scale(${pending.zoom})`;
        };

        const beginPinch = (source: PinchSource, clientX: number, clientY: number, distance = 0) => {
            if (!boardElement || !boardSizeElement) {
                return null;
            }

            previousOverflow = boardScrollElement.style.overflow;
            boardScrollElement.style.overflow = "hidden";

            const rect = boardScrollElement.getBoundingClientRect();
            const pinch: PinchState = {
                source,
                distance,
                zoom: boardZoomRef.current,
                rawZoom: boardZoomRef.current,
                offsetX: clientX - rect.left,
                offsetY: clientY - rect.top,
                scrollLeft: boardScrollElement.scrollLeft,
                scrollTop: boardScrollElement.scrollTop,
                boardWidth: boardElement.offsetWidth,
                boardHeight: boardElement.offsetHeight,
            };
            pinchRef.current = pinch;
            pendingFrameRef.current = null;
            return pinch;
        };

        // 시작할 때의 기준점(두 손가락 가운데·커서)이 화면의 같은 자리에 남도록 배율과 스크롤을 정하고, 다음 프레임에 한 번만 그린다.
        const schedulePinchZoom = (pinch: PinchState, rawZoom: number) => {
            const nextZoom = clampZoom(Math.round(rawZoom * 100) / 100);
            const boardX = (pinch.scrollLeft + pinch.offsetX) / pinch.zoom;
            const boardY = (pinch.scrollTop + pinch.offsetY) / pinch.zoom;
            const maxScrollLeft = Math.max(0, pinch.boardWidth * nextZoom - boardScrollElement.clientWidth);
            const maxScrollTop = Math.max(0, pinch.boardHeight * nextZoom - boardScrollElement.clientHeight);

            pendingFrameRef.current = {
                zoom: nextZoom,
                scrollLeft: Math.min(maxScrollLeft, Math.max(0, boardX * nextZoom - pinch.offsetX)),
                scrollTop: Math.min(maxScrollTop, Math.max(0, boardY * nextZoom - pinch.offsetY)),
            };

            if (animationFrameRef.current === null) {
                animationFrameRef.current = window.requestAnimationFrame(applyPendingFrame);
            }
        };

        const endPinch = () => {
            clearWheelEndTimer();

            const pinch = pinchRef.current;
            if (!pinch) {
                return;
            }

            if (animationFrameRef.current !== null) {
                window.cancelAnimationFrame(animationFrameRef.current);
                animationFrameRef.current = null;
            }

            const pending = pendingFrameRef.current;
            const finalZoom = pending?.zoom ?? pinch.zoom;

            if (boardSizeElement) {
                boardSizeElement.style.width = `${pinch.boardWidth * finalZoom}px`;
                boardSizeElement.style.height = `${pinch.boardHeight * finalZoom}px`;
            }
            if (boardElement) {
                boardElement.style.transform = `scale(${finalZoom})`;
                boardElement.style.willChange = "";
            }
            boardScrollElement.scrollLeft = pending?.scrollLeft ?? pinch.scrollLeft;
            boardScrollElement.scrollTop = pending?.scrollTop ?? pinch.scrollTop;
            restoreOverflow();

            pinchRef.current = null;
            pendingFrameRef.current = null;

            if (finalZoom !== boardZoomRef.current) {
                boardZoomRef.current = finalZoom;
                setBoardZoom(finalZoom);
            }
        };

        const handleTouchStart = (event: TouchEvent) => {
            activeTouchCount = event.touches.length;

            if (event.touches.length !== 2) {
                endPinch();
                return;
            }
            if (!boardElement || !boardSizeElement || pinchRef.current) {
                return;
            }

            if (event.cancelable) {
                event.preventDefault();
            }
            const midpoint = touchMidpoint(event.touches);
            beginPinch("touch", midpoint.clientX, midpoint.clientY, touchDistance(event.touches));
        };

        const handleTouchMove = (event: TouchEvent) => {
            const pinch = pinchRef.current;

            if (!pinch || pinch.source !== "touch" || event.touches.length !== 2 || pinch.distance === 0) {
                return;
            }

            event.preventDefault();
            schedulePinchZoom(pinch, pinch.zoom * (touchDistance(event.touches) / pinch.distance));
        };

        const handleTouchEnd = (event: TouchEvent) => {
            activeTouchCount = event.touches.length;

            if (event.touches.length < 2) {
                endPinch();
            }
        };

        const handleTouchCancel = () => {
            activeTouchCount = 0;
            endPinch();
        };

        // 트랙패드 핀치(Chrome·Edge·Firefox)와 Ctrl + 마우스 휠은 ctrlKey가 붙은 wheel로 들어온다.
        // 막지 않으면 브라우저가 화면 전체를 확대한다.
        const handleWheel = (event: WheelEvent) => {
            if (!event.ctrlKey) {
                return;
            }
            event.preventDefault();

            const pinch = pinchRef.current ?? beginPinch("wheel", event.clientX, event.clientY);
            if (!pinch || pinch.source !== "wheel") {
                return;
            }

            const deltaY = Math.min(
                maxWheelZoomDelta,
                Math.max(-maxWheelZoomDelta, getWheelDelta(event, boardScrollElement).y),
            );
            pinch.rawZoom = clampZoom(pinch.rawZoom * Math.exp(-deltaY * wheelZoomSpeed));
            schedulePinchZoom(pinch, pinch.rawZoom);

            clearWheelEndTimer();
            wheelEndTimer = window.setTimeout(endPinch, wheelPinchEndDelay);
        };

        // Safari의 트랙패드 핀치는 wheel 대신 gesture 이벤트로 들어온다.
        // iPhone·iPad의 두 손가락 핀치도 gesture 이벤트를 함께 보내므로, 화면에 손가락이 있으면 터치 핀치에 맡긴다.
        const handleGestureStart = (event: Event) => {
            if (activeTouchCount > 0 || pinchRef.current) {
                return;
            }
            event.preventDefault();
            const gesture = event as SafariGestureEvent;
            beginPinch("gesture", gesture.clientX, gesture.clientY);
        };

        const handleGestureChange = (event: Event) => {
            const pinch = pinchRef.current;
            if (!pinch || pinch.source !== "gesture") {
                return;
            }
            event.preventDefault();
            schedulePinchZoom(pinch, pinch.zoom * (event as SafariGestureEvent).scale);
        };

        const handleGestureEnd = (event: Event) => {
            if (pinchRef.current?.source !== "gesture") {
                return;
            }
            event.preventDefault();
            endPinch();
        };

        boardScrollElement.addEventListener("touchstart", handleTouchStart, { passive: false });
        boardScrollElement.addEventListener("touchmove", handleTouchMove, { passive: false });
        boardScrollElement.addEventListener("touchend", handleTouchEnd);
        boardScrollElement.addEventListener("touchcancel", handleTouchCancel);
        boardScrollElement.addEventListener("wheel", handleWheel, { passive: false });
        boardScrollElement.addEventListener("gesturestart", handleGestureStart);
        boardScrollElement.addEventListener("gesturechange", handleGestureChange);
        boardScrollElement.addEventListener("gestureend", handleGestureEnd);

        return () => {
            clearWheelEndTimer();

            if (animationFrameRef.current !== null) {
                window.cancelAnimationFrame(animationFrameRef.current);
                animationFrameRef.current = null;
            }

            pendingFrameRef.current = null;

            if (boardElement) {
                if (pinchRef.current) {
                    boardElement.style.transform = `scale(${boardZoomRef.current})`;
                    boardScrollElement.scrollLeft = pinchRef.current.scrollLeft;
                    boardScrollElement.scrollTop = pinchRef.current.scrollTop;
                }
                boardElement.style.willChange = "";
            }
            pinchRef.current = null;
            restoreOverflow();

            boardScrollElement.removeEventListener("touchstart", handleTouchStart);
            boardScrollElement.removeEventListener("touchmove", handleTouchMove);
            boardScrollElement.removeEventListener("touchend", handleTouchEnd);
            boardScrollElement.removeEventListener("touchcancel", handleTouchCancel);
            boardScrollElement.removeEventListener("wheel", handleWheel);
            boardScrollElement.removeEventListener("gesturestart", handleGestureStart);
            boardScrollElement.removeEventListener("gesturechange", handleGestureChange);
            boardScrollElement.removeEventListener("gestureend", handleGestureEnd);
        };
    }, [boardScrollRef, enabled, maxZoom, minZoom, setBoardZoom]);
}
