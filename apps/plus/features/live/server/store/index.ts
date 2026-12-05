import { MemoryLiveStore } from "./memory-store";
import { RedisLiveStore } from "./redis-store";
import type { LiveStore } from "./types";

type LiveGlobal = typeof globalThis & { __meldriftLiveStore?: LiveStore | null };

export const liveEnabled = () => process.env.LIVE_ENABLED === "true";

// Production replicas share Redis. A local Next process, including a production build started for E2E, can run
// the entire room in memory.
function createStore(): LiveStore | null {
    if (process.env.REDIS_URL) {
        return new RedisLiveStore(process.env.REDIS_URL);
    }
    const singleProcess = process.env.NODE_ENV !== "production" || process.env.E2E_TEST_SERVER === "true";
    return singleProcess ? new MemoryLiveStore() : null;
}

export function getLiveStore(): LiveStore | null {
    if (!liveEnabled()) {
        return null;
    }
    const scope = globalThis as LiveGlobal;
    if (scope.__meldriftLiveStore === undefined) {
        scope.__meldriftLiveStore = createStore();
    }
    return scope.__meldriftLiveStore;
}

export type { LiveStore } from "./types";
