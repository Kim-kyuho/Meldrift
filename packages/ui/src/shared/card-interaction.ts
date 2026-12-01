import type { CardType } from "@meldrift/core/cards";

export type CardInteractionMode = "idle" | "selected" | "editing";

export type ActiveCardState = {
    type: CardType;
    id: number;
    mode: "selected" | "editing";
} | null;

export function resolveCardInteractionMode(
    mode: CardInteractionMode | undefined,
    isEditing: boolean | undefined,
): CardInteractionMode {
    if (mode) {
        return mode;
    }
    return isEditing ? "editing" : "idle";
}
