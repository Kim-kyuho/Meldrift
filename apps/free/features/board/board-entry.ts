import type { BoardSnapshot } from "./board-state";
import { isNewBoardEntry, type BoardGuide, type BoardOnboarding } from "@meldrift/ui/board-guide";

export const aboutPath = "/about";
const startParam = "start";
const tutorialStart = "tutorial";

/** 소개 화면에서 보드로 들어오는 주소. 처음 여는 보드면 튜토리얼로 시작한다. */
export const tutorialEntryHref = `/?${startParam}=${tutorialStart}`;

export type BoardEntry = BoardOnboarding | "about";

// 이 브라우저에서 처음 여는 빈 보드는 소개 화면부터 보여 준다. 소개 화면을 거쳐 왔으면 튜토리얼로 시작한다.
export function decideBoardEntry(guide: BoardGuide, snapshot: BoardSnapshot, url: URL): BoardEntry {
    if (url.searchParams.get(startParam) === tutorialStart) {
        return "tutorial";
    }
    return isNewBoardEntry(guide, snapshot) ? "about" : "help";
}

/** 튜토리얼 시작 표시를 지운 주소. 지울 것이 없으면 null을 돌려준다. */
export function withoutTutorialStart(url: URL): URL | null {
    if (!url.searchParams.has(startParam)) {
        return null;
    }
    const next = new URL(url);
    next.searchParams.delete(startParam);
    return next;
}
