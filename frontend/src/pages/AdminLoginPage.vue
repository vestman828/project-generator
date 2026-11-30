<script setup lang="ts">
import { ref } from "vue";
import { RouterLink, useRouter } from "vue-router";

import { useAuth } from "@/modules/auth/composables/useAuth";

const router = useRouter();
const { state, adminLogin } = useAuth();

const password = ref("");
const submitting = ref(false);
const error = ref<string | null>(null);

async function login(): Promise<void> {
    if (submitting.value || password.value.length === 0) {
        return;
    }

    submitting.value = true;
    error.value = null;

    try {
        const success = await adminLogin(password.value);

        if (success && state.isAdmin) {
            await router.replace({ name: "general" });
        } else if (state.error) {
            error.value = "인증 상태를 확인하지 못했습니다.";
        } else if (!state.rgbVerified) {
            await router.replace({ name: "general" });
        } else if (!success) {
            error.value = "비밀번호가 일치하지 않습니다.";
        } else {
            error.value = "관리자 인증을 확인하지 못했습니다.";
        }
    } catch {
        if (!state.error && !state.rgbVerified && !state.isAdmin) {
            await router.replace({ name: "about" });
        } else {
            error.value = "로그인 요청을 처리하지 못했습니다.";
        }
    } finally {
        password.value = "";
        submitting.value = false;
    }
}
</script>

<template>
    <section class="login-page">
        <form class="login-form" @submit.prevent="login">
            <h1 class="login-title">Administrator</h1>

            <label for="admin-password" class="password-label">
                Password
            </label>

            <input
                id="admin-password"
                v-model="password"
                class="password-input"
                type="password"
                autocomplete="current-password"
                placeholder="비밀번호를 입력하세요."
                :disabled="submitting"
                required
            />

            <p v-if="error" class="error-message" role="alert">
                {{ error }}
            </p>

            <button
                type="submit"
                class="login-button"
                :disabled="submitting || state.loading || !password"
            >
                {{ submitting ? "인증 중..." : "로그인" }}
            </button>

            <RouterLink class="cancel-link" :to="{ name: 'about' }">
                돌아가기
            </RouterLink>
        </form>
    </section>
</template>

<style scoped>
.login-page {
    display: flex;
    justify-content: center;
    padding: 3rem 0;
}

.login-form {
    display: flex;
    flex-direction: column;
    width: 100%;
    max-width: 380px;
    padding: 2rem;
    border: 1px solid var(--border);
    border-radius: 6px;
    background: var(--surface);
}

.login-title {
    margin: 0 0 2rem;
    color: var(--text);
    font-size: 1.6rem;
    font-weight: 700;
    text-align: center;
}

.password-label {
    margin-bottom: 0.6rem;
    color: var(--text-secondary);
    font-size: 0.9rem;
}

.password-input {
    width: 100%;
    padding: 0.85rem 1rem;
    border: 1px solid var(--border);
    border-radius: 4px;
    background: var(--bg);
    color: var(--text);
}

.password-input::placeholder {
    color: var(--text-muted);
    font-size: 0.9rem;
}

.login-button {
    margin-top: 1.5rem;
    padding: 0.8rem 1rem;
    border: 0;
    border-radius: 4px;
    background: var(--accent);
    color: #fff;
    font-weight: 600;
}

.login-button:hover {
    background: var(--accent-hover);
}

.login-button:disabled {
    opacity: 0.5;
}

.error-message {
    margin: 0.8rem 0 0;
    color: #ff8585;
    font-size: 0.85rem;
    line-height: 1.5;
}

.cancel-link {
    align-self: center;
    margin-top: 1.5rem;
    color: var(--text-muted);
    font-size: 0.9rem;
}

.cancel-link:hover {
    color: var(--text);
}

@media (max-width: 390px) {
    .login-form {
        padding: 1.5rem;
    }
}
</style>
