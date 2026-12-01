import { act, cleanup, render, screen } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { useExplorerTouchDrag } from "../src/features/explorer/useExplorerTouchDrag";

function Harness({
    onDrop,
    onSelect,
}: {
    onDrop: (id: string, targetId: string) => void;
    onSelect?: (id: string) => void;
}) {
    const drag = useExplorerTouchDrag({
        canDrag: (id) => id !== "locked",
        canDrop: (_id, targetId) => targetId === "folder",
        onDrop,
    });
    const handleClick = (id: string) => () => {
        if (drag.shouldSuppressClick()) {
            return;
        }
        onSelect?.(id);
    };
    return <>
        <button data-drop-target="doc" draggable onTouchStart={(event) => drag.start(event, "doc")} onClick={handleClick("doc")}>doc</button>
        <button data-drop-target="grip" draggable onTouchStart={(event) => drag.start(event, "grip", true)} onClick={handleClick("grip")}>grip</button>
        <button data-drop-target="locked" onTouchStart={(event) => drag.start(event, "locked")} onClick={handleClick("locked")}>locked</button>
        <button data-drop-target="folder" onClick={handleClick("folder")}>folder</button>
        <button data-drop-target="other" onClick={handleClick("other")}>other</button>
        <output>{`${drag.draggingId ?? ""}|${drag.targetId ?? ""}`}</output>
    </>;
}

describe("useExplorerTouchDrag 동작", () => {
    let pointTarget: string;

    beforeEach(() => {
        vi.useFakeTimers();
        pointTarget = "doc";
        Object.defineProperty(document, "elementFromPoint", {
            configurable: true,
            value: () => screen.getByText(pointTarget),
        });
    });

    afterEach(() => {
        cleanup();
        vi.useRealTimers();
        Reflect.deleteProperty(document, "elementFromPoint");
    });

    const touch = (target: EventTarget, type: string, points: [number, number][]) => {
        const event = new Event(type, { bubbles: true, cancelable: true });
        Object.defineProperty(event, "touches", {
            value: points.map(([clientX, clientY]) => ({ clientX, clientY })),
        });
        act(() => {
            target.dispatchEvent(event);
        });
        return event;
    };

    const dragState = () => screen.getByRole("status").textContent;

    const setup = () => {
        const onDrop = vi.fn();
        render(<Harness onDrop={onDrop} />);
        return onDrop;
    };

    it("길게 누른 뒤 놓을 수 있는 폴더에 놓으면 이동하고 스크롤과 click을 막는다", () => {
        const onDrop = setup();
        touch(screen.getByText("doc"), "touchstart", [[10, 10]]);
        act(() => vi.advanceTimersByTime(400));
        expect(dragState()).toBe("doc|");

        pointTarget = "folder";
        const move = touch(window, "touchmove", [[10, 60]]);
        expect(move.defaultPrevented).toBe(true);
        expect(dragState()).toBe("doc|folder");

        const end = touch(window, "touchend", []);
        expect(end.defaultPrevented).toBe(true);
        expect(onDrop).toHaveBeenCalledWith("doc", "folder");
        expect(dragState()).toBe("|");
    });

    it("길게 누르기 전에 움직이면 스크롤로 보고 끌지 않는다", () => {
        const onDrop = setup();
        touch(screen.getByText("doc"), "touchstart", [[10, 10]]);
        act(() => vi.advanceTimersByTime(100));
        const move = touch(window, "touchmove", [[10, 30]]);
        act(() => vi.advanceTimersByTime(400));

        expect(move.defaultPrevented).toBe(false);
        expect(dragState()).toBe("|");
        touch(window, "touchend", []);
        expect(onDrop).not.toHaveBeenCalled();
    });

    it("놓을 수 없는 대상과 끌 수 없는 항목은 이동하지 않는다", () => {
        const onDrop = setup();
        touch(screen.getByText("doc"), "touchstart", [[10, 10]]);
        act(() => vi.advanceTimersByTime(400));
        pointTarget = "other";
        touch(window, "touchmove", [[10, 60]]);
        expect(dragState()).toBe("doc|");
        touch(window, "touchend", []);

        touch(screen.getByText("locked"), "touchstart", [[10, 10]]);
        act(() => vi.advanceTimersByTime(400));
        expect(dragState()).toBe("|");
        expect(onDrop).not.toHaveBeenCalled();
    });

    it("터치 시작 시 네이티브 HTML5 draggable을 잠시 끄고, 즉시 핸들 끌기와 contextmenu 차단이 동작한다", () => {
        const onDrop = setup();
        const grip = screen.getByText("grip") as HTMLButtonElement;
        expect(grip.draggable).toBe(true);

        touch(grip, "touchstart", [[10, 10]]);
        expect(grip.draggable).toBe(false);
        expect(dragState()).toBe("grip|");

        const menuEvent = new MouseEvent("contextmenu", { bubbles: true, cancelable: true });
        act(() => {
            window.dispatchEvent(menuEvent);
        });
        expect(menuEvent.defaultPrevented).toBe(true);

        pointTarget = "folder";
        const move = touch(window, "touchmove", [[10, 60]]);
        expect(move.defaultPrevented).toBe(true);
        expect(dragState()).toBe("grip|folder");

        touch(window, "touchend", []);
        expect(onDrop).toHaveBeenCalledWith("grip", "folder");
        expect(grip.draggable).toBe(true);
    });

    it("드롭 직후의 합성 click은 막지만, 새 포인터 입력으로 시작된 클릭은 정상 전달한다", () => {
        const onDrop = vi.fn();
        const onSelect = vi.fn();
        render(<Harness onDrop={onDrop} onSelect={onSelect} />);

        touch(screen.getByText("doc"), "touchstart", [[10, 10]]);
        act(() => vi.advanceTimersByTime(400));
        pointTarget = "folder";
        touch(window, "touchmove", [[10, 60]]);
        touch(window, "touchend", []);
        expect(onDrop).toHaveBeenCalledWith("doc", "folder");

        // pointerdown 없이 뒤따르는 합성 click은 차단된다.
        act(() => {
            screen.getByText("doc").dispatchEvent(new MouseEvent("click", { bubbles: true, cancelable: true }));
        });
        expect(onSelect).not.toHaveBeenCalled();

        // 다시 드롭한 직후 350ms 이내라도 새 pointerdown으로 시작한 클릭은 허용된다.
        touch(screen.getByText("doc"), "touchstart", [[10, 10]]);
        act(() => vi.advanceTimersByTime(400));
        touch(window, "touchmove", [[10, 60]]);
        touch(window, "touchend", []);

        act(() => {
            vi.advanceTimersByTime(50);
            screen.getByText("doc").dispatchEvent(new Event("pointerdown", { bubbles: true }));
            screen.getByText("doc").dispatchEvent(new MouseEvent("click", { bubbles: true, cancelable: true }));
        });
        expect(onSelect).toHaveBeenCalledWith("doc");
    });
});
