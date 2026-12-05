# 보드 단축키 상세설계

소스: `packages/ui/src/features/board/useBoardShortcuts.ts`, `packages/ui/src/shared/useCardKeyboard.ts`, `packages/ui/src/features/board/BoardClient.tsx`

Free·Plus 공통 단축키다. Fn 키 조합이 아닌 영문 소문자·숫자 단독 입력을 사용하고, 메모 이동만 `Shift + ,`·`Shift + .`(`<`·`>`)를 쓴다.

| 키 | 동작 |
| --- | --- |
| `1` | 선택 모드 토글. 다시 누르면 패닝 |
| `2` | 드로잉 모드 토글. 다시 누르면 패닝 |
| `m` | 임시 메모 생성 |
| `i` | 이미지 파일 선택창 열기 |
| `t` | 임시 표 생성 |
| `d` | 임시 Mermaid 생성 |
| `Shift + ,` (`<`) | 이전 메모로 이동하고 선택 |
| `Shift + .` (`>`) | 다음 메모로 이동하고 선택 |
| `Ctrl + D` (macOS) / `Delete` (그 밖의 OS) | 선택한 카드 삭제 확인창 열기 |

## 툴바와 같은 동작

모드 전환은 툴바와 같은 권한 검사·핸들러를 사용한다. 드로잉을 켜면 선택을 끄고, 선택을 켜면 드로잉을 끝낸다. 검색·탐색 패널과 메뉴도 닫는다. 보류 중 AI 변경이 있으면 선택 모드 진입을 거절한다.

카드 생성은 드로잉 중이거나 그룹이 선택된 상태에서는 등록하지 않는다. 카드 편집 중에는 모든 공통 단축키를 막는다. 이미지 키는 파일을 자동 생성하지 않고 사용자의 파일 선택을 기다린다.

## 메모 이동

카드를 편집하는 중이 아니면 선택 여부와 상관없이 동작한다. 순서는 [BoardNavigator](./board-navigator.md)와 같은 메모 순서다.

| 상태 | `Shift + ,` (`<`) | `Shift + .` (`>`) |
| --- | --- | --- |
| 선택한 메모 있음 | 그 메모의 이전 메모 | 그 메모의 다음 메모 |
| 선택한 메모 없음(아무것도 없거나 다른 카드·그룹 선택) | 첫 메모 | 마지막 메모 |

- `BoardWorkspace.navigateMemo`가 `focusAdjacentMemo(선택한 메모 ID 또는 null, 방향)`으로 대상 메모를 화면 중앙에 맞추고 `activateCard("memo", id, "selected")`로 선택한다.
- 아무 카드도 활성이 아니면 `useBoardShortcuts`가 키를 받는다. 그룹 선택은 막지 않고, 메모를 선택하면서 그룹 선택이 풀린다. 드로잉 중에는 등록하지 않는다.
- 카드가 선택돼 있으면 보드 훅이 꺼지고 그 카드의 `useCardKeyboard`가 키를 받아 `onNavigateMemo`를 부른다. 다른 메모로 넘어가면 Escape와 같은 경로로 카드를 저장(임시 카드 삽입, 바꾼 색 등)하고 선택을 푼다.
- 첫 메모에서 `<`, 마지막 메모에서 `>`는 기존 탐색 메시지(`Prev memo does not exist.` 등)만 띄우고 선택을 유지한다.
- 편집 중에는 두 키가 편집기에 글자로 들어간다.
- 편집 권한이 없으면 화면 이동과 탐색 연번만 바뀌고 선택은 하지 않는다. 선택이 생기지 않으므로 누를 때마다 첫·마지막 메모로 간다.

## 카드 삭제

카드가 선택 상태일 때 macOS는 `Ctrl + D`, 그 밖의 OS는 `Delete`로 그 카드의 삭제 확인창을 연다. 툴바 삭제 버튼과 같은 `openDeleteDialog`를 부르므로 확인 후 삭제되는 흐름도 같다.

- 네 카드 훅(`useMemoCard`, `useImageCard`, `useTableCard`, `useMermaidCard`)이 선택 상태에서만 `useCardKeyboard`에 `onDelete`를 넘긴다. 편집 중에는 넘기지 않아 Ctrl + D(macOS 앞글자 지우기)와 Delete가 편집기에 그대로 간다.
- 플랫폼은 `shared/platform.ts`의 `isApplePlatform(navigator.userAgent)`로 가른다. Help 단축키 라벨(`getHelpShortcut`)과 같은 기준이다.
- macOS는 한글 입력 중에도 받도록 `event.code === "KeyD"`로 본다. Windows의 Ctrl + D는 브라우저 북마크와 다른 앱의 복제 단축키와 겹쳐 쓰지 않는다.
- `Cmd`, `Alt`, `Shift` 조합, Windows의 `Ctrl + Delete`, 키 반복, 입력 요소 안에서 누른 키, 이미 처리된 이벤트는 무시한다. 확인창이 열리면 카드 키보드가 꺼진다.
- 그룹 선택은 대상이 아니다.

## 입력 보호

- 카드가 활성(선택·편집)이거나 메뉴, About·Markdown·메모 정렬·AI 패널이 열린 동안 훅을 비활성화한다. 선택된 카드에서의 `<`·`>`는 위의 카드 키보드가 처리한다.
- 이벤트 대상과 현재 포커스가 input, textarea, select, contenteditable 또는 CodeMirror 안이면 무시한다.
- `Ctrl`, `Meta`, `Alt` 조합, 키 반복, IME 조합 중(`isComposing`)인 키와 이미 처리된 이벤트는 무시한다. `Shift` 조합은 `<`·`>`만 받는다.
- IME가 처리 중인 키(`keyCode === 229`)는 입력 요소 안에서만 무시한다. 입력 요소 밖에서는 글자 조합이 일어나지 않으므로 단축키로 판정한다.

## 한글·일본어 자판

키는 `event.key` 대신 `getShortcutKey(event)`(`shared/shortcut-key.ts`)로 판정한다.

- `key`가 영문 한 글자면 그대로 쓴다. AZERTY 같은 영문 자판은 자판 배치를 따른다.
- 아니면(`ㅡ`, `も`, `Process` 등) 물리 키 `code`를 미국 자판 기준 글자로 바꾼다. `KeyM` → `m`, `Digit1` → `1`, `Shift + Comma` → `<`, `Shift + Period` → `>`.
- `Escape`·`Enter`·`Delete` 같은 이름 키는 그대로 둔다.

보드 단축키, 카드 키보드(`<`·`>`, macOS `Ctrl + D`), Help(`Ctrl/⌘ + Shift + P`), Drive 저장(`Ctrl/⌘ + S`)이 같은 함수를 쓴다. 메모·표 편집기의 단축키는 엔진이 물리 키로 판정한다.
- `aria-modal=true` 또는 열린 dialog가 있으면 배경 보드를 조작하지 않는다.
- 등록된 명령만 기본 키 동작을 막고 실행한다. 갱신·언마운트 시 리스너를 해제한다.

Free의 Help 단축키 Ctrl/⌘ + Shift + H는 앱의 별도 훅이다. 보드 Undo/Redo에는 이 구현에서 새 키 조합을 추가하지 않았다.

검증: `packages/ui/tests/useBoardShortcuts.test.ts`, `packages/ui/tests/useCardKeyboard.test.ts`, `apps/free/tests/unit/useBoardMemoFocus.test.ts`, `apps/free/tests/unit/cardHooks.test.ts`, `apps/free/tests/e2e/board-shortcuts.spec.ts`.
