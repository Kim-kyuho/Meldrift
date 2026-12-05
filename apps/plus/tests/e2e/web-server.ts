// CI는 운영 빌드로 검사한다. 개발 서버는 페이지와 기능을 처음 열 때 컴파일하고 React도 개발 모드라 느려서,
// 느린 CI에서 시간에 기대는 테스트가 간헐적으로 실패한다. NEXT_PUBLIC_ 값과 Free의 rewrites는 빌드할 때
// 고정되므로 서버마다 테스트용 env로 다시 빌드한다.
const productionServer = Boolean(process.env.CI);

export const nextServerTimeout = productionServer ? 600_000 : 120_000;

export function nextServerCommand(port: number, workspace?: string) {
    const target = workspace ? ` --workspace=${workspace}` : "";
    const serverOptions = `-- --hostname 0.0.0.0 --port ${port}`;
    if (productionServer) {
        return `npm run build${target} && npm run start${target} ${serverOptions}`;
    }
    return `npm run dev${target} ${serverOptions}`;
}
