import { createRoomSchema } from "@/features/peer-live/signaling/protocol";
import { roomBody, serveRoomRequest } from "@/features/peer-live/signaling/server/routes";

export function POST(request: Request) {
    return serveRoomRequest(request, "create", null, async (rooms) => {
        const { name } = await roomBody(request, createRoomSchema);
        return rooms.create(name);
    });
}
