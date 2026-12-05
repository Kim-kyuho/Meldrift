# Markdown 임포트 상세설계

소스: `packages/board-data/src/board-markdown-import.ts`, `packages/board-data/src/table-fit.ts`, `packages/board-data/src/board-scatter.ts`, `packages/ui/src/features/persistence/board-import-kind.ts`, `packages/ui/src/features/markdown/BoardMarkdownImporter.tsx`, `packages/ui/src/features/board/BoardControls.tsx`

## 목적

기존 `Markdown Editor`([markdown-export.md](./markdown-export.md))의 역방향으로, `.md` / `.markdown` 파일을 불러와 ATX 헤딩(`#`~`######`) 단위 메모 카드와 표(Table)·Mermaid 카드로 자동 변환·배치한다.

## 관심사의 분리

단일 `Import` 메뉴([BoardMenu.tsx](../../packages/ui/src/features/board/BoardMenu.tsx))와 단일 파일 입력(`<input aria-label="Import board database">`)을 유지하되, 내부 처리는 4개 계층으로 완전히 분리한다.

1. **포맷 판별 (`board-import-kind.ts`)**: 파일 앞 16바이트의 SQLite 매직 헤더(`"SQLite format 3\0"`)를 우선 확인하고, 아니면 확장자(`.md`, `.markdown`, `.mdown`, `.mkd`)·MIME(`text/markdown`)으로 `"markdown"`과 `"sqlite"`를 분기한다. 둘 다 아니면 `"unsupported"`이고, `BoardControls`가 가져오지 않고 "The selected file is not a SQLite save file or a Markdown (.md) file."을 띄운다.
2. **SQLite 전담 (`useBoardFileTransfer.ts`)**: SQLite 파일 읽기·검증·내보내기·초기화만 담당하며 Markdown 로직을 포함하지 않는다.
3. **Markdown 전담 컴포넌트 (`BoardMarkdownImporter.tsx`)**: 선택된 `.md` 파일 크기 제한(2 MiB), UTF-8 디코딩, `importMarkdownToBoard` 호출, 기존 콘텐츠 존재 시 `ConfirmDialog` 요약 확인, `onCommit` / 에러 메시지 전달을 독립적으로 관리한다.
4. **순수 파싱·배치 계층 (`board-markdown-import.ts`)**: DOM·React에 의존하지 않는 순수 TypeScript 파이프라인.

## 변환 및 배치 규칙

