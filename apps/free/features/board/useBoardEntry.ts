import { useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import type { BoardSnapshot } from "./board-state";
import { freeBoardGuide } from "./board-guide";
import { aboutPath, decideBoardEntry, withoutTutorialStart, type BoardEntry } from "./board-entry";

type Decision = { snapshot: BoardSnapshot; entry: BoardEntry };

/** 불러온 보드를 바로 열지, 소개 화면으로 보낼지 정한다. 정하기 전에는 null이다. */
export function useBoardEntry(snapshot: BoardSnapshot | null) {
    const router = useRouter();
    const [decision, setDecision] = useState<Decision | null>(null);
    // 보드는 브라우저에서만 불러오므로 보드가 있을 때는 주소와 localStorage를 읽을 수 있다.
    if (snapshot && decision?.snapshot !== snapshot) {
        setDecision({ snapshot, entry: decideBoardEntry(freeBoardGuide, snapshot, new URL(window.location.href)) });
    }
    const entry = decision?.snapshot === snapshot ? decision.entry : null;

    useEffect(() => {
        if (entry === "about") {
            router.replace(aboutPath);
            return;
        }
        // 새로고침해도 튜토리얼이 다시 시작되지 않게 주소에서 지운다.
        const cleaned = entry ? withoutTutorialStart(new URL(window.location.href)) : null;
        if (cleaned) {
            window.history.replaceState(window.history.state, "", cleaned);
        }
    }, [entry, router]);

    return entry;
}
