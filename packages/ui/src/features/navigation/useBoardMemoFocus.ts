import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { sortMemosByOrder } from "@meldrift/core/memo-order";
import type { NavigationDirection } from "../../shared/useCardKeyboard";

type FocusMemo = {
    id: number;
    sortOrder: number;
};

export function useBoardMemoFocus(memos: FocusMemo[]) {
    const [memoMessage, setMemoMessage] = useState("");
    const [focusedMemoId, setFocusedMemoId] = useState<number | null>(null);
    const initialMemoFocusRef = useRef(false);

    const sortedMemoIds = useMemo(
        () => sortMemosByOrder(memos).map((memo) => memo.id),
        [memos]
    );

    const focusMemoById = useCallback((memoId: number | null) => {
        setMemoMessage("");
        setFocusedMemoId(memoId);
        window.setTimeout(() => {
            document
                .querySelector(`.memo-rnd-${memoId}`)
                ?.scrollIntoView({
                    behavior: "smooth",
                    block: "center",
                    inline: "center",
                });
        }, 0);
    }, []);

    useEffect(() => {
        if (initialMemoFocusRef.current || sortedMemoIds.length === 0) {
            return;
        }

        initialMemoFocusRef.current = true;
        focusMemoById(sortedMemoIds[0]);
    }, [focusMemoById, sortedMemoIds]);

    const handleFocusPrevMemo = () => {
        if (sortedMemoIds.length === 0) {
            setMemoMessage("No memos exist.");
            return;
        }

        const currentIndex = focusedMemoId === null
            ? -1
            : sortedMemoIds.indexOf(focusedMemoId);

        if (currentIndex === -1) {
            focusMemoById(sortedMemoIds[0]);
            return;
        }

        const prevMemoId = currentIndex > 0
            ? sortedMemoIds[currentIndex - 1]
            : null;

        if (!prevMemoId) {
            setMemoMessage("Prev memo does not exist.");
            return;
        }

        focusMemoById(prevMemoId);
    };

    const handleFocusNextMemo = () => {
        if (sortedMemoIds.length === 0) {
            setMemoMessage("No memo exist.");
            return;
        }

        const currentIndex = focusedMemoId === null
            ? -1
            : sortedMemoIds.indexOf(focusedMemoId);

        if (currentIndex === -1) {
            focusMemoById(sortedMemoIds[0]);
            return;
        }

        const nextMemoId = currentIndex >= 0 && currentIndex < sortedMemoIds.length - 1
            ? sortedMemoIds[currentIndex + 1]
            : null;

        if (!nextMemoId) {
            setMemoMessage("Next memo does not exist.");
            return;
        }

        focusMemoById(nextMemoId);
    };

    // 기준 메모가 없으면 이전은 첫 메모, 다음은 마지막 메모로 간다. 이동한 메모 ID를 돌려준다.
    const focusAdjacentMemo = (memoId: number | null, direction: NavigationDirection): number | null => {
        if (sortedMemoIds.length === 0) {
            setMemoMessage("No memos exist.");
            return null;
        }

        const currentIndex = memoId === null
            ? -1
            : sortedMemoIds.indexOf(memoId);

        let targetIndex = direction === "prev" ? currentIndex - 1 : currentIndex + 1;
        if (currentIndex === -1) {
            targetIndex = direction === "prev" ? 0 : sortedMemoIds.length - 1;
        }

        if (targetIndex < 0 || targetIndex >= sortedMemoIds.length) {
            setMemoMessage(direction === "prev" ? "Prev memo does not exist." : "Next memo does not exist.");
            return null;
        }

        const targetMemoId = sortedMemoIds[targetIndex];
        focusMemoById(targetMemoId);
        return targetMemoId;
    };

    const focusMemoByOrder = useCallback((memoNumber: number) => {
        if (
            !Number.isInteger(memoNumber)
            || memoNumber < 1
            || memoNumber > sortedMemoIds.length
        ) {
            setMemoMessage("Memo does not exist.");
            return;
        }

        focusMemoById(sortedMemoIds[memoNumber - 1]);
    }, [focusMemoById, sortedMemoIds]);

    const focusedMemoIndex = focusedMemoId === null
        ? -1
        : sortedMemoIds.indexOf(focusedMemoId);
    const focusedMemoOrder = focusedMemoIndex >= 0 ? focusedMemoIndex + 1 : 0;

    return {
        memoMessage,
        setMemoMessage,
        focusedMemoId,
        setFocusedMemoId,
        focusMemoById,
        focusMemoByOrder,
        focusedMemoOrder,
        memoCount: sortedMemoIds.length,
        handleFocusPrevMemo,
        handleFocusNextMemo,
        focusAdjacentMemo,
    };
}
