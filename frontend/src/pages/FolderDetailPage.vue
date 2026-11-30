<script setup lang="ts">
import { computed, ref, watch } from "vue";
import { RouterLink, useRoute, useRouter } from "vue-router";

import { useAuth } from "@/modules/auth/composables/useAuth";

import { getFolder, deleteFolder } from "@/modules/folder/api/folder.api";
import type { Folder } from "@/modules/folder/folder.types";

import { getMemos } from "@/modules/memo/api/memo.api";
import type { MemoSummary } from "@/modules/memo/memo.types";

import MemoCard from "@/modules/memo/components/MemoCard.vue";
import FolderForm from "@/modules/folder/components/FolderForm.vue";
import FolderMemoEditor from "@/modules/folder/components/FolderMemoEditor.vue";

const route = useRoute();
const router = useRouter();

const { state } = useAuth();

const folder = ref<Folder | null>(null);
const availableMemos = ref<MemoSummary[]>([]);

const loading = ref(true);
const deleting = ref(false);
const error = ref<string | null>(null);

const editMode = ref<"info" | "memos" | null>(null);

const memos = computed(() => {
    if (!folder.value) {
        return [];
    }

    const memoMap = new Map(
        availableMemos.value.map((memo) => [memo.id, memo]),
    );

    const orderedMemos: MemoSummary[] = [];

    for (const id of folder.value.memoIds) {
        const memo = memoMap.get(id);

        if (memo) {
            orderedMemos.push(memo);
        }
    }

    return orderedMemos;
});

watch(
    [() => route.params.id, () => state.initialized, () => state.isAdmin],
    async ([id, initialized, isAdmin], _, onCleanup) => {
        if (!initialized) {
            return;
        }

        let active = true;

        onCleanup(() => {
            active = false;
        });

        loading.value = true;
        error.value = null;
        folder.value = null;
        availableMemos.value = [];
        editMode.value = null;

        try {
            const result = await getFolder(String(id));

            if (!active) {
                return;
            }

            if (!result) {
                await router.replace({ name: "general" });
                return;
            }

            const allMemos =
                isAdmin || result.memoIds.length > 0 ? await getMemos() : [];

            if (!active) {
                return;
            }

            availableMemos.value = allMemos;
            folder.value = result;
        } catch {
            if (active) {
                error.value = "폴더를 불러오지 못했습니다.";
            }
        } finally {
            if (active) {
                loading.value = false;
            }
        }
    },
    { immediate: true },
);

function handleSaved(updated: Folder): void {
    if (folder.value?.id !== updated.id || !state.isAdmin) {
        return;
    }

    folder.value = updated;
    editMode.value = null;
}

async function handleDelete(): Promise<void> {
    if (!folder.value || !state.isAdmin || deleting.value || editMode.value) {
        return;
    }

    if (
        !window.confirm(
            "폴더를 삭제하시겠습니까? 소속 메모는 삭제되지 않습니다.",
        )
    ) {
        return;
    }

    const id = folder.value.id;

    deleting.value = true;

    try {
        const success = await deleteFolder(id);

        if (!success) {
            throw new Error("Folder deletion failed");
        }

        if (route.name === "folder-detail" && route.params.id === id) {
            await router.replace({ name: "folders" });
        }
    } catch {
        window.alert("폴더를 삭제하지 못했습니다.");
    } finally {
        deleting.value = false;
    }
}
</script>

<template>
    <section class="folder-detail-page">
        <RouterLink class="back-link" :to="{ name: 'folders' }">
            ← 폴더 목록
        </RouterLink>

        <p v-if="loading" class="status-message">폴더를 불러오는 중입니다.</p>

        <p v-else-if="error" class="status-message" role="alert">
            {{ error }}
        </p>

        <template v-else-if="folder">
            <div v-if="state.isAdmin && !editMode" class="folder-actions">
                <button
                    type="button"
                    :disabled="deleting"
                    @click="editMode = 'info'"
                >
                    수정
                </button>

                <button
                    type="button"
                    :disabled="deleting"
                    @click="editMode = 'memos'"
                >
                    메모 구성
                </button>

                <button
                    type="button"
                    class="delete-button"
                    :disabled="deleting"
                    @click="handleDelete"
                >
                    {{ deleting ? "삭제 중..." : "삭제" }}
                </button>
            </div>

            <header class="folder-header">
                <div class="folder-heading">
                    <h1 class="folder-name">{{ folder.name }}</h1>

                    <span v-if="!folder.isPublic" class="private-label">
                        비공개
                    </span>
                </div>

                <div class="folder-meta">
                    <span>메모 {{ memos.length }}개</span>

                    <time :datetime="folder.createdAt">
                        {{
                            new Date(folder.createdAt).toLocaleDateString(
                                "ko-KR",
                            )
                        }}
                    </time>
                </div>
            </header>

            <FolderForm
                v-if="state.isAdmin && editMode === 'info'"
                :key="folder.id"
                :folder="folder"
                @saved="handleSaved"
                @cancel="editMode = null"
            />

            <FolderMemoEditor
                v-if="state.isAdmin && editMode === 'memos'"
                :key="folder.id"
                :folder="folder"
                :available-memos="availableMemos"
                @saved="handleSaved"
                @cancel="editMode = null"
            />

            <p v-if="memos.length === 0" class="status-message">
                이 폴더에 등록된 메모가 없습니다.
            </p>

            <div v-else class="memo-list">
                <MemoCard v-for="memo in memos" :key="memo.id" :memo="memo" />
            </div>
        </template>
    </section>
</template>

<style scoped>
.folder-detail-page {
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

.folder-header {
    margin-bottom: 2rem;
    padding-bottom: 1.75rem;
    border-bottom: 1px solid var(--border);
}

.folder-heading {
    display: flex;
    align-items: center;
    gap: 1rem;
}

.folder-name {
    min-width: 0;
    margin: 0;
    color: var(--text);
    font-size: clamp(1.75rem, 3vw, 2.5rem);
    font-weight: 700;
    line-height: 1.4;
    letter-spacing: -0.035em;
    overflow-wrap: anywhere;
}

.private-label {
    flex-shrink: 0;
    padding: 0.2rem 0.5rem;
    border: 1px solid var(--border);
    border-radius: 4px;
    color: var(--text-muted);
    font-size: 0.75rem;
}

.folder-meta {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    gap: 1rem;
    margin-top: 1rem;
    color: var(--text-muted);
    font-size: 0.9rem;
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
.folder-actions {
    display: flex;
    justify-content: flex-end;
    gap: 0.6rem;
    margin-bottom: 1.25rem;
}

.folder-actions button {
    padding: 0.5rem 0.9rem;
    border: 1px solid var(--border);
    border-radius: 4px;
    background: var(--surface);
    color: var(--text-secondary);
    font-size: 0.9rem;
}

.folder-actions button:hover {
    background: var(--surface-hover);
    color: var(--text);
}

.folder-actions .delete-button {
    color: #ff8585;
}

.folder-actions .delete-button:hover {
    border-color: #ff8585;
    background: #492b32;
}

.folder-actions button:disabled {
    opacity: 0.5;
}
</style>
