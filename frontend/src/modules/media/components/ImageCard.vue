<script setup lang="ts">
import { computed, ref } from "vue";
import { RouterLink } from "vue-router";

import type { ImageReference } from "../media.types";
import type { MemoSummary } from "@/modules/memo/memo.types";

const props = defineProps<{
    image: ImageReference;
    memoMap: Map<string, MemoSummary>;
    deleting: boolean;
    disabled: boolean;
}>();

const emit = defineEmits<{
    delete: [image: ImageReference];
}>();

const imagePath = computed(() => `/media/images/${props.image.imageId}`);
const copied = ref(false);

async function copyPath(): Promise<void> {
    try {
        await navigator.clipboard.writeText(imagePath.value);
        copied.value = true;
    } catch {
        window.alert("이미지 경로를 복사하지 못했습니다.");
    }
}
</script>

<template>
    <article class="image-card">
        <a
            class="image-preview"
            :href="imagePath"
            target="_blank"
            rel="noopener noreferrer"
            title="원본 이미지 열기"
        >
            <img :src="imagePath" :alt="image.imageId" loading="lazy" />
        </a>

        <div class="image-info">
            <h2 class="image-id">{{ image.imageId }}</h2>

            <div class="image-path">
                {{ imagePath }}
            </div>

            <p class="reference-count">
                참조 메모 {{ image.memoRefs.length }}개
            </p>

            <ul v-if="image.memoRefs.length > 0" class="reference-list">
                <li v-for="memoId in image.memoRefs" :key="memoId">
                    <RouterLink
                        v-if="memoMap.has(memoId)"
                        :to="{
                            name: 'memo-detail',
                            params: { id: memoId },
                        }"
                    >
                        {{ memoMap.get(memoId)?.title }}

                        <small v-if="memoMap.get(memoId)?.isPublic === false">
                            (비공개)
                        </small>
                    </RouterLink>

                    <span v-else>{{ memoId }}</span>
                </li>
            </ul>

            <p v-else class="unreferenced-label">참조되지 않는 이미지</p>

            <div class="image-actions">
                <button type="button" :disabled="disabled" @click="copyPath">
                    {{ copied ? "복사 완료" : "경로 복사" }}
                </button>

                <button
                    type="button"
                    class="delete-button"
                    :disabled="disabled"
                    @click="emit('delete', image)"
                >
                    {{ deleting ? "삭제 중..." : "삭제" }}
                </button>
            </div>
        </div>
    </article>
</template>

<style scoped>
.image-card {
    display: flex;
    align-items: flex-start;
    gap: 1.5rem;
    min-width: 0;
    padding: 1.25rem;
    border: 1px solid var(--border);
    border-radius: 6px;
    background: var(--surface);
}

.image-preview {
    display: flex;
    flex-shrink: 0;
    align-items: center;
    justify-content: center;
    width: 180px;
    height: 140px;
    overflow: hidden;
    border: 1px solid var(--border);
    border-radius: 4px;
    background: var(--bg);
}

.image-preview:hover {
    border-color: var(--accent);
}

.image-preview img {
    display: block;
    width: 100%;
    height: 100%;
    object-fit: contain;
}

.image-info {
    flex: 1;
    min-width: 0;
}

.image-id {
    margin: 0 0 0.5rem;
    color: var(--text);
    font-family: Consolas, "D2Coding", monospace;
    font-size: 1rem;
    font-weight: 600;
    overflow-wrap: anywhere;
}

.image-path {
    color: var(--text-muted);
    font-family: Consolas, "D2Coding", monospace;
    font-size: 0.8rem;
    overflow-wrap: anywhere;
    user-select: all;
}

.reference-count {
    margin: 1rem 0 0.5rem;
    color: var(--text-secondary);
    font-size: 0.9rem;
}

.reference-list {
    display: flex;
    flex-direction: column;
    gap: 0.4rem;
    max-height: 150px;
    margin: 0;
    padding-left: 1.25rem;
    overflow-y: auto;
    color: var(--text-secondary);
    font-size: 0.9rem;
    overflow-wrap: anywhere;
}

.reference-list a:hover {
    color: var(--text);
    text-decoration: underline;
}

.reference-list small {
    color: var(--text-muted);
}

.unreferenced-label {
    margin: 0.5rem 0;
    color: var(--text-muted);
    font-size: 0.85rem;
}

.image-actions {
    display: flex;
    justify-content: flex-end;
    gap: 0.6rem;
    margin-top: 1rem;
}

.image-actions button {
    padding: 0.5rem 0.9rem;
    border: 1px solid var(--border);
    border-radius: 4px;
    background: var(--bg);
    color: var(--text-secondary);
    font-size: 0.85rem;
}

.image-actions button:hover {
    background: var(--surface-hover);
    color: var(--text);
}

.image-actions .delete-button {
    color: #ff8585;
}

.image-actions .delete-button:hover {
    border-color: #ff8585;
    background: #492b32;
}

.image-actions button:disabled {
    opacity: 0.5;
}

@media (max-width: 600px) {
    .image-card {
        flex-direction: column;
        gap: 1rem;
    }

    .image-preview {
        width: 100%;
        height: 160px;
    }

    .image-info {
        width: 100%;
    }
}
</style>
