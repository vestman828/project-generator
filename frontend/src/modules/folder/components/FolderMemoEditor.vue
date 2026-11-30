<script setup lang="ts">
import { computed, ref } from "vue";

import { updateFolderMemoIds } from "../api/folder.api";
import type { Folder } from "../folder.types";
import type { MemoSummary } from "@/modules/memo/memo.types";

const props = defineProps<{
    folder: Folder;
    availableMemos: MemoSummary[];
}>();

const emit = defineEmits<{
    saved: [folder: Folder];
    cancel: [];
}>();

const pickerDialog = ref<HTMLDialogElement | null>(null);
const searchInput = ref<HTMLInputElement | null>(null);
const searchQuery = ref("");

const memoIds = ref([...props.folder.memoIds]);
const selectedMemoId = ref("");

const saving = ref(false);
const error = ref<string | null>(null);

const memoMap = computed(() => {
    return new Map(props.availableMemos.map((memo) => [memo.id, memo]));
});

const selectableMemos = computed(() => {
    const included = new Set(memoIds.value);

    return props.availableMemos.filter((memo) => !included.has(memo.id));
});

const filteredMemos = computed(() => {
    const keyword = searchQuery.value.trim().toLowerCase();

    return selectableMemos.value.filter((memo) =>
        memo.title.toLowerCase().includes(keyword),
    );
});

const selectedMemo = computed(() => memoMap.value.get(selectedMemoId.value));

function openMemoPicker(): void {
    if (saving.value) {
        return;
    }

    searchQuery.value = "";
    pickerDialog.value?.showModal();
    searchInput.value?.focus();
}

function closeMemoPicker(): void {
    pickerDialog.value?.close();
}

function selectMemo(id: string): void {
    selectedMemoId.value = id;
    closeMemoPicker();
}

const changed = computed(() => {
    return (
        memoIds.value.length !== props.folder.memoIds.length ||
        memoIds.value.some((id, index) => id !== props.folder.memoIds[index])
    );
});

function addMemo(): void {
    const id = selectedMemoId.value;

    if (saving.value || !memoMap.value.has(id) || memoIds.value.includes(id)) {
        return;
    }

    memoIds.value.push(id);
    selectedMemoId.value = "";
}

function removeMemo(index: number): void {
    if (saving.value) {
        return;
    }

    memoIds.value.splice(index, 1);
}

function moveMemo(index: number, direction: -1 | 1): void {
    const target = index + direction;
    const memoId = memoIds.value[index];

    if (
        saving.value ||
        memoId === undefined ||
        target < 0 ||
        target >= memoIds.value.length
    ) {
        return;
    }

    memoIds.value.splice(index, 1);
    memoIds.value.splice(target, 0, memoId);
}

async function save(): Promise<void> {
    if (saving.value || !changed.value) {
        return;
    }

    saving.value = true;
    error.value = null;

    try {
        const result = await updateFolderMemoIds(props.folder.id, [
            ...memoIds.value,
        ]);

        emit("saved", result);
    } catch {
        error.value = "폴더의 메모 구성을 저장하지 못했습니다.";
    } finally {
        saving.value = false;
    }
}
</script>

