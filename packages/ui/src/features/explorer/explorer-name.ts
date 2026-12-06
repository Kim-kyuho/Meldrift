export const isMarkdownName = (name: string) => /\.(md|markdown)$/i.test(name);

/** 파일이나 폴더 이름을 다듬는다. 마크다운이면 확장자가 없을 때 .md를 붙이고, reservedFolders는 폴더 이름으로 쓸 수 없다. */
export function normalizeExplorerName(value: string, markdown: boolean, reservedFolders: readonly string[] = []) {
    const name = value.trim();
    if (!name || name === "." || name === ".." || /[/\\\u0000-\u001f]/u.test(name)
        || (!markdown && reservedFolders.includes(name.toLowerCase()))) {
        throw new Error("Enter a valid file or folder name.");
    }
    return markdown && !isMarkdownName(name) ? `${name}.md` : name;
}
