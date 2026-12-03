import { useEffect, useEffectEvent } from "react";

const TEXT_INPUT_SELECTOR = "input, textarea, select, [contenteditable='true']";
const EDITABLE_TARGET_SELECTOR = `button, ${TEXT_INPUT_SELECTOR}`;

export type NavigationDirection = "prev" | "next";

type UseCardKeyboardOptions = {
    enabled: boolean;
    onEscape: () => void;
    onEnter?: () => void;
    /** `<`·`>`로 이전·다음 메모를 고른다. 다른 메모로 넘어갔으면 `true`를 돌려준다. */
    onNavigate?: (direction: NavigationDirection) => boolean;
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

/**
 * 활성 카드의 Escape(편집 종료·선택 해제), Enter(콘텐츠 편집 시작), `<`·`>`(이전·다음 메모 선택) 단축키.
 */
export function useCardKeyboard({ enabled, onEscape, onEnter, onNavigate, escapeIgnoreSelector }: UseCardKeyboardOptions) {
    const handleKeyDown = useEffectEvent((event: KeyboardEvent) => {
        if (event.defaultPrevented || event.isComposing || event.keyCode === 229) {
            return;
        }
        if (document.querySelector('[aria-modal="true"], dialog[open]')) {
            return;
        }
        const target = event.target instanceof Element ? event.target : null;

        if (event.key === "Escape") {
            if (escapeIgnoreSelector && target?.closest(escapeIgnoreSelector)) {
                return;
            }
            event.preventDefault();
            onEscape();
            return;
        }

        const direction = getNavigationDirection(event.key);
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
