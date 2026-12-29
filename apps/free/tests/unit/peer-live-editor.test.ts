import { diffBoardSnapshots } from "@meldrift/board-data/board-delta";
import { createEmptyBoardSnapshot } from "@meldrift/board-data/board-state";
import { expect, it } from "vitest";
import { BoardAuthority, requiredLocks } from "@/features/peer-live/board/authority";
import { PeerEditor } from "@/features/peer-live/board/editor";
import type { BoardCommit } from "@/features/peer-live/board/wire";
import type { Peer } from "@/features/peer-live/protocol";

const wait = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

it.each([0, 10, 35, 65, 95])("finishes granted locks in request order when the board arrives %ims late", async (lag) => {
    const memo = {
        id: 1, syncId: "memo-1", boardId: 1, content: "First memo",
        x: 90, y: 120, z: 1, width: 250, height: 190, color: "#fff8a8", sortOrder: 1,
    };
    const board = { ...createEmptyBoardSnapshot(), memos: [memo] };
    const commits: BoardCommit[] = [];
    const authority = new BoardAuthority(board, async () => {}, (commit) => commits.push(commit));
    const host = { id: "host", role: "editor" as const };
    const guest = { id: "guest", role: "editor" as const };
    const editor = new PeerEditor(guest.id, {
        acquire: async (keys, intent) => {
            await wait(2);
            return authority.acquire(guest, keys, intent);
        },
        release: () => {},
        propose: async () => {},
        presence: () => {},
    });
    editor.install(board, 0);
    editor.setState([{ id: guest.id, role: "editor", name: "guest", color: "#2563eb" }] as Peer[], []);
    editor.setStatus("open");

    // The host commits a move, but the guest receives the lock release before the commit.
    const operations = diffBoardSnapshots(board, { ...board, memos: [{ ...memo, x: 170 }] });
    authority.acquire(host, requiredLocks(operations), "edit");
    await authority.proposalsFrom(host, () => true)({
        kind: "propose", sequence: 1, assets: new Map(),
        change: { baseRevision: 0, mutationId: crypto.randomUUID(), operations },
    });
    authority.release(host.id);
    expect(editor.replica.revision).toBeLessThan(authority.revision);

    // A double click asks for the same lock on each click and on the double click.
    const { acquire } = editor.getSnapshot().collaboration;
    const finished: string[] = [];
    const requests = [acquire(["memo:memo-1"], "edit").then((denial) => finished.push(`click 1 ${denial ? "denied" : "granted"}`))];
    await wait(8);
    requests.push(acquire(["memo:memo-1"], "edit").then((denial) => finished.push(`click 2 ${denial ? "denied" : "granted"}`)));
    requests.push(acquire(["memo:memo-1"], "edit").then((denial) => finished.push(`double click ${denial ? "denied" : "granted"}`)));
    await wait(lag);
    editor.accept(commits[0]);
    await Promise.all(requests);
    editor.dispose();

    expect(finished).toEqual(["click 1 granted", "click 2 granted", "double click granted"]);
});
