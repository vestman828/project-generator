import { reactive, readonly } from "vue";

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

async function refreshAuth(): Promise<void> {
    state.loading = true;
    state.error = null;

    try {
        const result = await authApi.getAuthState();

        state.rgbVerified = result.rgbVerified;
        state.isAdmin = result.isAdmin;
    } catch {
        state.rgbVerified = false;
        state.isAdmin = false;
        state.error = "인증 상태를 확인하지 못했습니다.";
    } finally {
        state.initialized = true;
        state.loading = false;
    }
}

async function verifyRgb(input: VerifyRgbInput): Promise<boolean> {
    try {
        return await authApi.verifyRgb(input);
    } finally {
        await refreshAuth();
    }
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
