# Meldrift Beta 3.0 문서

Meldrift는 같은 보드 기능을 두 Edition으로 배포한다. 두 Edition이 공유하는 것과 각자 다른 것을 폴더로 갈라 둔다.

| 폴더 | 서술 대상 | 소스 위치 |
| --- | --- | --- |
| `shared/` | 두 Edition이 함께 쓰는 컴포넌트와 훅 | `packages/**` |
| `plus/` | Plus Edition 고유 화면과 서버 기능 | `apps/plus/**` |
| `free/` | Free Edition 고유 저장 구조와 화면 | `apps/free/**` |

## 소스 경로 표기

Meldrift는 npm workspace 모노레포라 문서에서 경로를 두 가지 형태로 쓴다.

- **앱이 소유한 코드**는 그 앱 기준 상대경로로 쓴다. `plus/` 문서의 `features/board/BoardClient.tsx`는 `apps/plus/features/board/BoardClient.tsx`를, `free/` 문서의 같은 표기는 `apps/free/features/board/BoardClient.tsx`를 가리킨다.
- **공유 코드**는 저장소 루트 기준 전체 경로로 쓴다. 예: `packages/ui/src/features/memo/MemoCard.tsx`

`app/`에는 Next.js 페이지와 API 진입점을 두고, 앱 전용 화면·훅·로직은 `features/`에서 기능별로 모은다. Plus의 공통 DB 연결과 스키마는 `apps/plus/lib/db/`에 둔다.

공유 패키지는 다섯이다.

| 패키지 | 담는 것 |
| --- | --- |
| `@meldrift/core` | 프레임워크에 기대지 않는 규칙과 스키마 — 카드 타입, 메모 순서, 획 데이터, 표 소스, AI 보드 계획, WebRTC 직접 연결 |
| `@meldrift/ui` | 두 Edition이 함께 쓰는 React 컴포넌트와 훅 (협업 UI, Help·튜토리얼, Markdown 임포터 포함) |
| `@meldrift/board-data` | 보드 데이터 — 브라우저 SQLite·IndexedDB, 스냅샷 타입과 검증, 변경분·원격 패치, 이미지 변환, Markdown 컴파일·임포트 |
| `@meldrift/ai` | 어시스턴트 본체 — 도구 정의, Gemini 호출, 프롬프트 뼈대 |
| `@meldrift/drive-auth` | Google Drive 서버 연결 — OAuth 코드 교환, 토큰 갱신, 암호화 세션 쿠키. 두 Edition의 `/api/drive/session`이 같은 핸들러를 쓴다 |

`@meldrift/ui`는 보드 화면과 React 훅을 조립하고, `@meldrift/board-data`는 데이터·저장·변환을 제공한다. 의존 방향은 `ui → board-data → core`다. `@meldrift/drive-auth`는 서버 전용이며 다른 공유 패키지에 기대지 않는다. 앱의 Route Handler와 Explorer 페이지(설정 여부 확인)에서만 가져다 쓴다.

두 Edition의 앱(`apps/free`, `apps/plus`)에 남은 것은 **껍데기와 저장 방식**뿐이다. 보드 화면은 양쪽이 같은 `BoardClient`를 쓴다.

## 두 Edition이 갈리는 지점

| 영역 | Plus | Free |
| --- | --- | --- |
| 저장소 | 공통 SQLite·IndexedDB → Neon PostgreSQL | 공통 SQLite·IndexedDB |
| 로컬 저장 단위 | 보드 전체, 추가 변경이 없는 150ms 후 | 같다 |
| 서버 저장 단위 | `delta` 보드의 변경 필드·획·새 자산 청크, 로컬 저장 성공 후 3초 | 서버 저장 없음 |
| 보드 수 | 여러 개, 관리자 목록 관리 | 하나(`boardId = 1`) 고정 |
| 인증 | 세션 쿠키 로그인, 권한 플래그 | 없음. 카드 편집 권한 개념도 없다 |
| 이미지 | 로컬 BLOB + 서버의 불변 자산·바이너리 청크 | 로컬 BLOB |
| 반출입 | Markdown·이미지 ZIP + SQLite Export·Reset + 단일 Import(SQLite / Markdown 자동 분기). 파일 조작은 인증·권한 검사 | 같은 파일 기능, 인증 없음 |
| AI 잠금 | 승인된 로그인 사용자 + AI 비밀번호·서명 쿠키 | AI 비밀번호·서명 쿠키 |
| 보드 미리보기 | 있음(PNG/WebP를 Neon `board_previews`에 저장, 구 공개 보드만 Cloudinary 호환) | 없음 |
| Google Drive | [Drive Explorer](./shared/drive-explorer.md) `/plus/explorer`. 보드 목록에서 진입, Plus 계정과 무관하게 브라우저 단위로 연결 | 같은 화면 `/explorer`. 보드 메뉴에서 진입 |
| 동시 접근 | 공동 편집자(`board_members`)와 [실시간 협업](./plus/live-collaboration.md): 기존 Live 주소에서 자동 P2P 입장, 커서·잠금·원격 반영. 계정당 활성 세션 하나 | [사용자 호스트 Live](./p2p-live-collaboration.md): 설정이 켜진 경우 최대 8명, 초대 링크와 WebRTC 직접 연결 |

