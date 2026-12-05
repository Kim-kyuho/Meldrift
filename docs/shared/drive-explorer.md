# Google Drive Explorer 상세설계

소스: `packages/ui/src/features/explorer/DriveExplorer.tsx`, `packages/ui/src/features/explorer/ExplorerTree.tsx`, `packages/ui/src/features/explorer/ExplorerWorkspace.tsx`, `packages/ui/src/features/explorer/ExplorerDialog.tsx`, `packages/ui/src/features/explorer/useDriveProject.ts`, `packages/ui/src/features/explorer/drive-project.ts`, `packages/ui/src/features/explorer/drive-api.ts`, `packages/ui/src/features/explorer/drive-auth.ts`, `packages/ui/src/features/explorer/drive-session.ts`, `packages/ui/src/features/explorer/drive-drafts.ts`, `packages/drive-auth/src/server.ts`, `apps/free/app/explorer/page.tsx`, `apps/plus/app/explorer/page.tsx`, `apps/free/app/api/drive/session/route.ts`, `apps/plus/app/api/drive/session/route.ts`

## 목적

사용자의 Google Drive에 있는 Markdown 파일을 Meldrift 캔버스로 열어 편집하고 다시 Drive에 저장한다. Drive의 `.md` 파일이 원본이고, 캔버스 배치는 숨김 폴더의 SQLite 파일로 따로 보관한다. 누가 Drive에서 Markdown을 직접 고쳐도 다음에 열 때 그 내용을 다시 가져온다.

Meldrift 서버는 Drive 파일을 저장하지 않는다. 파일 요청은 브라우저가 Google에 직접 보내며, 서버는 OAuth 코드 교환과 토큰 갱신만 맡는다. Plus DB와 AI 어시스턴트에도 Drive 내용을 보내지 않는다.

## 진입 경로

| Edition | 화면 | 진입점 |
| --- | --- | --- |
| Free | `/explorer` | 보드 메뉴의 `Connect Google Drive` (`features/board/BoardMenu.tsx`의 `showExplorer`) |
| Plus | `/plus/explorer` | 보드 목록 상단의 `Connect Google Drive` 링크 (`features/board-list/BoardList.tsx`) |

두 페이지는 같은 `DriveExplorer`를 렌더링한다. 페이지가 `clientId`(`NEXT_PUBLIC_GOOGLE_DRIVE_CLIENT_ID`)와, 서버 연결이 설정된 경우에만 `sessionEndpoint`를 넘긴다. Plus 페이지는 로그인 여부를 검사하지 않는다.

## 연결 방식

`sessionEndpoint` 유무로 두 방식 중 하나를 쓴다.

| 방식 | 조건 | 토큰 위치 | 새로고침 후 |
| --- | --- | --- | --- |
| 서버 연결 유지 | `persistentDriveEnabled()`가 참 (환경변수 4개가 모두 유효) | refresh token은 암호화 쿠키, access token은 메모리 | 자동 재연결 |
| 팝업 토큰 | `clientId`만 있음 | access token만 메모리 | 다시 연결 |

권한은 두 방식 모두 `drive.file` 하나다. 앱이 만들었거나 사용자가 허용한 파일에만 접근한다.

### 서버 연결 유지

1. `Connect Google Drive` → `POST {sessionEndpoint} { action: "start" }`. 서버가 64자 hex `state`를 만들어 `__Host-meldrift-drive-state` 쿠키(10분, `SameSite=Lax`)에 넣고 Google 인증 URL을 돌려준다. `access_type=offline`, `prompt=consent`로 매번 refresh token을 받는다.
2. 클라이언트는 URL 출처가 `https://accounts.google.com`인지 확인한 뒤 이동한다. 이때 `leavingForDrive`를 세워 `beforeunload` 경고를 건너뛴다.
3. Google이 `GET {sessionEndpoint}?code&state`로 돌아오면 `state`를 쿠키와 `timingSafeEqual`로 비교하고 코드를 교환한다. `drive.file` 범위와 refresh token이 모두 있어야 성공이다.
4. `{ id, refreshToken, expiresAt }`를 AES-256-GCM으로 암호화해 `__Host-meldrift-drive` 쿠키(365일, `HttpOnly`, `Secure`, `SameSite=Strict`)에 넣는다. AAD는 `쿠키 이름:clientId:origin`이라 다른 설정의 서버에서는 풀리지 않는다.
5. `{basePath}/explorer`로 303 이동한다. 실패하면 `?drive=invalid-state|denied|no-access|failed`를 붙이고, 화면은 이 값을 지운 뒤 오류 문구를 띄운다.

