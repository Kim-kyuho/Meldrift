import { useEffect, useEffectEvent } from "react";
import { isApplePlatform } from "./platform";
import { getShortcutKey } from "./shortcut-key";

const TEXT_INPUT_SELECTOR = "input, textarea, select, [contenteditable='true']";
const EDITABLE_TARGET_SELECTOR = `button, ${TEXT_INPUT_SELECTOR}`;

export type NavigationDirection = "prev" | "next";

type UseCardKeyboardOptions = {
    enabled: boolean;
    onEscape: () => void;
    onEnter?: () => void;
    /** `<`·`>`로 이전·다음 메모를 고른다. 다른 메모로 넘어갔으면 `true`를 돌려준다. */
    onNavigate?: (direction: NavigationDirection) => boolean;
    /** 선택한 카드를 지우는 단축키(macOS `Ctrl + D`, 그 밖의 OS `Delete`). */
    onDelete?: () => void;
    /** 이 선택자 안에서 누른 Escape는 카드가 아닌 내부 편집기가 먼저 처리한다. */
    escapeIgnoreSelector?: string;
};

function getNavigationDirection(key: string): NavigationDirection | null {
    if (key === "<") {
        return "prev";
    }
    if (key === ">") {
        return "next";
    }
    return null;
}

function isDeleteCardKey(event: KeyboardEvent): boolean {
    if (event.metaKey || event.altKey || event.shiftKey) {
        return false;
    }
    if (isApplePlatform(navigator.userAgent)) {
        return event.ctrlKey && getShortcutKey(event) === "d";
    }
    return !event.ctrlKey && event.key === "Delete";
}

/**
 * 활성 카드의 Escape(편집 종료·선택 해제), Enter(콘텐츠 편집 시작), `<`·`>`(이전·다음 메모 선택),
 * 삭제(macOS `Ctrl + D`, 그 밖의 OS `Delete`) 단축키.
 */
export function useCardKeyboard({ enabled, onEscape, onEnter, onNavigate, onDelete, escapeIgnoreSelector }: UseCardKeyboardOptions) {
    const handleKeyDown = useEffectEvent((event: KeyboardEvent) => {
        if (event.defaultPrevented || event.isComposing) {
            return;
        }
        if (document.querySelector('[aria-modal="true"], dialog[open]')) {
            return;
        }
        const target = event.target instanceof Element ? event.target : null;
        // IME가 처리 중인 키(keyCode 229)는 입력 요소 안에서만 무시한다.
        // 입력 요소 밖에서는 글자 조합이 일어나지 않으므로 한글·일본어 자판의 키도 단축키로 판정한다.
        if (event.keyCode === 229 && target?.closest(TEXT_INPUT_SELECTOR)) {
            return;
        }

        if (event.key === "Escape") {
            if (escapeIgnoreSelector && target?.closest(escapeIgnoreSelector)) {
                return;
            }
            event.preventDefault();
            onEscape();
            return;
        }

        const direction = getNavigationDirection(getShortcutKey(event));
        if (direction) {
            if (!onNavigate || event.repeat || event.metaKey || event.ctrlKey || event.altKey) {
                return;
            }
            if (target?.closest(TEXT_INPUT_SELECTOR)) {
                return;
            }
            event.preventDefault();
            // 다른 메모로 넘어가면 Escape를 누른 것처럼 이 카드를 저장하고 선택을 푼다.
            if (onNavigate(direction)) {
                onEscape();
            }
            return;
        }

        if (onDelete && isDeleteCardKey(event)) {
            if (event.repeat || target?.closest(TEXT_INPUT_SELECTOR)) {
                return;
            }
            event.preventDefault();
            onDelete();
            return;
        }

        if (!onEnter || event.key !== "Enter" || event.metaKey || event.ctrlKey || event.altKey || event.shiftKey) {
            return;
        }
        if (target?.closest(EDITABLE_TARGET_SELECTOR)) {
            return;
        }
        event.preventDefault();
        onEnter();
    });

    useEffect(() => {
        if (!enabled) {
            return;
        }
        const listener = (event: KeyboardEvent) => handleKeyDown(event);
        document.addEventListener("keydown", listener);
        return () => document.removeEventListener("keydown", listener);
    }, [enabled]);
}
