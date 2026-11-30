<script setup lang="ts">
import { ref, watch } from "vue";
import { RouterLink, useRoute, useRouter } from "vue-router";

import { useAuth } from "@/modules/auth/composables/useAuth";
import { getMemo, deleteMemo } from "@/modules/memo/api/memo.api";
import type { Memo } from "@/modules/memo/memo.types";

import MemoViewer from "@/modules/memo/components/MemoViewer.vue";

const route = useRoute();
const router = useRouter();
const { state } = useAuth();

const memo = ref<Memo | null>(null);
const loading = ref(true);
const error = ref<string | null>(null);

const deleting = ref(false);

async function handleDelete(): Promise<void> {
    if (!memo.value || !state.isAdmin || deleting.value) {
        return;
    }

    if (!window.confirm("이 메모를 삭제하시겠습니까?")) {
        return;
    }

    const id = memo.value.id;

    deleting.value = true;

    try {
        const success = await deleteMemo(id);

        if (!success) {
            throw new Error("Memo deletion failed");
        }

        await router.replace({ name: "general" });
    } catch {
        window.alert("메모를 삭제하지 못했습니다.");
    } finally {
        deleting.value = false;
    }
}

watch(
    [() => route.params.id, () => state.initialized, () => state.isAdmin],
    async ([id, initialized], _, onCleanup) => {
        if (!initialized) {
            return;
        }

        let active = true;

        onCleanup(() => {
            active = false;
        });

        loading.value = true;
        error.value = null;
        memo.value = null;

        try {
            const result = await getMemo(String(id));

            if (active) {
                memo.value = result;
            }
        } catch {
            if (active) {
                error.value = "메모를 불러오지 못했습니다.";
            }
        } finally {
            if (active) {
                loading.value = false;
            }
        }
    },
    { immediate: true },
);
</script>

<template>
    <section class="memo-detail-page">
        <RouterLink class="back-link" :to="{ name: 'general' }">
            ← 메모 목록
        </RouterLink>

        <p v-if="loading" class="status-message">메모를 불러오는 중입니다.</p>

        <p v-else-if="error" class="status-message" role="alert">
            {{ error }}
        </p>

        <template v-else-if="memo">
            <div v-if="state.isAdmin" class="memo-actions">
                <RouterLink
                    v-if="!deleting"
                    class="edit-button"
                    :to="{
                        name: 'memo-edit',
                        params: { id: memo.id },
                    }"
                >
                    수정
                </RouterLink>

                <button
                    type="button"
                    class="delete-button"
                    :disabled="deleting"
                    @click="handleDelete"
                >
                    {{ deleting ? "삭제 중..." : "삭제" }}
                </button>
            </div>

            <MemoViewer :key="memo.id" :memo="memo" />
        </template>

        <p v-else class="status-message">
            존재하지 않거나 열람할 수 없는 메모입니다.
        </p>
    </section>
</template>

<style scoped>
.memo-detail-page {
    width: 100%;
    min-width: 0;
}

.back-link {
    display: inline-block;
    margin-bottom: 2rem;
    color: var(--text-muted);
    font-size: 0.95rem;
}

.back-link:hover {
    color: var(--text);
}

.status-message {
    margin: 4rem 0;
    color: var(--text-muted);
    text-align: center;
}
.memo-actions {
    display: flex;
    justify-content: flex-end;
    gap: 0.6rem;
    margin-bottom: 1.25rem;
}

.edit-button,
.delete-button {
    padding: 0.5rem 0.9rem;
    border: 1px solid var(--border);
    border-radius: 4px;
    background: var(--surface);
    color: var(--text-secondary);
    font-size: 0.9rem;
}

.edit-button:hover {
    background: var(--surface-hover);
    color: var(--text);
}

.delete-button {
    color: #ff8585;
}

.delete-button:hover {
    border-color: #ff8585;
    background: #492b32;
}

.delete-button:disabled {
    opacity: 0.5;
}
</style>