<template>
    <section class="memo-config">
        <h2>메모 구성</h2>

        <div class="memo-selector">
            <button
                type="button"
                class="memo-select"
                aria-haspopup="dialog"
                :disabled="saving"
                @click="openMemoPicker"
            >
                <span class="selected-title">
                    {{ selectedMemo?.title ?? "추가할 메모를 선택하세요." }}
                </span>

                <span class="select-arrow" aria-hidden="true">▼</span>
            </button>

            <button
                type="button"
                :disabled="saving || !selectedMemoId"
                @click="addMemo"
            >
                추가
            </button>
        </div>

        <dialog
            ref="pickerDialog"
            class="memo-picker"
            aria-labelledby="memo-picker-title"
            @click.self="closeMemoPicker"
        >
            <div class="picker-content">
                <header class="picker-header">
                    <h3 id="memo-picker-title">메모 선택</h3>

                    <button
                        type="button"
                        class="picker-close"
                        aria-label="닫기"
                        @click="closeMemoPicker"
                    >
                        ×
                    </button>
                </header>

                <input
                    ref="searchInput"
                    v-model="searchQuery"
                    class="picker-search"
                    type="search"
                    aria-label="메모 제목 검색"
                    placeholder="제목 검색..."
                    autocomplete="off"
                />

                <div class="picker-list">
                    <button
                        v-for="memo in filteredMemos"
                        :key="memo.id"
                        type="button"
                        class="picker-item"
                        :class="{ selected: selectedMemoId === memo.id }"
                        @click="selectMemo(memo.id)"
                    >
                        <span>{{ memo.title }}</span>

                        <small v-if="!memo.isPublic"> 비공개 </small>
                    </button>

                    <p v-if="filteredMemos.length === 0" class="picker-empty">
                        {{
                            searchQuery.trim()
                                ? "검색 결과가 없습니다."
                                : "추가할 메모가 없습니다."
                        }}
                    </p>
                </div>
            </div>
        </dialog>

        <p v-if="memoIds.length === 0" class="empty-message">
            등록된 메모가 없습니다.
        </p>

        <ol v-else class="ordered-memos">
            <li
                v-for="(id, index) in memoIds"
                :key="`${id}-${index}`"
                class="memo-item"
            >
                <span class="memo-index">{{ index + 1 }}.</span>

                <span class="memo-name">
                    {{ memoMap.get(id)?.title ?? id }}

                    <small
                        v-if="memoMap.get(id)?.isPublic === false"
                        class="private-label"
                    >
                        비공개
                    </small>
                </span>

                <div class="item-actions">
                    <button
                        type="button"
                        aria-label="위로 이동"
                        :disabled="saving || index === 0"
                        @click="moveMemo(index, -1)"
                    >
                        ↑
                    </button>

                    <button
                        type="button"
                        aria-label="아래로 이동"
                        :disabled="saving || index === memoIds.length - 1"
                        @click="moveMemo(index, 1)"
                    >
                        ↓
                    </button>

                    <button
                        type="button"
                        class="remove-button"
                        :disabled="saving"
                        @click="removeMemo(index)"
                    >
                        제거
                    </button>
                </div>
            </li>
        </ol>

        <p v-if="error" class="error-message" role="alert">
            {{ error }}
        </p>

        <div class="form-actions">
            <button type="button" :disabled="saving" @click="emit('cancel')">
                취소
            </button>

            <button
                type="button"
                class="save-button"
                :disabled="saving || !changed"
                @click="save"
            >
                {{ saving ? "저장 중..." : "저장" }}
            </button>
        </div>
    </section>
</template>

<style scoped>
.memo-config {
    padding: 1.5rem;
    margin-bottom: 1.5rem;
    border: 1px solid var(--border);
    border-radius: 6px;
    background: var(--surface);
}

.memo-config h2 {
    margin: 0 0 1.5rem;
    font-size: 1.3rem;
}

.memo-selector {
    display: flex;
    flex-direction: row;
    flex-wrap: nowrap;
    align-items: center;
    justify-content: space-between;
    gap: 1rem;
    margin-bottom: 1.5rem;
}

.memo-selector .memo-select {
    display: flex;
    flex: 0 1 80%;
    align-items: center;
    justify-content: space-between;
    gap: 0.5rem;
    min-width: 0;
    padding: 0.65rem 0.8rem;
    border: 1px solid var(--border);
    border-radius: 4px;
    background: var(--bg);
    color: var(--text);
    text-align: left;
}

.memo-selector > button:last-child {
    flex-shrink: 0;
    margin-left: auto;
    white-space: nowrap;
}

.selected-title {
    min-width: 0;
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
}

.select-arrow {
    flex-shrink: 0;
    font-size: 0.65rem;
    color: var(--text-secondary);
}

