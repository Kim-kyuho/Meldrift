import { fireEvent, renderHook } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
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

    it("한글·일본어 자판에서도 같은 물리 키로 메모를 고른다", () => {
        const onNavigate = vi.fn(() => false);
        renderHook(() => useCardKeyboard({ enabled: true, onEscape: vi.fn(), onNavigate }));

        fireEvent.keyDown(document, { key: "Process", code: "Comma", shiftKey: true, keyCode: 229 });
        fireEvent.keyDown(document, { key: "。", code: "Period", shiftKey: true });
        expect(onNavigate.mock.calls).toEqual([["prev"], ["next"]]);
    });

    it("IME가 처리 중인 키(keyCode 229)는 입력 요소 안에서만 무시한다", () => {
        const onEscape = vi.fn();
        renderHook(() => useCardKeyboard({ enabled: true, onEscape }));
        const editor = document.createElement("div");
        editor.setAttribute("contenteditable", "true");
        document.body.append(editor);
        try {
            fireEvent.keyDown(editor, { key: "Escape", keyCode: 229 });
            expect(onEscape).not.toHaveBeenCalled();
            fireEvent.keyDown(document, { key: "Escape", keyCode: 229 });
            expect(onEscape).toHaveBeenCalledOnce();
        } finally {
            editor.remove();
        }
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

describe("useCardKeyboard 카드 삭제", () => {
    const macUserAgent = "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36";
    const windowsUserAgent = "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36";
    const useUserAgent = (userAgent: string) => vi.spyOn(window.navigator, "userAgent", "get").mockReturnValue(userAgent);

    afterEach(() => {
        vi.restoreAllMocks();
    });

    it("macOS는 Ctrl + D로 삭제하고 Delete와 Cmd + D는 무시한다", () => {
        useUserAgent(macUserAgent);
        const onDelete = vi.fn();
        renderHook(() => useCardKeyboard({ enabled: true, onEscape: vi.fn(), onDelete }));

        fireEvent.keyDown(document, { key: "Delete", code: "Delete" });
        fireEvent.keyDown(document, { key: "d", code: "KeyD", metaKey: true });
        expect(onDelete).not.toHaveBeenCalled();

        expect(fireEvent.keyDown(document, { key: "d", code: "KeyD", ctrlKey: true })).toBe(false);
        expect(onDelete).toHaveBeenCalledOnce();
    });

    it("macOS는 한글 입력 중에도 같은 물리 키의 Ctrl + D로 삭제한다", () => {
        useUserAgent(macUserAgent);
        const onDelete = vi.fn();
        renderHook(() => useCardKeyboard({ enabled: true, onEscape: vi.fn(), onDelete }));

        fireEvent.keyDown(document, { key: "ㅇ", code: "KeyD", ctrlKey: true });
        expect(onDelete).toHaveBeenCalledOnce();
    });

    it("Windows·Linux는 Delete로 삭제하고 Ctrl + D는 무시한다", () => {
        useUserAgent(windowsUserAgent);
        const onDelete = vi.fn();
        renderHook(() => useCardKeyboard({ enabled: true, onEscape: vi.fn(), onDelete }));

        fireEvent.keyDown(document, { key: "d", code: "KeyD", ctrlKey: true });
        expect(onDelete).not.toHaveBeenCalled();

        expect(fireEvent.keyDown(document, { key: "Delete", code: "Delete" })).toBe(false);
        expect(onDelete).toHaveBeenCalledOnce();
    });

    it.each([{ shiftKey: true }, { altKey: true }, { ctrlKey: true }, { repeat: true }])("Delete에 다른 수정키·반복 입력이 붙으면 무시한다: %j", (flags) => {
        useUserAgent(windowsUserAgent);
        const onDelete = vi.fn();
        renderHook(() => useCardKeyboard({ enabled: true, onEscape: vi.fn(), onDelete }));

        fireEvent.keyDown(document, { key: "Delete", code: "Delete", ...flags });
        expect(onDelete).not.toHaveBeenCalled();
    });

    it("편집 중이라 onDelete가 없거나 입력 요소 안에서 누르면 무시한다", () => {
        useUserAgent(windowsUserAgent);
        const { rerender } = renderHook(({ onDelete }) => useCardKeyboard({ enabled: true, onEscape: vi.fn(), onDelete }), {
            initialProps: { onDelete: undefined as (() => void) | undefined },
        });
        expect(fireEvent.keyDown(document, { key: "Delete", code: "Delete" })).toBe(true);

        const onDelete = vi.fn();
        rerender({ onDelete });
        const input = document.createElement("input");
        document.body.append(input);
        try {
            fireEvent.keyDown(input, { key: "Delete", code: "Delete" });
            expect(onDelete).not.toHaveBeenCalled();
        } finally {
            input.remove();
        }
    });
});
