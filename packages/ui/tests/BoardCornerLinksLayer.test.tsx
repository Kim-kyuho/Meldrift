import { act, render } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import BoardCornerLinksLayer from "../src/features/board/BoardCornerLinksLayer";
import { createCardDragFrameStore } from "../src/features/board/card-drag-frame";
import type { CornerLinkableCard, CornerLinkableMemo } from "@meldrift/core/cards";

const memos: CornerLinkableMemo[] = [
    { id: 1, sortOrder: 1, x: 100, y: 100, width: 200, height: 150 },
];

describe("BoardCornerLinksLayer 동작", () => {
    it("모서리 연결이 없으면 아무것도 렌더링하지 않는다", () => {
        const { container } = render(
            <BoardCornerLinksLayer
                memos={[]}
                cards={[]}
                dragFrames={createCardDragFrameStore()}
            />,
        );

        expect(container.querySelector("[data-board-corner-links]")).toBeNull();
    });

    it("겹치지 않는 연결 카드에만 점선 연결선을 렌더링한다", () => {
        const cards: CornerLinkableCard[] = [
            { type: "mermaid", id: 2, x: 330, y: 100, z: 3, width: 120, height: 100 },
            { type: "table", id: 3, x: 276, y: 226, z: 4, width: 120, height: 100 },
        ];

        const { container } = render(
            <BoardCornerLinksLayer
                memos={memos}
                cards={cards}
                dragFrames={createCardDragFrameStore()}
            />,
        );
        const svg = container.querySelector('svg[data-board-corner-links="true"]');
        const lines = container.querySelectorAll("line");

        expect(svg).not.toBeNull();
        expect(svg?.getAttribute("viewBox")).toBe("292 92 46 16");
        expect((svg as SVGSVGElement).style.zIndex).toBe("0");
        expect((svg as SVGSVGElement).style.width).toBe("46px");
        expect((svg as SVGSVGElement).style.height).toBe("16px");
        expect(lines).toHaveLength(1);
        expect(lines[0].getAttribute("stroke")).toBe("#000000");
        expect(lines[0].getAttribute("stroke-width")).toBe("1");
        expect(lines[0].getAttribute("stroke-dasharray")).toBe("4 3");
        expect(lines[0].getAttribute("x1")).toBe("300");
        expect(lines[0].getAttribute("y1")).toBe("100");
        expect(lines[0].getAttribute("x2")).toBe("330");
        expect(lines[0].getAttribute("y2")).toBe("100");
    });

    it("끌고 있는 카드의 좌표로 연결선을 즉시 다시 계산하고, 끝나면 원래 좌표로 돌아간다", () => {
        const cards: CornerLinkableCard[] = [
            { type: "mermaid", id: 2, x: 600, y: 100, z: 3, width: 120, height: 100 },
        ];
        const dragFrames = createCardDragFrameStore();

        const { container } = render(
            <BoardCornerLinksLayer
                memos={memos}
                cards={cards}
                dragFrames={dragFrames}
            />,
        );

        expect(container.querySelectorAll("line")).toHaveLength(0);

        act(() => {
            dragFrames.move({ type: "mermaid", id: 2, x: 330, y: 100, width: 120, height: 100 });
        });

        const lines = container.querySelectorAll("line");
        expect(lines).toHaveLength(1);
        expect(lines[0].getAttribute("x2")).toBe("330");

        act(() => {
            dragFrames.clear();
        });

        expect(container.querySelectorAll("line")).toHaveLength(0);
    });
});
