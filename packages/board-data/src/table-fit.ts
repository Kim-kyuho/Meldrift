import type { TableSource } from "@meldrift/core/table-card";

// 표 카드 치수. packages/ui의 table-layout.ts와 @meldrift/table-engine의 CSS 값과 같아야 한다.
const minTableCardWidth = 360;
const tableSelectAndBorderWidth = 42;
const tableColumnMinWidth = 80;
const tableMinCardHeight = 128;
const tableChromeHeight = 94;
const tableRowMinHeight = 37;

// 내용에 맞출 때 쓰는 값. 셀 글자는 14px, 줄 높이는 20px이다.
// 열은 셀 글 때문에는 tableColumnMaxWidth까지만 넓히고, 그보다 긴 글은 줄바꿈해 행을 높인다.
const tableColumnMaxWidth = 280;
const tableLineHeight = 20;
const tableCellTextMinHeight = 28;
// 셀 좌우 패딩 8px씩 + 테두리.
const tableCellHorizontalSpace = 17;
// 셀 위아래 패딩 4px씩 + 테두리.
const tableCellVerticalSpace = 9;
// 열 이름은 줄바꿈하지 않고 말줄임표로 잘리므로, tableColumnMaxWidth와 상관없이 이름이 다 보이는 너비를 준다.
// 이름 옆의 이동 손잡이와 삭제 버튼 자리까지 넣는다.
const tableHeaderHorizontalSpace = 44;
// 글자 폭 어림이 실제와 조금 달라도 줄이 바뀌지 않도록 남겨 두는 여유.
const tableTextSafetyWidth = 4;

// 14px 글자 폭. 표 글꼴(LINE Seed)은 앱에 들어 있지 않아 OS마다 다른 글꼴로 바뀌므로, 실제보다 좁게 잡아
// 내용이 잘리지 않도록 넉넉하게 둔다. macOS에서 잰 값은 한글·일본어 12.1px, 영문 대문자·숫자 8.2~8.5px,
// 그 밖의 영문·기호 6.6px 안팎, 공백 3.1px이다. 전각 글자는 어느 글꼴에서도 1em(14px)을 넘지 않는다.
const wideCharacterWidth = 14;
const upperCharacterWidth = 9;
const narrowCharacterWidth = 7;
const spaceCharacterWidth = 4;

const wideCharacterPattern = /[\u1100-\u11FF\u2E80-\uA4CF\uAC00-\uD7A3\uF900-\uFAFF\uFE30-\uFE4F\uFF00-\uFF60]/;
const upperCharacterPattern = /[A-Z0-9]/;
const markdownLinkPattern = /!?\[([^\]]*)\]\([^)]*\)/g;

export function getTableMinWidth(source: TableSource): number {
    return Math.max(
        minTableCardWidth,
        tableSelectAndBorderWidth + source.columns.length * tableColumnMinWidth,
    );
}

export function getTableMinHeight(source: TableSource): number {
    const rowsHeight = source.rows.reduce(
        (sum, row) => sum + Math.max(row.height ?? tableRowMinHeight, tableRowMinHeight),
        0,
    );
    return Math.max(tableMinCardHeight, tableChromeHeight + rowsHeight);
}

function getCharacterWidth(character: string): number {
    if (character === " ") {
        return spaceCharacterWidth;
    }
    if (wideCharacterPattern.test(character)) {
        return wideCharacterWidth;
    }
    if (upperCharacterPattern.test(character)) {
        return upperCharacterWidth;
    }
    return narrowCharacterWidth;
}

function getTextWidth(text: string): number {
    let width = 0;
    for (const character of text) {
        width += getCharacterWidth(character);
    }
    return width;
}

// 셀에 보이는 줄. 링크는 주소를 빼고 글자만 보인다.
function getVisibleLines(text: string): string[] {
    return text.replace(markdownLinkPattern, "$1").split("\n");
}

/**
 * 브라우저 줄바꿈을 흉내 내 한 줄이 몇 줄로 보이는지 센다.
 * 공백에서 줄을 바꾸고, 한 줄보다 긴 낱말(띄어쓰기 없는 일본어 포함)은 글자 단위로 자른다(overflow-wrap: anywhere).
 */
function countWrappedLines(line: string, textWidth: number): number {
    let lines = 1;
    let lineWidth = 0;
    for (const word of line.split(" ")) {
        const wordWidth = getTextWidth(word);
        const gap = lineWidth > 0 ? spaceCharacterWidth : 0;
        if (lineWidth + gap + wordWidth <= textWidth) {
            lineWidth += gap + wordWidth;
            continue;
        }
        if (lineWidth > 0) {
            lines += 1;
            lineWidth = 0;
        }
        for (const character of word) {
            const width = getCharacterWidth(character);
            if (lineWidth + width > textWidth) {
                lines += 1;
                lineWidth = 0;
            }
            lineWidth += width;
        }
    }
    return lines;
}

function getColumnWidth(source: TableSource, columnId: string, name: string): number {
    const headerWidth = getTextWidth(name.replace(/\n/g, " ")) + tableHeaderHorizontalSpace;
    const cellWidth = Math.max(
        0,
        ...source.rows.flatMap((row) => getVisibleLines(row.cells[columnId] ?? "").map(getTextWidth)),
    ) + tableCellHorizontalSpace + tableTextSafetyWidth;
    const width = Math.max(headerWidth, Math.min(cellWidth, tableColumnMaxWidth));
    return Math.ceil(Math.max(width, tableColumnMinWidth));
}

function getRowHeight(row: TableSource["rows"][number], columns: TableSource["columns"]): number {
    const lineCount = Math.max(1, ...columns.map((column) => {
        const textWidth = (column.width ?? tableColumnMinWidth) - tableCellHorizontalSpace - tableTextSafetyWidth;
        return getVisibleLines(row.cells[column.id] ?? "").reduce(
            (count, line) => count + countWrappedLines(line, textWidth),
            0,
        );
    }));
    return tableCellVerticalSpace + Math.max(tableCellTextMinHeight, lineCount * tableLineHeight);
}

/**
 * 셀 글자 폭으로 열 너비와 행 높이를 어림해 표에 넣고, 모든 열과 행이 보이는 카드 크기를 돌려준다.
 * 열 너비는 열마다 내용에 맞추되 셀 글 때문에는 tableColumnMaxWidth를 넘지 않고, 그보다 긴 글은 줄바꿈된 줄 수만큼 행을 높인다.
 * 한 줄짜리 행은 높이를 넣지 않는다.
 */
export function fitTableToContent(source: TableSource): { source: TableSource; width: number; height: number } {
    const columns = source.columns.map((column) => ({
        ...column,
        width: getColumnWidth(source, column.id, column.name),
    }));
    const rows = source.rows.map((row) => {
        const height = getRowHeight(row, columns);
        return height > tableRowMinHeight ? { ...row, height } : row;
    });
    const fitted = { columns, rows };
    const columnsWidth = columns.reduce((sum, column) => sum + column.width, 0);

    return {
        source: fitted,
        width: Math.max(getTableMinWidth(fitted), tableSelectAndBorderWidth + columnsWidth),
        height: getTableMinHeight(fitted),
    };
}
