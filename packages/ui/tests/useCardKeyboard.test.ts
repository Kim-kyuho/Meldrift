import { fireEvent, renderHook } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import { useCardKeyboard } from "../src/shared/useCardKeyboard";

describe("useCardKeyboard 메모 이동", () => {
    it.each([["<", "prev"], [">", "next"]] as const)("%s 키로 %s 메모를 고르고, 넘어가면 Escape처럼 선택을 푼다", (key, direction) => {
        const onEscape = vi.fn();
        const onNavigate = vi.fn(() => true);
        renderHook(() => useCardKeyboard({ enabled: true, onEscape, onNavigate }));

        expect(fireEvent.keyDown(document, { key, shiftKey: true })).toBe(false);
        expect(onNavigate).toHaveBeenCalledWith(direction);
        expect(onEscape).toHaveBeenCalledOnce();
    });

    it("넘어갈 메모가 없으면 선택을 유지한다", () => {
        const onEscape = vi.fn();
        const onNavigate = vi.fn(() => false);
        renderHook(() => useCardKeyboard({ enabled: true, onEscape, onNavigate }));

        fireEvent.keyDown(document, { key: "<", shiftKey: true });
        expect(onNavigate).toHaveBeenCalledOnce();
        expect(onEscape).not.toHaveBeenCalled();
    });

    it.each([{ ctrlKey: true }, { metaKey: true }, { altKey: true }, { repeat: true }])("다른 수정키·반복 입력은 무시한다: %j", (flags) => {
        const onNavigate = vi.fn(() => true);
        renderHook(() => useCardKeyboard({ enabled: true, onEscape: vi.fn(), onNavigate }));

        fireEvent.keyDown(document, { key: ">", shiftKey: true, ...flags });
        expect(onNavigate).not.toHaveBeenCalled();
    });

    it("편집 중이라 onNavigate가 없거나 입력 요소 안에서 누르면 무시한다", () => {
        const onEscape = vi.fn();
        const { rerender } = renderHook(({ onNavigate }) => useCardKeyboard({ enabled: true, onEscape, onNavigate }), {
            initialProps: { onNavigate: undefined as ((direction: "prev" | "next") => boolean) | undefined },
        });
        expect(fireEvent.keyDown(document, { key: ">", shiftKey: true })).toBe(true);

        const onNavigate = vi.fn(() => true);
        rerender({ onNavigate });
        const editor = document.createElement("div");
        editor.setAttribute("contenteditable", "true");
        document.body.append(editor);
        try {
            fireEvent.keyDown(editor, { key: ">", shiftKey: true });
            expect(onNavigate).not.toHaveBeenCalled();
            expect(onEscape).not.toHaveBeenCalled();
        } finally {
            editor.remove();
        }
    });
});
