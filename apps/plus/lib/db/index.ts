import { neon, neonConfig } from "@neondatabase/serverless";
import { drizzle } from "drizzle-orm/neon-http";

export function getDb() {
    const connectionString = process.env.NEON_CONNECTION_STRING;

    if (!connectionString) {
        throw new Error("NEON_CONNECTION_STRING is not set");
    }

    // E2E 고정 데이터베이스(tests/e2e/fixture-db.mjs)로 보낸다. 운영 빌드로 띄운 E2E 서버도 같다.
    const testServer = process.env.NODE_ENV === "development" || process.env.E2E_TEST_SERVER === "true";
    if (testServer && connectionString === "postgresql://e2e:e2e@localhost/meldrift_e2e") {
        neonConfig.fetchEndpoint = "http://127.0.0.1:3103/sql";
    }
    const client = neon(connectionString);

    return drizzle(client);
}
