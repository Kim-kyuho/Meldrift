const whitespaceChars = new Set([" ", "\t", "\n", "\r", "\f", "\v", "\u00a0", "\u200b", "\ufeff"]);

function isDigits(value: string, hex: boolean): boolean {
    if (value.length === 0) {
        return false;
    }
    for (let i = 0; i < value.length; i += 1) {
        const code = value.charCodeAt(i);
        const isDecimal = code >= 48 && code <= 57;
        const isHexLetter = hex && code >= 97 && code <= 102;
        if (!isDecimal && !isHexLetter) {
            return false;
        }
    }
    return true;
}

function isBlankHtmlEntity(html: string, start: number, end: number): boolean {
    const body = html.slice(start + 1, end).toLowerCase();
    if (body === "nbsp") {
        return true;
    }
    if (body.startsWith("#x")) {
        const digits = body.slice(2);
        return isDigits(digits, true) && Number.parseInt(digits, 16) === 0xa0;
    }
    if (body.startsWith("#")) {
        const digits = body.slice(1);
        return isDigits(digits, false) && Number.parseInt(digits, 10) === 160;
    }
    return false;
}

/**
 * HTML 문자열에 공백·빈 태그 외에 실제 표시될 텍스트가 없는지 O(n)으로 판별한다.
 */
export function isMemoContentEmpty(html: string): boolean {
    let index = 0;
    const length = html.length;
    while (index < length) {
        const ch = html[index];
        if (ch === "<") {
            const close = html.indexOf(">", index + 1);
            if (close === -1) {
                return false;
            }
            index = close + 1;
            continue;
        }
        if (ch === "&") {
            const semicolon = html.indexOf(";", index + 1);
            if (semicolon !== -1 && isBlankHtmlEntity(html, index, semicolon)) {
                index = semicolon + 1;
                continue;
            }
            return false;
        }
        if (!whitespaceChars.has(ch) && ch.trim().length > 0) {
            return false;
        }
        index += 1;
    }
    return true;
}
