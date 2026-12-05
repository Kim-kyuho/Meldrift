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

    it("겹치지 않는 연결 카드에만 직각으로 꺾인 점선 연결선을 렌더링한다", () => {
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
        const lines = container.querySelectorAll("polyline");

        expect(svg).not.toBeNull();
        expect(svg?.getAttribute("viewBox")).toBe("292 92 46 66");
        expect((svg as SVGSVGElement).style.zIndex).toBe("0");
        expect((svg as SVGSVGElement).style.width).toBe("46px");
        expect((svg as SVGSVGElement).style.height).toBe("66px");
        expect(lines).toHaveLength(1);
        expect(lines[0].getAttribute("stroke")).toBe("#000000");
        expect(lines[0].getAttribute("stroke-width")).toBe("1");
        expect(lines[0].getAttribute("stroke-dasharray")).toBe("4 3");
        expect(lines[0].getAttribute("fill")).toBe("none");
        // 메모 꼭짓점 (300, 100)에서 가로로 나가 x = 315에서 꺾여 카드 좌변 중간점 (330, 150)에 닿는다.
        expect(lines[0].getAttribute("points")).toBe("300,100 315,100 315,150 330,150");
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

        expect(container.querySelectorAll("polyline")).toHaveLength(0);

        act(() => {
            dragFrames.move({ type: "mermaid", id: 2, x: 330, y: 100, width: 120, height: 100 });
        });

        const lines = container.querySelectorAll("polyline");
        expect(lines).toHaveLength(1);
        expect(lines[0].getAttribute("points")).toBe("300,100 315,100 315,150 330,150");

        act(() => {
            dragFrames.clear();
        });

        expect(container.querySelectorAll("polyline")).toHaveLength(0);
    });
});