화면을 열 때마다 `resume`을 보낸다. 서버가 쿠키를 풀어 refresh token으로 access token을 받아 `{ accessToken, expiresIn, connectionId }`로 돌려준다. 클라이언트는 만료 30초 전에 다시 `resume`을 보내며, 이때 처음 받은 `connectionId`를 함께 보낸다. 다른 탭에서 새로 연결해 쿠키가 바뀌었으면 204가 돌아오고 `DriveError(401)`로 만료 처리한다.

### 세션 API (`/api/drive/session`, Plus는 `/plus/api/drive/session`)

| 요청 | 동작 | 응답 |
| --- | --- | --- |
| `GET ?code&state` | OAuth 콜백 | 303 → `{basePath}/explorer` |
| `POST { action: "start" }` | `state` 쿠키 발급 | `{ authorizationUrl }` |
| `POST { action: "resume", connectionId? }` | 토큰 갱신 | `{ accessToken, expiresIn, connectionId }` / 연결 없음 204 / Google 오류 502 |
| `POST { action: "disconnect" }` | 두 쿠키 삭제 | 204 |

- 모든 응답에 `Cache-Control: no-store`를 붙인다.
- POST는 `Origin`이 `GOOGLE_DRIVE_OAUTH_ORIGIN`과 같고 `X-Requested-With: Meldrift` 헤더가 있어야 한다. 아니면 403.
- 설정이 없으면 GET·POST 모두 503.
- Google이 `invalid_grant`를 돌려주면(사용자가 Google 쪽에서 권한 회수) 세션 쿠키를 지우고 204로 답한다.
- 토큰 요청은 `redirect: "error"`, 8초 타임아웃이다.

### 팝업 토큰

Google Identity Services 스크립트(`accounts.google.com/gsi/client`)를 한 번만 불러온 뒤 `initTokenClient`로 팝업을 연다. 받은 토큰의 `scope`에 `drive.file`이 있어야 한다. 팝업을 닫으면 `Google Drive connection cancelled.`를 띄운다.

## Drive 저장 구조

폴더는 이름이 아니라 `appProperties.meldriftRole`로 찾는다. 사용자가 폴더 이름을 바꿔도 같은 폴더를 계속 쓴다. 단, 이미지 폴더는 Markdown 상대 경로가 `./image/`라서 이름이 `image`여야 한다.

```text
내 드라이브
└ Meldrift/                                meldriftRole=workspace
   ├ .meldrift/                             meldriftRole=metadata
   │  └ canvases/                           meldriftRole=canvases
   │     └ {문서 fileId}.sqlite              documentId, markdownRevision, incompleteImport
   ├ notes.md
   ├ image/                                 meldriftRole=images
   │  └ image-{assetId}.{jpg|png|webp}       assetId
   └ Project/
      ├ plan.md
      └ image/                              문서가 있는 폴더마다 하나
```

- 처음 연결하면 `openDriveWorkspace`가 `Meldrift`, `.meldrift`, `canvases`를 순서대로 찾고, 없으면 만든다.
- 같은 역할의 파일이 둘 이상이면 `Multiple matching Meldrift files were found in Google Drive.`로 멈춘다(`unique`).
- 새 파일·폴더는 `generateIds`로 ID를 먼저 받아 만든다. 생성 요청이 5xx, 409 또는 네트워크 오류로 끝나면 그 ID를 다시 조회해, 이미 만들어졌으면 그 파일을 쓴다(`recoverCreate`). 재시도해도 중복이 생기지 않는다.
- 파일 판(revision)은 `headRevisionId` → `sha256Checksum` → `version` 순으로 쓴다.

