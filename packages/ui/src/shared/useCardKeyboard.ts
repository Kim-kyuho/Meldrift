import { useEffect, useEffectEvent } from "react";

const EDITABLE_TARGET_SELECTOR = "button, input, textarea, select, [contenteditable='true']";

type UseCardKeyboardOptions = {
    enabled: boolean;
    onEscape: () => void;
    onEnter?: () => void;
    /** 이 선택자 안에서 누른 Escape는 카드가 아닌 내부 편집기가 먼저 처리한다. */
    escapeIgnoreSelector?: string;
};

/**
 * 활성 카드의 Escape(편집 종료·선택 해제)와 Enter(콘텐츠 편집 시작) 단축키.
 */
export function useCardKeyboard({ enabled, onEscape, onEnter, escapeIgnoreSelector }: UseCardKeyboardOptions) {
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
