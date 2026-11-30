# 정책 페이지 상세설계

소스: `app/privacy/page.tsx`, `app/terms/page.tsx`, `features/legal/LegalPage.tsx`

## 목적

개인정보처리방침(`/privacy`)과 이용약관(`/terms`)을 로그인이나 JavaScript 없이 볼 수 있는 공개 페이지로 제공한다.

Free 앱이 두 페이지를 소유한다. Plus는 같은 도메인의 멀티존 구성으로 서비스되므로 따로 두지 않고 같은 주소를 쓴다.

## 렌더 구조

```text
LegalPage (title, intro, children)
├ header
│  ├ Meldrift 홈 링크 (/)
│  └ 반대쪽 정책 링크 (/terms ↔ /privacy)
└ main > article
   ├ h1 제목
   ├ Last updated 날짜
   ├ intro 문단
   └ children (section[])
```

- 두 페이지는 서버 컴포넌트이며 각자 `metadata`(제목·설명)를 내보낸다.
- `LegalPage`의 `title`은 `"Privacy Policy" | "Terms of Service"`만 받는다. 이 값으로 머리의 반대쪽 링크를 고른다.
- 본문 `h2`·`p`·`ul`·`a` 스타일은 `LegalPage`가 감싸는 `div`의 하위 선택자로 한곳에서 정한다. 페이지 파일에는 마크업만 둔다.
- **Last updated 날짜는 `LegalPage`에 한 번만 적혀 있어 두 페이지가 공유한다.** 어느 한쪽 내용을 바꾸면 이 날짜도 함께 고친다.

## 내용 구성

| 페이지 | 섹션 |
| --- | --- |
| Privacy Policy | Board content and accounts, Google Drive, AI and sharing, Analytics and service operations, Your controls and contact |
| Terms of Service | Your account, Your content, Acceptable use, Google Drive and AI, Backups and availability, Changes and contact |

Google Drive 섹션은 [Drive Explorer](../shared/drive-explorer.md)의 실제 동작과 맞춰야 한다. 특히 `drive.file` 권한 범위, 브라우저가 Google에 직접 요청한다는 점, refresh token을 암호화 쿠키에 둔다는 점, 연결 해제가 그 브라우저의 쿠키만 지운다는 점을 적고 있다. 해당 동작을 바꾸면 이 문구도 함께 고친다.

## 진입점

- [About 페이지](../shared/about-page.md) 하단 오른쪽의 `Privacy Policy`, `Terms of Service` 링크(새 탭)
- 각 정책 페이지 머리의 반대쪽 정책 링크

## 변경 시 확인 지점

`tests/e2e/legal-pages.spec.ts`가 보드 메뉴 → About → 정책 링크 경로를 검증한다.