- **메모 분리**: 펜스 코드 블록(`` ``` `` / `~~~`) 밖의 ATX 헤딩(`#`~`######`)마다 새 메모 카드를 생성하고 순서대로 `sortOrder = 1, 2, ...`를 부여한다.
- **표 추출**: GFM 파이프 표(헤더 + 구분선 + 본문 행)를 추출해 `tableSourceSchema`로 검증한다(`\|`, `<br>` 언이스케이프).
- **표 크기 맞춤(`fitTableToContent`)**: 처음 렌더링할 때부터 모든 열과 행이 보이도록 셀 글자 폭으로 열 너비와 행 높이를 어림해 표에 넣는다.
  - 열 너비는 셀 글에 맞추되 최대 280px이고, 그보다 긴 글은 줄바꿈된 줄 수만큼 행 높이(`row.height`)를 늘린다. 한 줄짜리 행은 높이를 넣지 않는다.
  - 열 이름은 표 엔진이 줄바꿈하지 않고 말줄임표로 자르므로, 280px과 상관없이 이름이 다 보이는 너비를 준다.
  - 줄 수는 공백에서 줄을 바꾸고 긴 낱말은 글자 단위로 자르는 브라우저 줄바꿈을 흉내 내 센다. 글자 폭은 넉넉하게 잡는다(전각 14px, 영문 대문자·숫자 9px, 그 밖의 영문 7px, 공백 4px). 표 글꼴(LINE Seed)은 앱에 들어 있지 않아 OS마다 대체 글꼴이 다르기 때문이다. 그래서 macOS에서는 줄바꿈 경계에 걸린 행이 한 줄 정도 높게 잡힐 수 있다.
  - 카드 크기는 `42 + 열 너비 합`(최소 360) × `94 + 행 높이 합`이다. 카드 최소 높이(`getTableCardMinHeight`)도 행 높이 합이라 나중에 줄여도 내용이 잘리지 않는다.
- **Mermaid 추출**: 언어 태그가 `mermaid`인 닫힌 펜스 블록을 `BoardMermaid`로 추출한다. 일반 코드 블록은 메모 본문에 유지한다.
- **HTML 변환 및 보안**: 남은 메모 Markdown은 `@meldrift/markdown-engine`의 `compileMarkdown()`으로 변환해 모든 원시 HTML을 이스케이프한다.
- **75px 코너 연결 배치**:
  - 첨부 수(1~4개)에 따라 `TR`, `TR/BR`, `TR/BL/BR`, `TL/TR/BL/BR` 슬롯에 24px 간격(`<= cornerLinkRadius(75px)`)으로 비겹침 배치해 `compileBoardMarkdown`의 `TL → TR → BL → BR` 순서와 100% 일치시킨다.
  - 위·아래 첨부가 함께 있으면 위쪽 첨부 아래 끝과 아래쪽 꼭짓점 사이를 `cornerLinkRadius + 24px`(99px) 이상 띄운다. 그래야 z가 더 높은 위쪽 첨부가 아래쪽 꼭짓점 반경에 잡혀 아래쪽 첨부의 연결을 가로채지 않는다. Markdown Editor 섹션 배치(`placeChangedSections`)도 같은 규칙을 쓴다.
  - 한 섹션에 첨부가 5개 이상이면 4개 단위로 연속 메모 카드(`<제목> (2)`)를 자동 분할해 모든 카드를 연결한다.
- **자유 배치(`board-scatter.ts`의 `findSectionPosition`)**: 섹션(메모 + 첨부 묶음)을 일렬로 쌓지 않고, 문서 순서대로 앞 섹션 근처에 무작위로 이어 놓는다.
  - **첫 섹션**: 묶음 전체(첨부 포함)가 보드 왼쪽·위 가장자리에서 400px 안쪽에 오게 둔다. 왼쪽에 첨부가 붙으면 메모는 그만큼 더 안쪽에 놓인다.
  - **간격 범위**: 다음 섹션은 앞 섹션 묶음과의 빈 간격(가로·세로 간격 중 큰 값)이 279~600px인 자리에 둔다. 최소값 279px(`scatterMinGap + 200`)은 앞 섹션뿐 아니라 이미 놓인 모든 카드에 지킨다. 모든 섹션에 연쇄로 적용한다.
  - **방향**: 앞 섹션 메모 중심을 지나는 십자선으로 나눈 네 사분면(왼쪽 위·오른쪽 위·왼쪽 아래·오른쪽 아래) 중 왼쪽 위에는 메모 중심이 들어가지 않는다. 또 묶음 중심이 앞 섹션 묶음 중심보다 왼쪽이면, 묶음 위 끝이 앞 섹션 묶음 아래 끝보다 아래에 와야 한다. 마찬가지로 묶음 중심이 앞 섹션 묶음 중심보다 위면, 묶음 왼쪽 끝이 앞 섹션 묶음 오른쪽 끝보다 오른쪽에 와야 한다. 왼쪽으로 갈 때는 항상 아래 줄로 내려가고, 위로 갈 때는 항상 오른쪽 칸으로 넘어간다.
  - **자리 고르기**: 조건을 만족하는 후보를 무작위로 최대 6개 뽑아 첫 섹션 자리에 가장 가까운 곳을 고른다. 왼쪽 위만 막으면 섹션이 이어질수록 오른쪽 아래로 흘러가 보드 끝에 닿기 때문이다. 이때 그 다음 섹션이 같은 규칙으로 들어갈 빈자리가 남는 후보를 먼저 고른다(한 단계 미리 보기). 앞 섹션이 이미 놓인 카드에 둘러싸여 600px 안에 자리가 없어지는 일을 줄인다.
  - **예비 경로**: 600px 안에 자리가 없으면 간격 상한을 1200px, 2400px로 넓혀 찾고, 그래도 없으면 보드 전체에서 방향을 지키며 앞 섹션에 가장 가까운 자리를 찾는다. 방향 조건 때문에 섹션은 왼쪽 위로 되돌아가지 못하므로, 긴 문서는 보드 오른쪽 아래 끝에 닿는다. 그러면 방향 조건 없이 첫 섹션 자리에 가까운 빈자리에서 다시 이어 간다. 마지막에는 간격 하한 없이 `scatterMinGap`(`cornerLinkRadius + 4`, 79px)만 지켜 찾는다. 79px은 다른 메모 꼭짓점과 잘못 연결되지 않게 하는 최소 간격이다. 그래도 없으면 그 섹션을 버리고 `droppedSections`에 센다. 첨부가 0~3개인 섹션으로 시험하면 35번째 섹션 무렵부터 보드 끝에 닿는다.
  - **같은 문서**: 난수 시드가 Markdown 내용이라(`createSeededRandom`) 같은 문서는 같은 배치가 된다. 문서 순서는 메모 `sortOrder`가 정하므로 자리와 상관없다.
- **저장 및 이력**: `BoardMarkdownImporter`가 `onCommit(snapshot)`을 호출하면 `BoardControls`의 `replaceBoard`가 즉시 `flushSave()`를 실행하고 `useBoardHistory`가 단일 이력으로 기록해 Undo 복원을 지원한다.
