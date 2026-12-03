"use client";

import { useEffect } from "react";

type BoardShortcut = "1" | "2" | "m" | "i" | "t" | "d" | "<" | ">";

type Options = {
    enabled: boolean;
    actions: Partial<Record<BoardShortcut, () => void>>;
};

const boardShortcuts: readonly string[] = ["1", "2", "m", "i", "t", "d", "<", ">"];
// `<`·`>`는 Shift + `,`·`.`로 입력하므로 Shift 조합을 허용한다.
const shiftShortcuts: readonly string[] = ["<", ">"];

const inputSelector = 'input, textarea, select, [contenteditable]:not([contenteditable="false"]), .cm-editor, [data-board-shortcuts="off"]';

function isInput(target: EventTarget | null) {
    return target instanceof Element && Boolean(target.closest(inputSelector));
}

function isBoardShortcut(key: string): key is BoardShortcut {
    return boardShortcuts.includes(key);
}

export function useBoardShortcuts({ enabled, actions }: Options) {
    useEffect(() => {
        if (!enabled) {
            return;
        }

        const handleKeyDown = (event: KeyboardEvent) => {
            if (event.defaultPrevented || event.repeat || event.isComposing || event.keyCode === 229 ||
                event.ctrlKey || event.metaKey || event.altKey ||
                isInput(event.target) || isInput(document.activeElement) ||
                document.querySelector('[aria-modal="true"], dialog[open]')) {
                return;
            }

            const key = event.key;
            if (!isBoardShortcut(key)) {
                return;
            }
            if (event.shiftKey && !shiftShortcuts.includes(key)) {
                return;
            }
            const action = actions[key];
            if (!action) {
                return;
            }

            event.preventDefault();
            action();
        };

        document.addEventListener("keydown", handleKeyDown);
        return () => document.removeEventListener("keydown", handleKeyDown);
    }, [enabled, actions]);
}
