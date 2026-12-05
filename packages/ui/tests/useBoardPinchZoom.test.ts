import { act, renderHook, cleanup } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { useBoardPinchZoom } from "../src/features/viewport/useBoardPinchZoom";

describe("useBoardPinchZoom 동작", () => {
    let viewport: HTMLDivElement;
    let size: HTMLDivElement;
    let board: HTMLDivElement;
    let frames: Map<number, FrameRequestCallback>;

    beforeEach(() => {
        frames = new Map();
        let frameId = 0;
        vi.spyOn(window, "requestAnimationFrame").mockImplementation((callback) => {
            frames.set(++frameId, callback);
            return frameId;
        });
        vi.spyOn(window, "cancelAnimationFrame").mockImplementation((id) => {
            frames.delete(id);
        });
        viewport = document.createElement("div");
        size = document.createElement("div");
        board = document.createElement("div");
        size.className = "board-size-layer";
        board.className = "meldrift-board";
        viewport.style.overflow = "auto";
        viewport.scrollLeft = 500;
        viewport.scrollTop = 300;
        size.style.width = "3000px";
        size.style.height = "2250px";
        board.style.transform = "scale(0.75)";
        Object.defineProperties(board, {
            offsetWidth: { value: 4000 },
            offsetHeight: { value: 3000 },
        });
        viewport.append(size);
        size.append(board);
        document.body.append(viewport);
    });

    afterEach(() => {
        cleanup();
        viewport.remove();
        vi.restoreAllMocks();
    });

    const touch = (type: string, xs: number[]) => {
        const event = new Event(type, { bubbles: true, cancelable: true });
        Object.defineProperty(event, "touches", {
            value: xs.map((clientX) => ({ clientX, clientY: 100 })),
        });
        act(() => {
            viewport.dispatchEvent(event);
        });
        return event;
    };

    const flushFrame = () => act(() => {
        const callbacks = [...frames.values()];
        frames.clear();
        callbacks.forEach((callback) => callback(0));
    });

    const setup = (options: { minZoom?: number; maxZoom?: number } = {}) => {
        const setBoardZoom = vi.fn();
        const boardScrollRef = { current: viewport };
        const hook = renderHook(({ boardZoom, enabled }) => useBoardPinchZoom({
            ...options,
            boardScrollRef,
            boardZoom,
            setBoardZoom,
            enabled,
        }), { initialProps: { boardZoom: 0.75, enabled: true } });
        return { ...hook, setBoardZoom };
    };

    it("평행 이동·확대 중에는 스크롤과 배치 크기를 변경하지 않는다", () => {
        const { setBoardZoom } = setup();
        touch("touchstart", [100, 200]);
        touch("touchmove", [50, 250]);
        flushFrame();

        expect(board.style.transform).toBe("translate(-650px, -400px) scale(1.5)");
        expect(viewport.scrollLeft).toBe(500);
        expect(viewport.scrollTop).toBe(300);
        expect(size.style.width).toBe("3000px");
        expect(size.style.height).toBe("2250px");
        expect(viewport.style.overflow).toBe("hidden");
        expect(setBoardZoom).not.toHaveBeenCalled();

        touch("touchend", []);
        expect(board.style.transform).toBe("scale(1.5)");
        expect(size.style.width).toBe("6000px");
        expect(size.style.height).toBe("4500px");
        expect(viewport.scrollLeft).toBe(1150);
        expect(viewport.scrollTop).toBe(700);
        expect(viewport.style.overflow).toBe("auto");
        expect(setBoardZoom).toHaveBeenCalledExactlyOnceWith(1.5);
    });

    it("다음 프레임 전에 터치가 끝나도 최신 이동을 반영한다", () => {
        const { setBoardZoom } = setup();
        touch("touchstart", [100, 200]);
        touch("touchmove", [50, 250]);
        touch("touchend", [50]);

        expect(frames.size).toBe(0);
        expect(board.style.transform).toBe("scale(1.5)");
        expect(viewport.scrollLeft).toBe(1150);
        expect(setBoardZoom).toHaveBeenCalledExactlyOnceWith(1.5);
    });

    it("두 터치가 남아 있어도 취소 시 스크롤을 복원한다", () => {
        setup();
        touch("touchstart", [100, 200]);
        touch("touchmove", [50, 250]);
        touch("touchcancel", [50, 250]);

        expect(viewport.style.overflow).toBe("auto");
        expect(board.style.transform).toBe("scale(1.5)");
        expect(board.style.willChange).toBe("");
    });

    it("한 손가락 패닝에는 개입하지 않는다", () => {
        setup();
        const event = touch("touchstart", [100]);

        expect(event.defaultPrevented).toBe(false);
        expect(viewport.style.overflow).toBe("auto");
        expect(board.style.transform).toBe("scale(0.75)");
    });

    it("언마운트 시 임시 변환을 제거하고 스크롤을 복원한다", () => {
        const { unmount, setBoardZoom } = setup();
        touch("touchstart", [100, 200]);
        touch("touchmove", [50, 250]);
        flushFrame();
        unmount();

        expect(viewport.style.overflow).toBe("auto");
        expect(board.style.transform).toBe("scale(0.75)");
        expect(viewport.scrollLeft).toBe(500);
        expect(viewport.scrollTop).toBe(300);
        expect(setBoardZoom).not.toHaveBeenCalled();
    });

    it("이동을 한 프레임으로 합치고 핀치 중에는 스크롤 값을 쓰지 않는다", () => {
        const { setBoardZoom } = setup();
        const setLeft = vi.fn();
        const setTop = vi.fn();
        Object.defineProperties(viewport, {
            scrollLeft: { configurable: true, get: () => 500, set: setLeft },
            scrollTop: { configurable: true, get: () => 300, set: setTop },
        });
        touch("touchstart", [100, 200]);
        touch("touchmove", [75, 225]);
        touch("touchmove", [50, 250]);

        expect(frames.size).toBe(1);
        expect(board.style.transform).toBe("scale(0.75)");
        flushFrame();
        expect(board.style.transform).toBe("translate(-650px, -400px) scale(1.5)");
        expect(setLeft).not.toHaveBeenCalled();
        expect(setTop).not.toHaveBeenCalled();
        expect(setBoardZoom).not.toHaveBeenCalled();

        touch("touchend", []);
        expect(setLeft).toHaveBeenCalledExactlyOnceWith(1150);
        expect(setTop).toHaveBeenCalledExactlyOnceWith(700);
    });

    it("확정된 줌과 위치를 다음 핀치의 기준으로 사용한다", () => {
        const { rerender, setBoardZoom } = setup();
        touch("touchstart", [100, 200]);
        touch("touchmove", [50, 250]);
        touch("touchend", []);
        rerender({ boardZoom: 1.5, enabled: true });

        touch("touchstart", [50, 250]);
        touch("touchmove", [100, 200]);
        flushFrame();
        expect(board.style.transform).toBe("translate(650px, 400px) scale(0.75)");
        expect(viewport.scrollLeft).toBe(1150);
        expect(viewport.scrollTop).toBe(700);

        touch("touchend", []);
        expect(board.style.transform).toBe("scale(0.75)");
        expect(viewport.scrollLeft).toBe(500);
        expect(viewport.scrollTop).toBe(300);
        expect(size.style.width).toBe("3000px");
        expect(size.style.height).toBe("2250px");
        expect(setBoardZoom.mock.calls).toEqual([[1.5], [0.75]]);
    });

    it("관계없는 렌더링이 발생해도 진행 중인 제스처를 유지한다", () => {
        const { rerender } = setup();
        touch("touchstart", [100, 200]);
        touch("touchmove", [50, 250]);
        rerender({ boardZoom: 0.75, enabled: true });
        flushFrame();

        expect(board.style.transform).toBe("translate(-650px, -400px) scale(1.5)");
        expect(viewport.style.overflow).toBe("hidden");
        touch("touchend", []);
        expect(viewport.style.overflow).toBe("auto");
    });

    it("화면 원점이 아니라 뷰포트를 기준으로 기준점을 계산한다", () => {
        vi.spyOn(viewport, "getBoundingClientRect").mockReturnValue({
            x: 50, y: 25, left: 50, top: 25, right: 850, bottom: 625,
            width: 800, height: 600, toJSON: () => ({}),
        });
        setup();
        touch("touchstart", [100, 200]);
        touch("touchmove", [50, 250]);
        flushFrame();

        expect(board.style.transform).toBe("translate(-600px, -375px) scale(1.5)");
        touch("touchend", []);
        expect(viewport.scrollLeft).toBe(1100);
        expect(viewport.scrollTop).toBe(675);
    });

    it.each([
        { xs: [149, 151], zoom: 0.5 },
        { xs: [0, 300], zoom: 1.25 },
    ])("확정되는 줌 배율을 $zoom으로 제한한다", ({ xs, zoom }) => {
        const { setBoardZoom } = setup({ minZoom: 0.5, maxZoom: 1.25 });
        touch("touchstart", [100, 200]);
        touch("touchmove", xs);
        flushFrame();
        touch("touchend", []);

        expect(setBoardZoom).toHaveBeenCalledExactlyOnceWith(zoom);
        expect(board.style.transform).toBe(`scale(${zoom})`);
        expect(size.style.width).toBe(`${4000 * zoom}px`);
        expect(size.style.height).toBe(`${3000 * zoom}px`);
    });

    it("줌 배율을 1% 단위로 반올림한다", () => {
        const { setBoardZoom } = setup();
        touch("touchstart", [100, 200]);
        touch("touchmove", [100, 201]);
        touch("touchend", []);

        expect(setBoardZoom).toHaveBeenCalledExactlyOnceWith(0.76);
        expect(board.style.transform).toBe("scale(0.76)");
    });

    it("이동 없이 끝나면 CSS가 제어하는 overflow를 복원한다", () => {
        viewport.style.overflow = "";
        const { setBoardZoom } = setup();
        touch("touchstart", [100, 200]);
        expect(viewport.style.overflow).toBe("hidden");
        touch("touchend", []);

        expect(viewport.style.overflow).toBe("");
        expect(board.style.transform).toBe("scale(0.75)");
        expect(board.style.willChange).toBe("");
        expect(viewport.scrollLeft).toBe(500);
        expect(viewport.scrollTop).toBe(300);
        expect(setBoardZoom).not.toHaveBeenCalled();
    });

    it("비활성화 시 예약된 프레임을 취소하고 다시 활성화하면 제스처를 허용한다", () => {
        const { rerender, setBoardZoom } = setup();
        touch("touchstart", [100, 200]);
        touch("touchmove", [50, 250]);
        rerender({ boardZoom: 0.75, enabled: false });

        expect(frames.size).toBe(0);
        expect(viewport.style.overflow).toBe("auto");
        expect(board.style.transform).toBe("scale(0.75)");
        expect(touch("touchstart", [100, 200]).defaultPrevented).toBe(false);
        touch("touchmove", [50, 250]);
        expect(frames.size).toBe(0);
        expect(setBoardZoom).not.toHaveBeenCalled();

        rerender({ boardZoom: 0.75, enabled: true });
        touch("touchstart", [100, 200]);
        touch("touchmove", [50, 250]);
        touch("touchend", []);
        expect(setBoardZoom).toHaveBeenCalledExactlyOnceWith(1.5);
    });

    it("초기 터치 거리가 0이면 배율을 계산하지 않는다", () => {
        const { setBoardZoom } = setup();
        touch("touchstart", [150, 150]);
        touch("touchmove", [100, 200]);
        expect(frames.size).toBe(0);
        touch("touchend", []);

        expect(board.style.transform).toBe("scale(0.75)");
        expect(viewport.style.overflow).toBe("auto");
        expect(setBoardZoom).not.toHaveBeenCalled();
    });

    it("핀치 취소 후 한 손가락 이동을 가로채지 않는다", () => {
        setup();
        touch("touchstart", [100, 200]);
        touch("touchmove", [50, 250]);
        touch("touchcancel", []);

        expect(touch("touchstart", [100]).defaultPrevented).toBe(false);
        expect(touch("touchmove", [150]).defaultPrevented).toBe(false);
        expect(viewport.style.overflow).toBe("auto");
        expect(frames.size).toBe(0);
    });

    it("25% 축소 시 will-change를 강제하지 않고 음수 스크롤을 0으로 보정한다", () => {
        viewport.scrollLeft = 0;
        viewport.scrollTop = 0;
        const { setBoardZoom } = setup();

        touch("touchstart", [50, 350]);
        expect(board.style.willChange).toBe("");
        touch("touchmove", [150, 250]);
        flushFrame();
        expect(board.style.transform).toBe("translate(0px) scale(0.25)");

        touch("touchend", []);
        expect(setBoardZoom).toHaveBeenCalledExactlyOnceWith(0.25);
        expect(board.style.transform).toBe("scale(0.25)");
        expect(viewport.scrollLeft).toBe(0);
        expect(viewport.scrollTop).toBe(0);
    });

    const wheel = (init: WheelEventInit) => {
        const event = new WheelEvent("wheel", { bubbles: true, cancelable: true, ...init });
        act(() => {
            viewport.dispatchEvent(event);
        });
        return event;
    };

    const gesture = (type: string, values: { clientX?: number; clientY?: number; scale?: number }) => {
        const event = new Event(type, { bubbles: true, cancelable: true });
        Object.assign(event, { clientX: 0, clientY: 0, scale: 1, ...values });
        act(() => {
            viewport.dispatchEvent(event);
        });
        return event;
    };

    describe("트랙패드 핀치", () => {
        beforeEach(() => {
            vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] });
        });

        afterEach(() => {
            vi.useRealTimers();
        });

        it("ctrlKey wheel(Chrome·Edge·Firefox 핀치)로 커서 위치를 기준으로 확대하고, wheel이 멈추면 확정한다", () => {
            const { setBoardZoom } = setup();
            const event = wheel({ ctrlKey: true, deltaY: -10, clientX: 100, clientY: 100 });

            expect(event.defaultPrevented).toBe(true);
            expect(viewport.style.overflow).toBe("hidden");
            flushFrame();
            expect(board.style.transform).toBe("translate(-64px, -42.6667px) scale(0.83)");
            expect(setBoardZoom).not.toHaveBeenCalled();

            act(() => {
                vi.advanceTimersByTime(150);
            });
            expect(setBoardZoom).toHaveBeenCalledExactlyOnceWith(0.83);
            expect(board.style.transform).toBe("scale(0.83)");
            expect(size.style.width).toBe("3320px");
            expect(viewport.scrollLeft).toBe(564);
            expect(viewport.scrollTop).toBeCloseTo(342.67, 1);
            expect(viewport.style.overflow).toBe("auto");
        });

        it("이어지는 wheel 핀치는 한 번의 확대로 쌓고, 작은 이동량도 반올림에 묻히지 않는다", () => {
            const { setBoardZoom } = setup();
            for (let i = 0; i < 10; i++) {
                wheel({ ctrlKey: true, deltaY: 0.5, clientX: 100, clientY: 100 });
            }
            act(() => {
                vi.advanceTimersByTime(150);
            });

            // 0.75 × e^(-0.05) ≈ 0.713
            expect(setBoardZoom).toHaveBeenCalledExactlyOnceWith(0.71);
        });

        it("Ctrl + 마우스 휠 한 칸처럼 큰 이동량은 한 번에 10%만 바꾼다", () => {
            const { setBoardZoom } = setup();
            wheel({ ctrlKey: true, deltaY: -100, clientX: 100, clientY: 100 });
            act(() => {
                vi.advanceTimersByTime(150);
            });

            expect(setBoardZoom).toHaveBeenCalledExactlyOnceWith(0.83);
        });

        it("ctrlKey가 없는 wheel(두 손가락 이동)은 줌으로 처리하지 않는다", () => {
            const { setBoardZoom } = setup();
            const event = wheel({ deltaY: -10, clientX: 100, clientY: 100 });
            act(() => {
                vi.advanceTimersByTime(150);
            });

            expect(event.defaultPrevented).toBe(false);
            expect(viewport.style.overflow).toBe("auto");
            expect(setBoardZoom).not.toHaveBeenCalled();
        });

        it("Safari 트랙패드 핀치(gesture 이벤트)로 커서 위치를 기준으로 확대한다", () => {
            const { setBoardZoom } = setup();
            expect(gesture("gesturestart", { clientX: 150, clientY: 100 }).defaultPrevented).toBe(true);
            expect(gesture("gesturechange", { clientX: 150, clientY: 100, scale: 2 }).defaultPrevented).toBe(true);
            flushFrame();
            expect(board.style.transform).toBe("translate(-650px, -400px) scale(1.5)");

            gesture("gestureend", { clientX: 150, clientY: 100, scale: 2 });
            expect(setBoardZoom).toHaveBeenCalledExactlyOnceWith(1.5);
            expect(viewport.scrollLeft).toBe(1150);
            expect(viewport.scrollTop).toBe(700);
            expect(viewport.style.overflow).toBe("auto");
        });

        it("화면에 손가락이 있으면(iPhone·iPad) gesture 이벤트는 터치 핀치에 맡긴다", () => {
            const { setBoardZoom } = setup();
            touch("touchstart", [100]);
            const start = gesture("gesturestart", { clientX: 150, clientY: 100 });
            gesture("gesturechange", { clientX: 150, clientY: 100, scale: 2 });
            gesture("gestureend", { clientX: 150, clientY: 100, scale: 2 });

            expect(start.defaultPrevented).toBe(false);
            expect(frames.size).toBe(0);
            expect(setBoardZoom).not.toHaveBeenCalled();
        });
    });
});