### 목록 규칙

`listDriveChildren`은 사용자 폴더(`meldriftRole`가 없는 폴더)와 `.md`·`.markdown` 파일만 보여 준다. Google Docs 형식(`application/vnd.google-apps.*`)은 이름이 `.md`로 끝나도 제외한다. 이름은 숫자를 고려해 정렬한다. 하위 폴더는 트리에서 펼칠 때 처음 한 번 읽는다.

## 문서 열기

`openFile`은 아래 순서로 판단한다.

1. **로컬 초안이 있으면** 초안을 연다. Drive 파일이 휴지통에 있으면 거부한다. `Local draft restored`를 띄우고, 초안이 저장 전 상태이므로 `dirty`로 시작한다.
2. **캔버스의 `markdownRevision`이 현재 Markdown 판과 같으면** 캔버스를 복원한다. 캔버스 SQLite는 이미지 바이트 없이 참조(`references`)만 담고 있어, 문서 폴더의 `image/`에서 `assetId`로 이미지를 받아 채운다.
3. **그 밖에는** Markdown을 받아(UTF-8 엄격 디코딩, 2 MiB 이하) 판을 다시 확인한 뒤 `importMarkdownToBoard`로 새 캔버스를 만든다. 보드 제목은 파일 이름이다.
   - 예전 캔버스가 있었으면 `previousCanvas`로 남기고 `The Markdown changed on Drive. The previous canvas was not loaded.`를 띄운다. `Restore previous canvas`로 되돌릴 수 있다.
   - 임포트에서 버려진 섹션이 있으면 `incompleteImport`가 켜지고, 원본 Markdown 저장을 막는다. 캔버스 저장만 할 수 있다.

`Reload Drive version`은 로컬 초안을 무시하고 2·3번으로 다시 연 뒤 초안을 지운다.

## 로컬 초안

| 항목 | 값 |
| --- | --- |
| 저장소 | IndexedDB `meldrift-drive-explorer`, object store `drafts` |
| 키 | `[Drive permissionId, 파일 ID]` |
| 값 | `DriveDraft` — `snapshot`, `markdownRevision`, `canvasRevision`, `incompleteImport`, `attempt` |

- 변경이 있고 편집 중이 아니며 다른 작업이 돌고 있지 않으면 150ms 뒤 초안을 쓴다.
- 다른 문서 열기, 연결, 해제, 생성, 이름 변경, 이동 전에는 `keepDraft`로 먼저 초안을 쓴다.
- 저장 성공, `Reload Drive version`, 문서 휴지통 이동 후에는 초안을 지운다.
- 변경이 있거나, 작업 중이거나, 카드 편집 중이면 페이지를 떠날 때 `beforeunload` 경고를 띄운다.
- 카드 편집이 끝나지 않은 상태(`blocked`)에서는 열기·저장을 막는다(`Finish editing before opening or saving a document.`).

## 저장

`Save to Google Drive`(보드 메뉴, `Ctrl/⌘ + S`)는 Markdown과 캔버스를 함께 저장한다. `Save canvas`는 캔버스만 저장한다(`canvasOnly`).

`saveDriveDocument` 순서:

1. 현재 초안을 IndexedDB에 체크포인트로 쓴다.
2. Markdown 메타데이터 조회, 캔버스 조회, 스냅샷 인코딩(이미지 바이트 제외)을 병렬로 한다.
3. 충돌을 검사한다. 하나라도 걸리면 `The Drive file changed. Download the local draft or reload the Drive version.`
   - Markdown 판이 초안과 다르다. 단, 저장된 해시가 직전 시도의 `attempt.markdownDigest`와 같으면 이 클라이언트가 쓴 것이므로 통과한다.
   - 캔버스 판이 초안과 다르다. `attempt.canvasDigest`로 같은 예외를 둔다.
   - Markdown이 휴지통에 있거나, `.md`가 아니거나, 부모 폴더가 바뀌었다.
