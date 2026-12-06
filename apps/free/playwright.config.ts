import { defineConfig, devices } from "@playwright/test";
import { aiTestPassword } from "./tests/e2e/helpers";

// PLAYWRIGHT_BASE_URL을 지정하면 로컬 서버를 새로 띄우지 않고 해당 환경을 검사한다.
// 예: PLAYWRIGHT_BASE_URL=https://your-deployment.example npm run test:e2e
const baseURL = process.env.PLAYWRIGHT_BASE_URL ?? "http://localhost:3100";
const usesExternalServer = Boolean(process.env.PLAYWRIGHT_BASE_URL);
// CI는 운영 빌드로 검사한다. 개발 서버는 페이지와 기능을 처음 열 때 컴파일하고 React도 개발 모드라 느려서,
// 느린 CI에서 시간에 기대는 테스트가 간헐적으로 실패한다. NEXT_PUBLIC_ 값은 빌드할 때 고정되므로 테스트용 env로 빌드한다.
const productionServer = Boolean(process.env.CI);
const serverOptions = "--hostname 0.0.0.0 --port 3100";

export default defineConfig({
    // Vitest 파일과 Playwright 파일을 분리해 각 도구가 자신의 테스트만 검색하게 한다.
    testDir: "./tests/e2e",
    testMatch: "**/*.spec.ts",

    // 테스트 파일 간에는 병렬 실행한다. 같은 파일 안의 테스트는 기본적으로 선언 순서대로 실행한다.
    fullyParallel: true,

    // 실수로 test.only가 커밋되면 CI를 실패시킨다.
    forbidOnly: Boolean(process.env.CI),

    // 로컬에서는 실패를 즉시 확인하고, CI에서는 일시적인 브라우저 실패를 한 번 재검증한다.
    retries: process.env.CI ? 1 : 0,
    workers: process.env.CI ? 1 : undefined,

    // list는 터미널 진행 상황, html은 실패 단계와 첨부 파일을 확인하는 보고서다.
    reporter: [
        ["list"],
        ["html", { open: "never" }],
    ],

    timeout: 30_000,
    expect: {
        timeout: 5_000,
    },

    use: {
        baseURL,

        // 실패한 테스트만 화면·동영상·trace를 남겨 결과 폴더가 불필요하게 커지는 것을 막는다.
        screenshot: "only-on-failure",
        video: "retain-on-failure",
        trace: "retain-on-failure",

        actionTimeout: 10_000,
        navigationTimeout: 30_000,
    },

    // Meldrift에서 실제로 중요한 데스크톱과 Apple 모바일 화면을 우선 검증한다.
    projects: [
        {
            name: "desktop-chromium",
            use: { ...devices["Desktop Chrome"] },
        },
        {
            name: "mobile-safari",
            use: { ...devices["iPhone 15"] },
        },
        {
            name: "tablet-safari",
            use: { ...devices["iPad Pro 11"] },
        },
    ],

    // 외부 URL이 없을 때만 Next 서버를 실행한다.
    // 이미 3100 포트 서버가 있다면 로컬에서는 해당 서버를 재사용한다.
    webServer: usesExternalServer
        ? undefined
        : {
            command: productionServer
                ? `npm run build && npm run start -- ${serverOptions}`
                : `npm run dev -- ${serverOptions}`,
            url: baseURL,
            reuseExistingServer: !process.env.CI,
            timeout: productionServer ? 600_000 : 120_000,

            // AI 어시스턴트 잠금을 검사하려면 서버에 키와 비밀번호가 있어야 한다.
            // 실제 채팅은 보내지 않으므로 키는 더미로 충분하다. 진짜 키를 CI에 넣지 않는다.
            env: {
                AI_PASSWORD: aiTestPassword,
                AI_API_KEY: "e2e-dummy-ai-key",
                NEXT_PUBLIC_GOOGLE_DRIVE_CLIENT_ID: "e2e-drive-client.apps.googleusercontent.com",
                // .env.local에 서버 세션용 시크릿이 있어도 테스트는 모킹 가능한 브라우저 토큰 방식으로 연결한다.
                GOOGLE_DRIVE_CLIENT_SECRET: "",
                // GitHub 세션 라우트를 켜기만 하는 더미 값이다. 테스트는 세션 응답과 GitHub API를 모킹한다.
                GITHUB_APP_CLIENT_ID: "e2e-github-client",
                GITHUB_APP_CLIENT_SECRET: "e2e-github-secret",
                GITHUB_SESSION_KEY: "0".repeat(64),
                GITHUB_OAUTH_ORIGIN: "https://localhost:3100",
                // 운영 빌드에서도 협업 방을 Redis 없이 메모리에 둔다.
                E2E_TEST_SERVER: "true",
            },
        },
});
