const asciiCharacterPattern = /^[\x20-\x7e]$/;
const letterCodePattern = /^Key([A-Z])$/;
const digitCodePattern = /^Digit([0-9])$/;
const punctuationByCode: Record<string, { plain: string; shifted: string }> = {
    Comma: { plain: ",", shifted: "<" },
    Period: { plain: ".", shifted: ">" },
};

function getKeyFromCode(code: string, shiftKey: boolean): string | null {
    const letter = letterCodePattern.exec(code);
    if (letter) {
        return shiftKey ? letter[1] : letter[1].toLowerCase();
    }

    const digit = digitCodePattern.exec(code);
    if (digit && !shiftKey) {
        return digit[1];
    }

    const punctuation = punctuationByCode[code];
    if (punctuation) {
        return shiftKey ? punctuation.shifted : punctuation.plain;
    }
    return null;
}

/**
 * 단축키 비교에 쓸 글자를 돌려준다.
 * 영문 자판은 key를 그대로 써서 자판 배치(AZERTY 등)를 따른다.
 * 한글·일본어 자판은 key가 'ㅡ'·'も'·'Process'처럼 들어오므로, key가 영문 한 글자가 아니면
 * 물리 키(code)를 미국 자판 기준 글자로 바꿔 쓴다. Escape·Enter 같은 이름 키는 그대로 둔다.
 */
export function getShortcutKey(event: KeyboardEvent): string {
    if (asciiCharacterPattern.test(event.key)) {
        return event.key;
    }
    return getKeyFromCode(event.code, event.shiftKey) ?? event.key;
}
