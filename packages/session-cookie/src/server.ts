import { createCipheriv, createDecipheriv, randomBytes, timingSafeEqual } from "node:crypto";
import { NextResponse, type NextRequest } from "next/server";

export const sessionCookieOptions = { httpOnly: true, secure: true, path: "/" } as const;

const noStore = { "Cache-Control": "no-store" } as const;
const maxSealedLength = 4096;

export function readSessionKey(hexKey: string | undefined) {
    return hexKey && /^[0-9a-f]{64}$/i.test(hexKey) ? Buffer.from(hexKey, "hex") : null;
}

/** OAuth redirect에 쓰는 origin. https이고 경로가 없는 origin만 받는다. */
export function readOAuthOrigin(origin: string | undefined) {
    if (!origin) {
        return null;
    }

    try {
        const url = new URL(origin);
        return url.protocol === "https:" && url.origin === origin ? origin : null;
    } catch {
        return null;
    }
}

export function jsonResponse(body: object, status = 200) {
    return NextResponse.json(body, { status, headers: noStore });
}

export function emptyResponse() {
    return new NextResponse(null, { status: 204, headers: noStore });
}

export function redirectResponse(target: URL) {
    return NextResponse.redirect(target, { status: 303, headers: noStore });
}

export function isAppRequest(request: NextRequest, origin: string) {
    return request.headers.get("Origin") === origin && request.headers.get("X-Requested-With") === "Meldrift";
}

export function sealCookie(value: object, key: Buffer, aad: string) {
    const iv = randomBytes(12);
    const cipher = createCipheriv("aes-256-gcm", key, iv);
    cipher.setAAD(Buffer.from(aad));
    const data = Buffer.concat([cipher.update(JSON.stringify(value), "utf8"), cipher.final()]);
    return Buffer.concat([iv, cipher.getAuthTag(), data]).toString("base64url");
}

/** 위조됐거나 다른 키·용도로 봉인한 값이면 null을 돌려준다. 내용 검증은 호출하는 쪽에서 한다. */
export function unsealCookie(value: string | undefined, key: Buffer, aad: string): unknown {
    if (!value || value.length > maxSealedLength || !/^[a-zA-Z0-9_-]+$/.test(value)) {
        return null;
    }

    try {
        const bytes = Buffer.from(value, "base64url");
        const decipher = createDecipheriv("aes-256-gcm", key, bytes.subarray(0, 12));
        decipher.setAAD(Buffer.from(aad));
        decipher.setAuthTag(bytes.subarray(12, 28));
        const text = Buffer.concat([decipher.update(bytes.subarray(28)), decipher.final()]).toString("utf8");
        return JSON.parse(text) as unknown;
    } catch {
        return null;
    }
}

export function createOAuthState() {
    return randomBytes(32).toString("hex");
}

export function oauthStateMatches(sent: string | null, expected: string | undefined) {
    return Boolean(sent && expected && /^[a-f0-9]{64}$/.test(sent) && /^[a-f0-9]{64}$/.test(expected)
        && timingSafeEqual(Buffer.from(sent, "hex"), Buffer.from(expected, "hex")));
}
