<script setup lang="ts">
import { ref } from "vue";
import { RouterLink, RouterView, useRouter } from "vue-router";

import { useAuth } from "@/modules/auth/composables/useAuth";
import BackupButton from "@/modules/backup/components/BackupButton.vue";

const router = useRouter();
const { state, logout } = useAuth();

const loggingOut = ref(false);

async function handleLogout(): Promise<void> {
    loggingOut.value = true;

    try {
        if (!(await logout())) {
            throw new Error("Logout failed");
        }

        await router.replace({ name: "general" });
    } catch {
        window.alert("로그아웃에 실패했습니다.");
    } finally {
        loggingOut.value = false;
    }
}
</script>

<template>
    <div class="main-layout">
        <header class="main-header">
            <h1 class="site-title">Project Generator</h1>

            <div v-if="state.isAdmin" class="admin-actions">
                <BackupButton />

                <button
                    type="button"
                    class="logout-button"
                    :disabled="loggingOut"
                    @click="handleLogout"
                >
                    로그아웃
                </button>
            </div>
        </header>

        <nav class="navigation">
            <RouterLink to="/">General</RouterLink>
            <RouterLink to="/folders">Folder</RouterLink>
            <RouterLink to="/about">About</RouterLink>

            <RouterLink v-if="state.isAdmin" to="/images"> Images </RouterLink>
        </nav>

        <main class="main-content">
            <RouterView />
        </main>
    </div>
</template>

<style scoped>
.main-layout {
    display: flex;
    flex-direction: column;
    min-height: 100dvh;
    background: var(--bg);
    color: var(--text);
}

.main-header {
    display: flex;
    align-items: center;
    justify-content: center;
    min-height: 8rem;
    padding: 2rem;
    background: var(--surface);
    border-bottom: 1px solid var(--border);
    position: relative;
}

.site-title {
    margin: 0;
    font-size: 2rem;
    font-weight: 700;
    letter-spacing: -0.035em;
    text-align: center;
}

.navigation {
    display: flex;
    justify-content: center;
    align-items: center;
    gap: 3rem;
    min-height: 4rem;
    padding: 0 1.5rem;
    border-bottom: 1px solid var(--border);
}

.navigation a {
    display: flex;
    align-items: center;
    justify-content: center;
    min-width: 6rem;
    padding: 1.25rem 0.75rem;
    color: var(--text-muted);
    font-size: 1.05rem;
    font-weight: 600;
    transition:
        color 150ms,
        background-color 150ms;
}

.navigation a:hover {
    color: var(--text);
}

.navigation a.router-link-exact-active {
    color: var(--text);
    box-shadow: inset 0 -3px var(--accent);
}

.main-content {
    flex: 1;
    width: 100%;
    max-width: 1100px;
    margin: 0 auto;
    padding: 2.5rem 2rem;
}

.logout-button {
    padding: 0.55rem 0.9rem;
    border: 1px solid var(--border);
    border-radius: 4px;
    background: transparent;
    color: var(--text-secondary);
    white-space: nowrap;
}

.logout-button:hover {
    background: var(--surface-hover);
    color: var(--text);
}

.logout-button:disabled {
    opacity: 0.5;
}

.admin-actions {
    position: absolute;
    right: 2rem;
    display: flex;
    align-items: center;
    gap: 0.6rem;
}

@media (max-width: 780px) {
    .main-header {
        flex-direction: column;
        gap: 0.75rem;
    }

    .admin-actions {
        position: static;
    }
}

@media (max-width: 780px) {
    .main-header {
        min-height: 6.5rem;
        padding: 1.5rem;
    }

    .site-title {
        font-size: 1.65rem;
    }

    .navigation {
        gap: 1.5rem;
    }

    .navigation a {
        min-width: 5rem;
    }

    .main-content {
        padding: 1.5rem 1.25rem;
    }
}

@media (max-width: 390px) {
    .navigation {
        gap: 0.75rem;
        padding-inline: 0.5rem;
    }

    .navigation a {
        min-width: 4.5rem;
        font-size: 0.95rem;
    }
}
</style>
