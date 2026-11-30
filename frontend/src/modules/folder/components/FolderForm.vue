<script setup lang="ts">
import { ref } from "vue";

import { createFolder, updateFolder } from "../api/folder.api";
import type { Folder } from "../folder.types";

const props = defineProps<{
    folder?: Folder;
}>();

const emit = defineEmits<{
    saved: [folder: Folder];
    cancel: [];
}>();

const name = ref(props.folder?.name ?? "");
const isPublic = ref(props.folder?.isPublic ?? false);

const saving = ref(false);
const error = ref<string | null>(null);

async function save(): Promise<void> {
    if (saving.value || !name.value.trim()) {
        return;
    }

    saving.value = true;
    error.value = null;

    try {
        const result = props.folder
            ? await updateFolder(props.folder.id, name.value, isPublic.value)
            : await createFolder(name.value, isPublic.value);

        emit("saved", result);
    } catch {
        error.value = "폴더를 저장하지 못했습니다.";
    } finally {
        saving.value = false;
    }
}
</script>

<template>
    <form class="folder-form" @submit.prevent="save">
        <h2>{{ folder ? "폴더 수정" : "새 폴더" }}</h2>

        <label for="folder-name-input">폴더 이름</label>

        <input
            id="folder-name-input"
            v-model="name"
            class="name-input"
            type="text"
            placeholder="폴더 이름을 입력하세요..."
            :disabled="saving"
            required
        />

        <label class="visibility-option">
            <input v-model="isPublic" type="checkbox" :disabled="saving" />
            공개
        </label>

        <p v-if="error" class="error-message" role="alert">
            {{ error }}
        </p>

        <div class="form-actions">
            <button
                type="button"
                class="cancel-button"
                :disabled="saving"
                @click="emit('cancel')"
            >
                취소
            </button>

            <button
                type="submit"
                class="save-button"
                :disabled="saving || !name.trim()"
            >
                {{ saving ? "저장 중..." : folder ? "저장" : "생성" }}
            </button>
        </div>
    </form>
</template>

<style scoped>
.folder-form {
    display: flex;
    flex-direction: column;
    gap: 1rem;
    padding: 1.5rem;
    margin-bottom: 1.5rem;
    border: 1px solid var(--border);
    border-radius: 6px;
    background: var(--surface);
}

.folder-form h2 {
    margin: 0 0 0.5rem;
    font-size: 1.3rem;
}

.folder-form label {
    color: var(--text-secondary);
}

.name-input {
    width: 100%;
    padding: 0.8rem 1rem;
    border: 1px solid var(--border);
    border-radius: 4px;
    background: var(--bg);
    color: var(--text);
}

.name-input::placeholder {
    color: var(--text-muted);
}

.visibility-option {
    display: flex;
    align-items: center;
    gap: 0.5rem;
}

.visibility-option input {
    accent-color: var(--accent);
}

.form-actions {
    display: flex;
    justify-content: flex-end;
    gap: 0.6rem;
}

.cancel-button,
.save-button {
    padding: 0.6rem 1rem;
    border: 0;
    border-radius: 4px;
    font-weight: 600;
}

.cancel-button {
    background: transparent;
    color: var(--text-secondary);
}

.cancel-button:hover {
    background: var(--surface-hover);
}

.save-button {
    background: var(--accent);
    color: #fff;
}

.save-button:hover {
    background: var(--accent-hover);
}

button:disabled {
    opacity: 0.5;
}

.error-message {
    margin: 0;
    color: #ff8585;
    font-size: 0.9rem;
}
</style>
