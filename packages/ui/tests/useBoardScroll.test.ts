import { act, cleanup, renderHook } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { useBoardScroll } from "../src/features/viewport/useBoardScroll";

describe("useBoardScroll 두 손가락·휠 패닝", () => {
    let viewport: HTMLDivElement;
    let card: HTMLDivElement;

    beforeEach(() => {
        viewport = document.createElement("div");
        card = document.createElement("div");
        viewport.append(card);
        document.body.append(viewport);
        viewport.scrollLeft = 500;
        viewport.scrollTop = 300;
        renderHook(() => useBoardScroll({ cardEditing: false, boardScrollRef: { current: viewport } }));
    });

    afterEach(() => {
        cleanup();
        viewport.remove();
    });

    const wheel = (target: Element, init: WheelEventInit) => {
        const event = new WheelEvent("wheel", { bubbles: true, cancelable: true, ...init });
        act(() => {
            target.dispatchEvent(event);
        });
        return event;
    };

    it("보드와 선택하지 않은 카드 위에서 이동량만큼 보드를 옮긴다", () => {
        expect(wheel(viewport, { deltaX: 40, deltaY: 60 }).defaultPrevented).toBe(true);
        expect(viewport.scrollLeft).toBe(540);
        expect(viewport.scrollTop).toBe(360);

        card.setAttribute("data-card-active", "false");
        wheel(card, { deltaX: -40, deltaY: -60 });
        expect(viewport.scrollLeft).toBe(500);
        expect(viewport.scrollTop).toBe(300);
    });

    it.each([
        ["선택한 카드", "data-card-active"],
        ["편집 중인 카드", "data-editing"],
    ])("%s 안에서는 카드 내용이 먼저 스크롤하도록 브라우저에 맡긴다", (_label, attribute) => {
        card.setAttribute(attribute, "true");
        const event = wheel(card, { deltaY: 60 });

        expect(event.defaultPrevented).toBe(false);
        expect(viewport.scrollTop).toBe(300);
    });

    it("ctrlKey가 붙은 wheel(트랙패드 핀치)은 줌 훅에 맡긴다", () => {
        const event = wheel(viewport, { deltaY: 60, ctrlKey: true });

        expect(event.defaultPrevented).toBe(false);
        expect(viewport.scrollTop).toBe(300);
    });

    it("Shift + 마우스 휠의 세로 이동량은 가로 이동으로 바꾼다", () => {
        wheel(viewport, { deltaY: 100, shiftKey: true });

        expect(viewport.scrollLeft).toBe(600);
        expect(viewport.scrollTop).toBe(300);
    });

    it("줄 단위 wheel(Firefox 마우스 휠)은 픽셀로 바꿔 옮긴다", () => {
        wheel(viewport, { deltaY: 3, deltaMode: WheelEvent.DOM_DELTA_LINE });

        expect(viewport.scrollTop).toBe(348);
    });
});

describe("useBoardScroll 기기별 wheel 처리", () => {
    afterEach(() => {
        cleanup();
        Reflect.deleteProperty(navigator, "maxTouchPoints");
        Reflect.deleteProperty(window, "GestureEvent");
    });

    const wheelOn = ({ maxTouchPoints, gestureEvents }: { maxTouchPoints: number; gestureEvents: boolean }) => {
        Object.defineProperty(navigator, "maxTouchPoints", { value: maxTouchPoints, configurable: true });
        if (gestureEvents) {
            Object.defineProperty(window, "GestureEvent", { value: class {}, configurable: true });
        }
        const viewport = document.createElement("div");
        document.body.append(viewport);
        renderHook(() => useBoardScroll({ cardEditing: false, boardScrollRef: { current: viewport } }));
        const event = new WheelEvent("wheel", { bubbles: true, cancelable: true, deltaY: 60 });
        act(() => {
            viewport.dispatchEvent(event);
        });
        viewport.remove();
        return { prevented: event.defaultPrevented, scrollTop: viewport.scrollTop };
    };

    it("iPadOS(터치 기기의 WebKit)에서는 wheel을 막지 않고 네이티브 스크롤에 맡긴다", () => {
        expect(wheelOn({ maxTouchPoints: 5, gestureEvents: true })).toEqual({ prevented: false, scrollTop: 0 });
    });

    it.each([
        ["macOS Safari", 0, true],
        ["터치스크린 Windows·Android", 10, false],
        ["터치 없는 데스크톱", 0, false],
    ])("%s에서는 지금처럼 직접 옮긴다", (_label, maxTouchPoints, gestureEvents) => {
        expect(wheelOn({ maxTouchPoints, gestureEvents })).toEqual({ prevented: true, scrollTop: 60 });
    });
});