4. 크기와 권한을 확인한다. 캔버스 50 MiB 이하, `canModifyContent`(캔버스만 저장할 때는 생략).
5. **이미지 업로드** (`pushImages`): 바이트가 있는 이미지를 문서 폴더의 `image/`에 `image-{assetId}.{확장자}`로 올린다. 이미 있으면 SHA-256과 이름이 같아야 한다.
6. Markdown 판을 한 번 더 확인한다.
7. **Markdown 쓰기**: `buildBoardDocumentSections` → `renderBoardMarkdownSections`로 만들고, 이미지 경로는 `./images/image-{imageId}.png`를 `./image/image-{assetId}.{확장자}`로 바꾼다. 2 MiB 이하여야 한다. 내용 해시가 Drive와 같으면 쓰지 않는다. 쓰기 직전 `attempt.markdownDigest`를 체크포인트한다.
8. **캔버스 쓰기**: 캔버스 판을 다시 확인한다. 해시와 `markdownRevision`이 모두 같으면 건너뛴다. 쓰기 직전 `attempt.canvasDigest`를 체크포인트하고, `{문서 fileId}.sqlite`를 갱신하거나 새로 만든다.
9. 성공하면 `attempt`를 비우고 초안을 지운다.

Markdown은 썼는데 캔버스 쓰기가 401이 아닌 이유로 실패하면 `PendingDriveCanvasError`(`Markdown saved; canvas pending. Save again to retry.`)를 던진다. 다시 저장하면 3번의 해시 비교로 직전 시도를 이어받는다.

## 파일 조작

| 동작 | 대상 | 규칙 |
| --- | --- | --- |
| New Markdown / New folder | 선택한 폴더 | 이름 검증 후 생성. Markdown은 `.md`를 붙이고 빈 파일로 만든 뒤 바로 연다 |
| Rename | 폴더 또는 **열려 있는 문서** | `canRename` 필요. 루트와 Meldrift 시스템 폴더는 불가 |
| Move | 트리 끌어 놓기(터치는 길게 누른 뒤 끌기), 툴바의 Meldrift 폴더 버튼에 놓기 | 아래 참조 |
| Move to Trash | 열려 있는 문서 또는 선택한 폴더 | Drive 휴지통으로 보낸다. 영구 삭제하지 않는다 |

