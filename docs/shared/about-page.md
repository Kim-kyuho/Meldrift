# About 페이지

소스: `apps/free/app/about/page.tsx`, `packages/ui/src/features/board/BoardMenu.tsx`

## 렌더 구조

- Free와 Plus의 보드 메뉴에서 About을 누르면 공개 `/about` 페이지가 새 탭에서 열린다.
- 로그인이나 JavaScript 없이 앱 소개, Google Drive 권한 설명, Email, GitHub, Blog를 볼 수 있다.
- 개인정보처리방침과 이용약관 링크는 페이지 하단 오른쪽에 새 탭으로 표시한다. [정책 페이지](../free/legal-pages.md) 참조.
- Google Drive 권한 설명은 [Drive Explorer](./drive-explorer.md)의 실제 동작(`drive.file`, 직접 저장할 때만 쓰기, 연결 해제)과 맞춘다.
- 기존 첫 화면 `/`은 보드로 유지한다.
