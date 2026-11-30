<script setup lang="ts">
import { computed, ref, watch } from "vue";
import { RouterLink, useRoute, useRouter } from "vue-router";

import { useAuth } from "@/modules/auth/composables/useAuth";
import { createMemo, getMemo, updateMemo } from "@/modules/memo/api/memo.api";
import type { MemoInput } from "@/modules/memo/memo.types";

import MemoEditor from "@/modules/memo/components/MemoEditor.vue";

const route = useRoute();
const router = useRouter();

const { state } = useAuth();

const memoId = computed(() => {
    return typeof route.params.id === "string" ? route.params.id : null;
});

const initial = ref<MemoInput | null>(null);

const loading = ref(true);
const saving = ref(false);

const error = ref<string | null>(null);
const saveError = ref<string | null>(null);

watch(
    memoId,
    async (id, _, onCleanup) => {
        let active = true;

        onCleanup(() => {
            active = false;
        });

        initial.value = null;
        loading.value = true;
        error.value = null;
        saveError.value = null;

        try {
            if (!id) {
                initial.value = {
                    title: "",
                    content: "",
                    isPublic: false,
                };

                return;
            }

            const memo = await getMemo(id);

            if (!active) {
                return;
            }

            if (!memo) {
                error.value = "존재하지 않는 메모입니다.";
                return;
            }

            initial.value = {
                title: memo.title,
                content: memo.content,
                isPublic: memo.isPublic,
            };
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

async function save(input: MemoInput): Promise<void> {
    if (saving.value) {
        return;
    }

    if (!state.isAdmin) {
        saveError.value = "관리자 인증이 필요합니다.";
        return;
    }

    saving.value = true;
    saveError.value = null;

    const id = memoId.value;
    const editorPath = route.path;

    try {
        const memo = id ? await updateMemo(id, input) : await createMemo(input);

        if (route.path === editorPath) {
            await router.replace({
                name: "memo-detail",
                params: { id: memo.id },
            });
        }
    } catch {
        saveError.value = "메모를 저장하지 못했습니다.";
    } finally {
        saving.value = false;
    }
}

async function cancel(): Promise<void> {
    if (memoId.value) {
        await router.replace({
            name: "memo-detail",
            params: { id: memoId.value },
        });
    } else {
        await router.replace({ name: "general" });
    }
}
</script>

<template>
    <div v-if="loading" class="editor-status">메모를 불러오는 중입니다.</div>

    <div v-else-if="error" class="editor-status">
        <p role="alert">{{ error }}</p>

        <RouterLink :to="{ name: 'general' }">
            메모 목록으로 돌아가기
        </RouterLink>
    </div>

    <MemoEditor
        v-else-if="initial"
        :key="route.path"
        :initial="initial"
        :is-edit="memoId !== null"
        :saving="saving"
        :save-error="saveError"
        @save="save"
        @cancel="cancel"
    />
</template>

<style scoped>
.editor-status {
    display: flex;
    flex-direction: column;
    align-items: center;
    justify-content: center;
    gap: 1rem;
    min-height: 100dvh;
    padding: 2rem;
    color: var(--text-muted);
}

.editor-status a {
    color: var(--text-secondary);
}

.editor-status a:hover {
    color: var(--text);
}
</style>
