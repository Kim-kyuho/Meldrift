// 태그 안에 '<'를 허용하지 않아 닫히지 않은 '<'가 길게 반복돼도 선형 시간에 끝난다.
const emptyMemoMarkup = /^(?:[\s​]|&nbsp;|&#(?:0*160|x0*a0);|<[^<>]*>)*$/i;

/** 공백·빈 태그·nbsp만 있어 화면에 보일 텍스트가 없는 메모 HTML인지 판별한다. */
export function isMemoContentEmpty(html: string): boolean {
    return emptyMemoMarkup.test(html);
}
