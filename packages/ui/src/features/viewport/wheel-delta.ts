const wheelLineHeight = 16;

/** 줄·페이지 단위로 들어오는 wheel 이동량(Firefox 마우스 휠 등)을 픽셀로 바꾼다. */
export function getWheelDelta(event: WheelEvent, element: HTMLElement) {
    if (event.deltaMode === WheelEvent.DOM_DELTA_LINE) {
        return { x: event.deltaX * wheelLineHeight, y: event.deltaY * wheelLineHeight };
    }
    if (event.deltaMode === WheelEvent.DOM_DELTA_PAGE) {
        return { x: event.deltaX * element.clientWidth, y: event.deltaY * element.clientHeight };
    }
    return { x: event.deltaX, y: event.deltaY };
}
