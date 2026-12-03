import { act, fireEvent, render, screen } from "@testing-library/react";
import { useState } from "react";
import { describe, expect, it, vi } from "vitest";
import TableGrid from "@meldrift/ui/TableGrid";
import type { TableSource } from "@meldrift/core/table-card";

const initialSource: TableSource = {
    columns: [
        { id: "name", name: "Name", width: 160 },
        { id: "role", name: "Role", width: 160 },
    ],
    rows: [
        { id: "row-1", cells: { name: "Kyu", role: "Admin" } },
        { id: "row-2", cells: { name: "Lee", role: "User" } },
    ],
};

function TableHarness({
    isEditing = true,
    initialValue = initialSource,
}: {
    isEditing?: boolean;
    initialValue?: TableSource;
}) {
    const [source, setSource] = useState(initialValue);
    return (
        <>
            <TableGrid source={source} isEditing={isEditing} onChange={setSource} />
            <output data-testid="source">{JSON.stringify(source)}</output>
            <button type="button" onClick={() => setSource(initialSource)}>Restore</button>
        </>
    );
}

const readSource = () => JSON.parse(screen.getByTestId("source").textContent ?? "") as TableSource;

const COLUMN_NAME = ".meldrift-table-column-name";

const getColumnNames = () => Array.from(document.querySelectorAll(COLUMN_NAME), (name) => name.textContent);

const doubleClickColumn = (name: string) => {
    fireEvent.doubleClick(screen.getByText(name, { selector: COLUMN_NAME }));
};

const editColumnName = (name: string) => {
    doubleClickColumn(name);
    return screen.getByLabelText<HTMLElement>("Column name");
};

// 셀 편집기는 메모 편집기라서 문단 글자를 바꾼 뒤 input을 보낸다.
const replaceEditorText = (editor: HTMLElement, text: string) => {
    const paragraph = editor.querySelector("p") ?? editor;
    paragraph.textContent = text;
    fireEvent.input(editor, { inputType: "insertText", data: text });
};

// 브라우저처럼 beforeinput, 글자 입력, input 순서로 한 글자씩 친다.
const typeInto = (editor: HTMLElement, text: string) => {
    const selection = window.getSelection()!;
    const paragraph = editor.querySelector("p")!;
    const start = document.createRange();
    start.selectNodeContents(paragraph);
    start.collapse(false);
    if (paragraph.lastChild?.nodeName === "BR") {
        start.setStartBefore(paragraph.lastChild);
        start.collapse(true);
    }
    selection.removeAllRanges();
    selection.addRange(start);

    for (const character of text) {
        const before = new InputEvent("beforeinput", { bubbles: true, cancelable: true, inputType: "insertText", data: character });
        editor.dispatchEvent(before);
        if (before.defaultPrevented) {
            continue;
        }
        const range = selection.getRangeAt(0);
        const node = range.startContainer;
        if (node.nodeType === Node.TEXT_NODE) {
            (node as Text).insertData(range.startOffset, character);
            selection.collapse(node, range.startOffset + 1);
        } else {
            const textNode = document.createTextNode(character);
            range.insertNode(textNode);
            selection.collapse(textNode, 1);
        }
        editor.dispatchEvent(new InputEvent("input", { bubbles: true, inputType: "insertText", data: character }));
    }
    document.dispatchEvent(new Event("selectionchange"));
};