이름 검증(`normalizeDriveName`): 빈 값, `.`, `..`, `/`·`\`·제어 문자를 막는다. 폴더 이름으로 `.meldrift`, `image`는 쓸 수 없다.

이동(`moveDriveEntry`):

- 대상은 Meldrift 트리 안의 폴더여야 한다. 조상을 따라 올라가며 루트에 닿는지, 순환이 없는지 확인한다.
- 폴더는 그대로 옮긴다.
- 문서는 먼저 참조 이미지(Markdown의 `./image/...` 링크와 캔버스의 `assetId`)를 대상 폴더의 `image/`로 **복사**한 뒤 문서를 옮긴다. 대상에 같은 이름이나 같은 `assetId`의 다른 이미지가 있으면 거부한다. 원래 폴더의 이미지는 남는다.
- 캔버스는 파일 ID로 연결되므로 옮기지 않는다.

터치 끌기(`useExplorerTouchDrag`): headless-tree의 끌어 놓기는 HTML5 끌기 이벤트만 쓰는데 터치 입력은 이 이벤트를 내지 않는다. 그래서 터치는 따로 처리한다.

- 400ms 길게 누르면 끌기를 시작한다. 그 전에 8px 넘게 움직이거나 두 번째 손가락이 닿으면 스크롤로 보고 취소한다.
- 끄는 동안 `touchmove`를 막아 목록이 스크롤되지 않게 하고, 손가락 아래 `data-drop-target` 요소를 놓을 대상으로 잡는다. 트리 항목은 파일 ID, 툴바의 Meldrift 폴더 버튼은 루트(`""`)를 가진다.
- 끌기 가능 여부, 놓기 가능 여부, 놓은 뒤 처리는 트리 설정의 `canDrag`·`canDrop`·`onDrop`을 그대로 써서 마우스 끌기와 규칙이 같다.
- 끄는 항목은 흐리게, 놓을 수 있는 대상은 테두리로 표시한다. 놓은 뒤의 click은 막아 항목이 열리지 않게 한다.
- 길게 누르는 동안 브라우저 기본 끌기(`dragstart`)는 취소해 두 방식이 겹치지 않게 한다.

폴더를 휴지통으로 보내면 캐시된 하위 항목을 트리에서 지우고, 열려 있는 문서가 그 안에 있으면 닫는다.

## 편집 화면

`ExplorerWorkspace`가 공통 `BoardWorkspace`를 아래 설정으로 띄운다.

| 설정 | 값 | 이유 |
| --- | --- | --- |
| `embedded` | 참 | Markdown 분할 화면을 화면 폭(`w-screen`) 대신 사이드바를 뺀 부모 폭(`w-full`)에 맞춘다 |
| `storage` | 없음 | 저장은 Drive와 로컬 초안이 맡는다 |
| `assistantEnabled` | 거짓 | Drive 내용을 AI로 보내지 않는다 |
| `interactionLocked` / `inert` | 작업 중·대화상자 열림 | 저장 중 편집을 막는다 |
| `onWorkspaceState` | `updateWorkspace` | 현재 스냅샷과 편집 중 여부를 훅으로 올린다. 내용이 바뀌면 지난 작업 알림을 지운다 |
| `BoardMenu.fileActions` | 거짓 | Export·Import·Reset을 숨긴다 |
| `BoardMenu.driveSave` | 저장 버튼 상태 | `Save to Google Drive` 항목을 추가한다 |

- `Ctrl/⌘ + S`는 IME 조합 중, 키 반복, 모달이 열린 상태에서는 무시한다. 한글·일본어 자판에서도 같은 키 자리로 동작한다(`getShortcutKey`).
- 문서를 열면 사이드바를 숨길 수 있다. 숨기면 왼쪽 위 브랜드 자리에 문서 이름 버튼(`Show Explorer`)이 나타난다. 좁은 화면에서는 사이드바가 캔버스 위에 겹친다.
- footer 상태 문구는 작업 중 `Working...`, 그다음 지난 작업 알림, 없으면 `Local changes` 순이다. 알림은 다음 Drive 작업이나 캔버스 내용 변경 때 지워지므로, 저장 뒤 다시 편집하면 `Local changes`로 돌아간다. 문서를 새로 열 때의 첫 보고는 변경으로 보지 않는다.
- 사이드바가 열려 있으면 알림과 오류는 하단 footer에 남는다. 숨긴 상태에서는 캔버스 위쪽에 띄우고 3.5초 뒤 `dismissMessage`로 지운다(보드의 `BoardMessage`와 같은 시간).
- `Download canvas copy`는 이미지 바이트까지 포함한 `{파일 이름}.sqlite`를 내려받는다.

## 계정과 만료

- 세션 ID는 Drive `permissionId`다. 같은 계정으로 다시 연결하면 열린 문서와 트리를 유지하고, 다른 계정이면 초기화한다. 초안도 계정별로 분리된다.
- Drive가 401을 돌려주면 `expired`가 켜지고 버튼이 `Reconnect Google Drive`로 바뀐다.
- 계정을 바꾼 뒤 늦게 도착한 폴더 응답은 `accountEpoch`로 버린다.

## 환경변수

| 변수 | 필요한 방식 | 용도 |
| --- | --- | --- |
| `NEXT_PUBLIC_GOOGLE_DRIVE_CLIENT_ID` | 둘 다 | OAuth 클라이언트 ID. 없으면 `Google Drive is not configured.` |
| `GOOGLE_DRIVE_CLIENT_SECRET` | 서버 연결 유지 | 코드 교환·토큰 갱신 |
| `GOOGLE_DRIVE_SESSION_KEY` | 서버 연결 유지 | 세션 쿠키 암호화 키. 64자 hex(32바이트) |
| `GOOGLE_DRIVE_OAUTH_ORIGIN` | 서버 연결 유지 | `https://` 출처. 리디렉션 URI의 기준이자 POST `Origin` 검사 값 |

