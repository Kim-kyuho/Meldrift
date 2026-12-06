import BoardClient from "@/features/board/BoardClient";
import { peerLiveConfigured } from "@/features/peer-live/signaling/server/store";
import { persistentGithubEnabled } from "@meldrift/github-auth/server";

export default function Home() {
    return <BoardClient peerLiveEnabled={peerLiveConfigured()} githubEnabled={persistentGithubEnabled()} />;
}