describe("TableGrid 동작", () => {
    it("테이블 엔진으로 저장된 열과 셀을 렌더링한다", () => {
        const { container } = render(<TableHarness />);

        expect(container.firstElementChild).toHaveClass("h-full");
        expect(container.querySelector(".meldrift-table")).toBeInTheDocument();
        expect(getColumnNames()).toEqual(["Name", "Role"]);
        expect(screen.getByText("Kyu")).toBeInTheDocument();
        expect(screen.getByText("User")).toBeInTheDocument();
    });

    it("에디터를 열린 상태로 유지하면서 열 이름 변경을 전달한다", () => {
        render(<TableHarness />);
        const editor = editColumnName("Name");

        expect(editor).toHaveTextContent("Name");
        replaceEditorText(editor, "Member");

        expect(readSource().columns[0].name).toBe("Member");
        expect(screen.getByLabelText("Column name")).toBe(editor);
    });

    it("셀을 초기화해 열과 행을 추가한다", () => {
        render(<TableHarness />);

        fireEvent.click(screen.getByRole("button", { name: /Column$/ }));
        fireEvent.click(screen.getByRole("button", { name: /Row$/ }));

        const source = readSource();
        const addedColumn = source.columns.at(-1);
        const addedRow = source.rows.at(-1);

        expect(addedColumn).toMatchObject({ name: "Column 3", width: 160 });
        expect(addedColumn?.id).toEqual(expect.any(String));
        expect(addedRow?.id).toEqual(expect.any(String));
        expect(addedRow?.cells).toEqual({ name: "", role: "", [addedColumn!.id]: "" });
    });

    it("최소 한 개의 데이터 행을 남기고 선택한 행을 삭제한다", () => {
        const { unmount } = render(<TableHarness />);

        fireEvent.click(screen.getAllByLabelText("Select row")[0]);
        fireEvent.click(screen.getByRole("button", { name: "Delete selected rows" }));

        expect(readSource().rows.map((row) => row.id)).toEqual(["row-2"]);

        unmount();
        render(<TableHarness initialValue={{ ...initialSource, rows: [initialSource.rows[0]] }} />);
        fireEvent.click(screen.getByLabelText("Select row"));

        expect(screen.getByRole("button", { name: "Delete selected rows" })).toBeDisabled();
    });

    it("열과 해당 셀을 삭제하되 마지막 열은 삭제하지 않는다", () => {
        render(<TableHarness />);

        fireEvent.click(screen.getByRole("button", { name: "Delete Name" }));

        const source = readSource();
        expect(source.columns.map((column) => column.id)).toEqual(["role"]);
        expect(source.rows[0].cells).toEqual({ role: "Admin" });
        expect(screen.queryByRole("button", { name: "Delete Role" })).not.toBeInTheDocument();
    });

    it("읽기 전용 모드에서는 편집 컨트롤 없이 값을 표시한다", () => {
        render(<TableHarness isEditing={false} />);

        expect(screen.getByText("Kyu")).toBeInTheDocument();
        expect(screen.getByRole("button", { name: /Row$/ })).toBeDisabled();
        expect(screen.getByRole("button", { name: /Column$/ })).toBeDisabled();
        screen.getAllByRole("checkbox").forEach((checkbox) => expect(checkbox).toBeDisabled());

        doubleClickColumn("Name");
        expect(screen.queryByLabelText("Column name")).not.toBeInTheDocument();
    });

    it("카드 모드 변경에 따라 읽기 전용과 편집 모드를 전환한다", () => {
        const { rerender } = render(<TableGrid source={initialSource} isEditing={false} onChange={() => {}} />);
        doubleClickColumn("Name");
        expect(screen.queryByLabelText("Column name")).not.toBeInTheDocument();

        rerender(<TableGrid source={initialSource} isEditing onChange={() => {}} />);
        expect(editColumnName("Name")).toHaveTextContent("Name");
        expect(screen.getByRole("button", { name: /Row$/ })).toBeEnabled();
    });

    it("외부에서 교체한 표 소스를 표시한다", () => {
        render(<TableHarness />);

        replaceEditorText(editColumnName("Name"), "Member");
        expect(getColumnNames()).toEqual(["Member", "Role"]);

        fireEvent.click(screen.getByRole("button", { name: "Restore" }));
        expect(getColumnNames()).toEqual(["Name", "Role"]);
    });

    it("셀과 열 이름의 인라인 Markdown을 서식으로 그리고, 편집 중에도 서식으로 보여 준다", () => {
        const markdownSource: TableSource = {
            columns: [
                { id: "name", name: "**Name**", width: 160 },
                { id: "note", name: "Note", width: 160 },
            ],
            rows: [
                {
                    id: "row-1",
                    cells: {
                        name: "`code` [link](https://example.com)",
                        note: "first\n**second** <script>x</script>",
                    },
                },
            ],
        };
        const { container } = render(<TableHarness initialValue={markdownSource} />);
        const cells = container.querySelectorAll(".meldrift-table-cell-text");

        expect(container.querySelector(".meldrift-table-column-name strong")).toHaveTextContent("Name");
        expect(cells[0].innerHTML).toBe('<code>code</code> <a href="https://example.com">link</a>');
        expect(cells[1].innerHTML).toBe("first<br><strong>second</strong> &lt;script&gt;x&lt;/script&gt;");
        expect(container.querySelector("script")).not.toBeInTheDocument();

        fireEvent.doubleClick(cells[1]);
        const editor = screen.getByLabelText("Cell editor");
        expect(editor.querySelector("strong")).toHaveTextContent("second");
        expect(editor.querySelector("br")).toBeInTheDocument();
        expect(editor.querySelector("script")).not.toBeInTheDocument();
    });

    it("셀을 편집하거나 선택한 상태의 Esc는 입력한 값을 남기고 셀 선택만 풀며 카드로 넘기지 않는다", () => {
        const { container } = render(<TableHarness />);
        const cardEscape = vi.fn();
        document.addEventListener("keydown", cardEscape);

        fireEvent.doubleClick(screen.getByText("Kyu"));
        const editor = screen.getByLabelText("Cell editor");
        act(() => typeInto(editor, "!"));
        fireEvent.keyDown(editor, { key: "Escape" });

        expect(readSource().rows[0].cells.name).toBe("Kyu!");
        expect(container.querySelector(".is-active, .is-editing")).not.toBeInTheDocument();
        expect(cardEscape).not.toHaveBeenCalled();

        // 선택한 셀이 없으면 Esc는 카드로 넘어간다.
        fireEvent.keyDown(document.body, { key: "Escape" });
        expect(cardEscape).toHaveBeenCalledOnce();
        document.removeEventListener("keydown", cardEscape);
    });

    it("셀에 입력하는 동안 메모처럼 인라인 Markdown 서식을 바로 적용한다", () => {
        render(<TableHarness />);

        fireEvent.doubleClick(screen.getByText("Kyu"));
        const editor = screen.getByLabelText("Cell editor");
        act(() => typeInto(editor, " **굵게** ==형광=="));

        expect(editor.querySelector("strong")).toHaveTextContent("굵게");
        expect(editor.querySelector("mark")).toHaveTextContent("형광");
        expect(readSource().rows[0].cells.name).toBe("Kyu **굵게** ==형광==");
    });
});