.memo-picker {
    position: fixed;
    inset: 0;
    width: min(360px, calc(100vw - 2rem));
    max-height: calc(100dvh - 2rem);
    padding: 0;
    margin: auto;
    border: 1px solid var(--border);
    border-radius: 6px;
    background: var(--surface);
    color: var(--text);
    box-shadow: 0 8px 30px #0005;
}

.memo-picker::backdrop {
    background: rgb(0 0 0 / 15%);
}

.picker-content {
    padding: 1rem;
}

.picker-header {
    display: flex;
    align-items: center;
    justify-content: space-between;
    margin-bottom: 0.75rem;
}

.picker-header h3 {
    margin: 0;
    font-size: 1rem;
}

.memo-config .picker-close {
    padding: 0.1rem 0.5rem;
    border: 0;
    background: transparent;
    font-size: 1.25rem;
}

.picker-search {
    width: 100%;
    padding: 0.55rem 0.7rem;
    border: 1px solid var(--border);
    border-radius: 4px;
    background: var(--bg);
    color: var(--text);
    font-size: 0.9rem;
}

.picker-list {
    display: flex;
    flex-direction: column;
    gap: 0.25rem;
    max-height: min(220px, 40dvh);
    margin-top: 0.75rem;
    overflow-y: auto;
}

.memo-config .picker-item {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 0.5rem;
    width: 100%;
    padding: 0.55rem 0.65rem;
    border: 0;
    background: transparent;
    color: var(--text);
    font-size: 0.9rem;
    text-align: left;
}

.memo-config .picker-item:hover,
.memo-config .picker-item.selected {
    background: var(--surface-hover);
}

.picker-item span {
    min-width: 0;
    overflow-wrap: anywhere;
}

.picker-item small {
    flex-shrink: 0;
    color: var(--text-muted);
    font-size: 0.75rem;
}

.picker-empty {
    margin: 1rem 0;
    color: var(--text-muted);
    font-size: 0.85rem;
    text-align: center;
}

.ordered-memos {
    display: flex;
    flex-direction: column;
    gap: 0.5rem;
    padding: 0;
    margin: 0;
    list-style: none;
}

.memo-item {
    display: flex;
    align-items: center;
    gap: 0.75rem;
    padding: 0.75rem;
    border: 1px solid var(--border);
    border-radius: 4px;
    background: var(--bg);
}

.memo-index {
    flex-shrink: 0;
    color: var(--text-muted);
    font-variant-numeric: tabular-nums;
}

.memo-name {
    flex: 1;
    min-width: 0;
    overflow-wrap: anywhere;
}

.private-label {
    margin-left: 0.5rem;
    color: var(--text-muted);
    font-size: 0.75rem;
}

.item-actions,
.form-actions {
    display: flex;
    align-items: center;
    gap: 0.4rem;
}

.form-actions {
    justify-content: flex-end;
    margin-top: 1.5rem;
}

.memo-config button {
    flex-shrink: 0;
    padding: 0.45rem 0.7rem;
    border: 1px solid var(--border);
    border-radius: 4px;
    background: var(--surface);
    color: var(--text-secondary);
}

.memo-config button:hover {
    background: var(--surface-hover);
    color: var(--text);
}

.memo-config button:disabled {
    opacity: 0.35;
}

.memo-config .remove-button {
    color: #ff8585;
}

.memo-config .save-button {
    border-color: transparent;
    background: var(--accent);
    color: #fff;
}

.memo-config .save-button:hover {
    background: var(--accent-hover);
}

.empty-message {
    color: var(--text-muted);
    text-align: center;
}

.error-message {
    color: #ff8585;
    font-size: 0.9rem;
}

@media (max-width: 480px) {
    .memo-config {
        padding: 1rem;
    }

    .memo-item {
        flex-wrap: wrap;
    }

    .item-actions {
        margin-left: auto;
    }
}
</style>