Plus의 현재 저장 경로는 [변경분 동기화](./plus/change-sync.md)다. `snapshot` 모드 보드는 [기존 전체 파일 업로드](./plus/board-snapshot.md)를 유지하며, 전환한 `delta` 보드에는 그 경로로 다시 쓰지 않는다. 구 카드별 쓰기 API는 차단되어 있고 신규 이미지 카드는 Cloudinary에 올리지 않는다.

## 공통 추가 사양

- [Undo/Redo](./shared/board-history.md): 하단 중앙 버튼, 최근 50개 객체 작업, 드로잉·Import·Reset 복원. 새로고침 시 초기화.
- [보드 단축키](./shared/board-shortcuts.md): 모드 토글 `1`·`2`, 카드 생성 `m`·`i`·`t`·`d`, 입력·편집·모달 보호.
- [다중 선택](./shared/board-selection.md): 카드 그룹 이동·삭제와 한 번의 이력 기록.
- [Mermaid 편집](./shared/mermaid-card.md): 34종 Meldrift Diagram Engine, 데스크톱 패널 최소화·도형 팔레트, 모바일 하단 편집기와 툴바 여백, 노드 조작·SVG 영역 자동 맞춤·Rnd 배율 조절.
- [표 크기](./shared/table-card.md): 가용 영역 채우기와 전체 행 수에 따른 최소 높이.
- [이미지](./shared/image-card.md): 드롭·투명도 보존·바이너리 복원.
- [Google Drive Explorer](./shared/drive-explorer.md): Drive의 Markdown을 캔버스로 열고 저장, `drive.file` 권한, 로컬 초안과 충돌·중단 복구.
- [About](./shared/about-page.md)·[정책 페이지](./free/legal-pages.md): 로그인 없이 보는 공개 소개, 개인정보처리방침, 이용약관.

## 어디서부터 읽나

| 알고 싶은 것 | 문서 |
| --- | --- |
| 보드 화면이 어떻게 조립되나 | [shared/board-client.md](./shared/board-client.md) |
| 저장 예약과 Export·Import·Reset은 어떻게 도나 | [shared/board-controls.md](./shared/board-controls.md) |
| Markdown 임포트와 75px 코너 자동 배치는 어떻게 도나 | [shared/markdown-import.md](./shared/markdown-import.md) |
| Help와 인터랙티브 튜토리얼 구조 | [shared/help-modal.md](./shared/help-modal.md), [shared/interactive-tutorial.md](./shared/interactive-tutorial.md) |
| 이전 스냅샷 보드는 어떻게 저장하나 | [plus/board-snapshot.md](./plus/board-snapshot.md) |
| Plus가 변경분만 어떻게 올리나 | [plus/change-sync.md](./plus/change-sync.md) |
| 여러 사람이 같은 보드를 어떻게 함께 편집하나 | [plus/live-collaboration.md](./plus/live-collaboration.md) |
| Free 초대형 Live와 Plus 자동 입장 설계 | [p2p-live-collaboration.md](./p2p-live-collaboration.md) |
| 브라우저 SQLite가 어떻게 도나 | [shared/browser-database.md](./shared/browser-database.md) |
| 보드 값의 형태와 검증 | [shared/board-state.md](./shared/board-state.md) |
| Google Drive 문서를 어떻게 열고 저장하나 | [shared/drive-explorer.md](./shared/drive-explorer.md) |
| 전체 아키텍처와 기능 | [meldrift-basic-design.md](./meldrift-basic-design.md) |
| 과거 상태를 어떻게 복원하나 | [shared/board-history.md](./shared/board-history.md) |

## 그 밖의 문서

- `meldrift-basic-design.md`: 전체 동작과 아키텍처
- `snippets/`: 구현 패턴
- `DB/`: Plus 데이터베이스 스키마 참조
- `playwright-testing.md`: e2e 테스트 규약
