import { driveSessionHandlers } from "@meldrift/drive-auth/server";

export const { GET, POST } = driveSessionHandlers(process.env.PLUS_STANDALONE === "true" ? "" : "/plus");
