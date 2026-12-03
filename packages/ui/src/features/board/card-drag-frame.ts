import { useSyncExternalStore } from "react";
import type { CardType, SelectionRect } from "@meldrift/core/cards";

export type CardDragFrame = SelectionRect & {
    type: CardType;
    id: number;
};

export type CardDragFrameStore = {
    subscribe: (listener: () => void) => () => void;
    getFrame: () => CardDragFrame | null;
    move: (frame: CardDragFrame) => void;
    clear: () => void;
};

export function roundCardFrame(geometry: SelectionRect): SelectionRect {
    return {
        x: Math.round(geometry.x),
        y: Math.round(geometry.y),
        width: Math.round(geometry.width),
        height: Math.round(geometry.height),
    };
}

/** 끌고 있는 카드 하나의 좌표를 보드 상태 밖에 둬서, 드래그 중에는 구독한 레이어만 다시 그린다. */
export function createCardDragFrameStore(): CardDragFrameStore {
    let frame: CardDragFrame | null = null;
    const listeners = new Set<() => void>();

    const notify = () => {
        listeners.forEach((listener) => listener());
    };

    return {
        subscribe: (listener) => {
            listeners.add(listener);

            return () => {
                listeners.delete(listener);
            };
        },
        getFrame: () => frame,
        move: (nextFrame) => {
            frame = nextFrame;
            notify();
        },
        clear: () => {
            if (!frame) {
                return;
            }

            frame = null;
            notify();
        },
    };
}

export function useCardDragFrame(store: CardDragFrameStore) {
    return useSyncExternalStore(store.subscribe, store.getFrame, store.getFrame);
}

export function withCardDragFrame<T extends SelectionRect & { id: number }>(
    card: T,
    type: CardType,
    frame: CardDragFrame | null,
): T {
    if (!frame || frame.type !== type || frame.id !== card.id) {
        return card;
    }

    return {
        ...card,
        x: frame.x,
        y: frame.y,
        width: frame.width,
        height: frame.height,
    };
}
