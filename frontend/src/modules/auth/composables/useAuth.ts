import { reactive, readonly } from "vue";
import { ClientError } from "graphql-request";

import * as authApi from "../api/auth.api";
import type { AuthState, VerifyRgbInput } from "../auth.types";

interface AuthStore extends AuthState {
    initialized: boolean;
    loading: boolean;
    error: string | null;
}

const state = reactive<AuthStore>({
    rgbVerified: false,
    isAdmin: false,

    initialized: false,
    loading: false,
    error: null,
});

let rgbRetryAt = 0;

function handleAuthRateLimit(error: unknown): boolean {
    if (!(error instanceof ClientError) || error.response.status !== 429) {
        return false;
    }

    const retryAfter = error.response.headers?.get("Retry-After");

    const seconds = Number(retryAfter ?? "10");

    rgbRetryAt =
        Date.now() +
        (Number.isFinite(seconds) ? Math.max(1, seconds) : 10) * 1000;

    state.rgbVerified = false;
    state.isAdmin = false;
    state.error = null;

    return true;
}

async function refreshAuth(): Promise<void> {
    state.loading = true;
    state.error = null;

    try {
        const result = await authApi.getAuthState();
        state.rgbVerified = result.rgbVerified;
        state.isAdmin = result.isAdmin;
    } catch (error) {
        state.rgbVerified = false;
        state.isAdmin = false;
        if (!handleAuthRateLimit(error)) {
            state.error = "인증 상태를 확인하지 못했습니다.";
        }
    } finally {
        state.initialized = true;
        state.loading = false;
    }
}

async function verifyRgb(input: VerifyRgbInput): Promise<boolean> {
    if (Date.now() < rgbRetryAt) {
        return false;
    }

    let verified: boolean;

    try {
        verified = await authApi.verifyRgb(input);
    } catch (error) {
        if (handleAuthRateLimit(error)) {
            return false;
        }

        await refreshAuth();

        throw error;
    }

    await refreshAuth();

    return verified;
}

async function adminLogin(password: string): Promise<boolean> {
    try {
        return await authApi.adminLogin(password);
    } finally {
        await refreshAuth();
    }
}

async function logout(): Promise<boolean> {
    try {
        return await authApi.logout();
    } finally {
        await refreshAuth();
    }
}

export function useAuth() {
    return {
        state: readonly(state),

        refreshAuth,
        verifyRgb,
        adminLogin,
        logout,
    };
}
