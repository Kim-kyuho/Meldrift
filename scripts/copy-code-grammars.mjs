// 코드 엔진의 tree-sitter wasm을 앱의 public 폴더로 복사한다. GitHub 탐색기의 코드 캔버스가 Java·C#·Python을 읽을 때 받는다.
import { copyFileSync, mkdirSync, readdirSync } from "node:fs";
import { createRequire } from "node:module";
import { dirname, join, resolve } from "node:path";

const require = createRequire(import.meta.url);
const source = dirname(require.resolve("@meldrift/code-engine/grammars/web-tree-sitter.wasm"));
const target = resolve(process.argv[2] ?? "public/code-engine");

mkdirSync(target, { recursive: true });
for (const file of readdirSync(source).filter((name) => name.endsWith(".wasm"))) {
    copyFileSync(join(source, file), join(target, file));
}
