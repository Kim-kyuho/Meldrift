import { githubSessionHandlers } from "@meldrift/github-auth/server";

export const { GET, POST } = githubSessionHandlers(process.env.PLUS_STANDALONE === "true" ? "" : "/plus");
