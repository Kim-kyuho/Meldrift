import { fireEvent, renderHook } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import { useHelpShortcut } from "../src/features/guide/useHelpShortcut";

describe("useHelpShortcut", () => {
    it.each([
        { key: "P", code: "KeyP", metaKey: true, shiftKey: true },
        { key: "P", code: "KeyP", ctrlKey: true, shiftKey: true },
        { key: "ㅔ", code: "KeyP", metaKey: true, shiftKey: true },
        { key: "Process", code: "KeyP", ctrlKey: true, shiftKey: true, keyCode: 229 },
    ])("영문·한글·일본어 자판 모두 Ctrl/⌘ + Shift + P로 Help를 연다: %j", (init) => {
        const onOpenHelp = vi.fn();
        renderHook(() => useHelpShortcut({ onOpenHelp }));

        expect(fireEvent.keyDown(document, init)).toBe(false);
        expect(onOpenHelp).toHaveBeenCalledOnce();
    });

    it("Shift 없이 누르거나 다른 키면 열지 않는다", () => {
        const onOpenHelp = vi.fn();
        renderHook(() => useHelpShortcut({ onOpenHelp }));

        fireEvent.keyDown(document, { key: "p", code: "KeyP", metaKey: true });
        fireEvent.keyDown(document, { key: "ㅐ", code: "KeyO", metaKey: true, shiftKey: true });
        expect(onOpenHelp).not.toHaveBeenCalled();
    });
});
