import { describe, expect, it } from "vitest";
import { getShortcutKey } from "../src/shared/shortcut-key";

const keyDown = (init: KeyboardEventInit) => new KeyboardEvent("keydown", init);

describe("getShortcutKey", () => {
    it("영문 자판은 key를 그대로 써서 자판 배치를 따른다", () => {
        expect(getShortcutKey(keyDown({ key: "m", code: "KeyM" }))).toBe("m");
        // AZERTY의 m은 미국 자판의 ; 자리에 있다.
        expect(getShortcutKey(keyDown({ key: "m", code: "Semicolon" }))).toBe("m");
        expect(getShortcutKey(keyDown({ key: "<", code: "Comma", shiftKey: true }))).toBe("<");
    });

    it("한글·일본어 자판은 물리 키를 미국 자판 기준 글자로 바꾼다", () => {
        expect(getShortcutKey(keyDown({ key: "ㅡ", code: "KeyM" }))).toBe("m");
        expect(getShortcutKey(keyDown({ key: "も", code: "KeyM" }))).toBe("m");
        expect(getShortcutKey(keyDown({ key: "Process", code: "KeyT", keyCode: 229 }))).toBe("t");
        expect(getShortcutKey(keyDown({ key: "Process", code: "Digit1" }))).toBe("1");
        expect(getShortcutKey(keyDown({ key: "Process", code: "Comma", shiftKey: true }))).toBe("<");
        expect(getShortcutKey(keyDown({ key: "。", code: "Period", shiftKey: true }))).toBe(">");
        expect(getShortcutKey(keyDown({ key: "ㅔ", code: "KeyP", shiftKey: true }))).toBe("P");
    });

    it("이름 키와 바꿀 수 없는 물리 키는 key를 그대로 둔다", () => {
        expect(getShortcutKey(keyDown({ key: "Escape", code: "Escape" }))).toBe("Escape");
        expect(getShortcutKey(keyDown({ key: "Delete", code: "Delete" }))).toBe("Delete");
        expect(getShortcutKey(keyDown({ key: "Process", code: "Digit1", shiftKey: true }))).toBe("Process");
    });
});
