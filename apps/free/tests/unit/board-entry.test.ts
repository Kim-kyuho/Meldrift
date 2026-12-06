import { afterEach, describe, expect, it } from "vitest";
import { createEmptyBoardSnapshot } from "@meldrift/board-data/board-state";
import { recordBoardEntry } from "@meldrift/ui/board-guide";
import { freeBoardGuide } from "@/features/board/board-guide";
import { decideBoardEntry, tutorialEntryHref, withoutTutorialStart } from "@/features/board/board-entry";

const url = (path: string) => new URL(path, "https://meldrift.com");

describe("프리 보드 진입", () => {
    afterEach(() => window.localStorage.clear());

    it("처음 여는 빈 보드는 소개 화면으로 보낸다", () => {
        expect(decideBoardEntry(freeBoardGuide, createEmptyBoardSnapshot(), url("/"))).toBe("about");
    });

    it("소개 화면에서 들어오면 튜토리얼로 시작한다", () => {
        expect(decideBoardEntry(freeBoardGuide, createEmptyBoardSnapshot(), url(tutorialEntryHref))).toBe("tutorial");
    });

    it("이미 들어와 본 보드는 바로 연다", () => {
        const snapshot = createEmptyBoardSnapshot();
        recordBoardEntry(freeBoardGuide, snapshot.board.boardId);
        expect(decideBoardEntry(freeBoardGuide, snapshot, url("/"))).toBe("help");
    });

    it("튜토리얼 시작 표시만 지우고 다른 값은 남긴다", () => {
        expect(withoutTutorialStart(url("/?start=tutorial&room=abc"))?.search).toBe("?room=abc");
        expect(withoutTutorialStart(url("/?room=abc"))).toBeNull();
    });
});
