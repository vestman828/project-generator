<script setup lang="ts">
import { ref, watch } from "vue";

import { RouterLink } from "vue-router";

import { useAuth } from "@/modules/auth/composables/useAuth";
import { getMemos } from "@/modules/memo/api/memo.api";
import type { MemoSummary } from "@/modules/memo/memo.types";

import MemoCard from "@/modules/memo/components/MemoCard.vue";

const { state } = useAuth();

const memos = ref<MemoSummary[]>([]);
const loading = ref(true);
const error = ref<string | null>(null);

watch(
    [() => state.initialized, () => state.isAdmin],
    async ([initialized], _, onCleanup) => {
        if (!initialized) {
            return;
        }

        let active = true;

        onCleanup(() => {
            active = false;
        });

        loading.value = true;
        error.value = null;
        memos.value = [];

        try {
            const result = await getMemos();

            if (active) {
                memos.value = result;
            }
        } catch {
            if (active) {
                error.value = "메모 목록을 불러오지 못했습니다.";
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
    <section class="general-page">
        <div v-if="state.isAdmin" class="memo-actions">
            <RouterLink class="create-button" :to="{ name: 'memo-create' }">
                새 메모
            </RouterLink>
        </div>
        <p v-if="loading" class="status-message">
            메모 목록을 불러오는 중입니다.
        </p>

        <p v-else-if="error" class="status-message" role="alert">
            {{ error }}
        </p>

        <p v-else-if="memos.length === 0" class="status-message">
            작성된 메모가 없습니다.
        </p>

        <div v-else class="memo-list">
            <MemoCard v-for="memo in memos" :key="memo.id" :memo="memo" />
        </div>
    </section>
</template>

<style scoped>
.general-page {
    width: 100%;
}

.memo-list {
    display: flex;
    flex-direction: column;
    gap: 1rem;
}

.status-message {
    margin: 4rem 0;
    color: var(--text-muted);
    text-align: center;
}
.memo-actions {
    display: flex;
    justify-content: flex-end;
    margin-bottom: 1.5rem;
}

.create-button {
    display: inline-flex;
    align-items: center;
    padding: 0.65rem 1.1rem;
    border-radius: 4px;
    background: var(--accent);
    color: #fff;
    font-weight: 600;
}

.create-button:hover {
    background: var(--accent-hover);
}
</style>
