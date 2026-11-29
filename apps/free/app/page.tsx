import BoardClient from "@/features/board/BoardClient";
import { peerLiveConfigured } from "@/features/peer-live/signaling/server/store";

export default function Home() {
    return <BoardClient peerLiveEnabled={peerLiveConfigured()} />;
}