Google Cloud 콘솔의 승인된 리디렉션 URI에는 `{GOOGLE_DRIVE_OAUTH_ORIGIN}/api/drive/session`과 `{GOOGLE_DRIVE_OAUTH_ORIGIN}/plus/api/drive/session`을 등록한다. `GOOGLE_DRIVE_SESSION_KEY`를 바꾸면 기존 연결이 모두 풀린다.

## 알려진 특이사항

- `disconnect`는 브라우저 쿠키만 지운다. Google의 토큰 회수(`oauth2.googleapis.com/revoke`)는 부르지 않으므로, 사용자 Google 계정의 서드파티 액세스 목록에는 Meldrift가 남는다. 개인정보처리방침도 "Disconnecting clears the cookie in that browser"로 같은 범위를 적고 있다.
- Drive 연결은 Plus 계정이 아니라 브라우저에 묶인다. Plus 로그아웃은 Drive 쿠키를 지우지 않는다.
- 단일 도메인 멀티존 배포에서는 Free와 Plus가 같은 `__Host-` 쿠키를 공유하므로 한쪽에서 연결하면 다른 쪽에서도 연결된 상태로 열린다.
- 로컬 `.env.local`에 서버 연결 설정이 있으면 팝업 토큰을 가정한 E2E(`drive-explorer.spec.ts`의 저장·휴지통 시나리오)가 `start` 요청 403으로 실패한다. 로컬에서는 `GOOGLE_DRIVE_OAUTH_ORIGIN="" npx playwright test tests/e2e/drive-explorer.spec.ts`로 실행한다. CI에는 이 설정이 없다.

## 변경 시 확인 지점

| 테스트 | 검증 내용 |
| --- | --- |
| `packages/drive-auth/tests/drive-session.test.ts` | 연결 갱신과 해제, `state`·출처 불일치 거부, 일시 장애 때 쿠키 보존과 권한 취소 때 삭제 |
| `packages/ui/tests/drive-session.test.ts` | 만료 전 토큰 재사용과 갱신 1회, 해제 후 복원하지 않음 |
| `packages/ui/tests/drive-project.test.ts` | 이미지 선업로드, 이미지 실패 시 원본 보존, 캔버스만 실패한 저장의 재시도, 원본 변경 충돌, 이동 시 상대 경로 유지와 실패 시 원위치 |
| `packages/ui/tests/useExplorerTouchDrag.test.tsx` | 길게 누른 뒤 끌기와 스크롤·click 차단, 길게 누르기 전 움직임은 스크롤로 취소, 놓을 수 없는 대상과 끌 수 없는 항목 무시 |
| `apps/free/tests/e2e/drive-explorer.spec.ts` | Drive 로고, 폴더·문서 생성, 명시적 저장 때만 이미지 업로드, 숨긴 사이드바의 알림 자동 닫힘, 휴지통, 사이드바, 마우스 끌기(데스크톱)·터치 끌기(iPad) |

관련 설계: [Markdown 컴파일](./markdown-export.md), [Markdown 임포트](./markdown-import.md), [브라우저 DB](./browser-database.md), [About 페이지](./about-page.md), [정책 페이지](../free/legal-pages.md).
