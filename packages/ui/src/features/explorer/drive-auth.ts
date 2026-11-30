import { driveScope } from "./drive-api";

type TokenResponse = { access_token?: string; scope?: string; error?: string };
type GoogleOAuth = {
    initTokenClient(config: {
        client_id: string;
        scope: string;
        include_granted_scopes: boolean;
        callback: (response: TokenResponse) => void;
        error_callback: (error: { type: string }) => void;
    }): { requestAccessToken(options: { prompt: "select_account" }): void };
};

const oauth = () => (window as Window & { google?: { accounts?: { oauth2?: GoogleOAuth } } }).google?.accounts?.oauth2;
let loading: Promise<void> | null = null;

export function loadDriveIdentity() {
    if (oauth()) {
        return Promise.resolve();
    }

    loading ??= new Promise<void>((resolve, reject) => {
        const script = document.createElement("script");
        script.src = "https://accounts.google.com/gsi/client";
        script.async = true;
        script.onload = () => {
            if (oauth()) {
                resolve();
            } else {
                reject(new Error("Google sign-in is unavailable."));
            }
        };
        script.onerror = () => reject(new Error("Google sign-in could not be loaded."));
        document.head.append(script);
    }).catch((error) => {
        loading = null;
        throw error;
    });
    return loading;
}

export function requestDriveToken(clientId: string) {
    return new Promise<string>((resolve, reject) => {
        const identity = oauth();
        if (!identity) {
            reject(new Error("Google sign-in is not ready."));
            return;
        }
        identity.initTokenClient({
            client_id: clientId,
            scope: driveScope,
            include_granted_scopes: false,
            callback(response) {
                if (response.access_token && response.scope?.split(/\s+/).includes(driveScope)) {
                    resolve(response.access_token);
                } else {
                    reject(new Error("Google Drive access was not granted."));
                }
            },
            error_callback(error) {
                const message = error.type === "popup_closed"
                    ? "Google Drive connection cancelled."
                    : "Google sign-in could not open. Check your browser's popup settings.";
                reject(new Error(message));
            },
        }).requestAccessToken({ prompt: "select_account" });
    });
}
