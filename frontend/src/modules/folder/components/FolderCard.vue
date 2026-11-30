<script setup lang="ts">
import { RouterLink } from "vue-router";
import type { Folder } from "../folder.types";

defineProps<{
    folder: Folder;
}>();
</script>

<template>
    <RouterLink
        class="folder-card"
        :to="{ name: 'folder-detail', params: { id: folder.id } }"
    >
        <div class="folder-heading">
            <h2 class="folder-name">{{ folder.name }}</h2>

            <span v-if="!folder.isPublic" class="private-label"> 비공개 </span>
        </div>

        <div class="folder-meta">
            <span>메모 {{ folder.memoIds.length }}개</span>

            <time :datetime="folder.createdAt">
                {{ new Date(folder.createdAt).toLocaleDateString("ko-KR") }}
            </time>
        </div>
    </RouterLink>
</template>

<style scoped>
.folder-card {
    display: block;
    min-width: 0;
    padding: 1.5rem 1.75rem;
    border: 1px solid var(--border);
    border-radius: 6px;
    background: var(--surface);
    transition:
        background-color 150ms,
        border-color 150ms;
}

.folder-card:hover {
    border-color: var(--accent);
    background: var(--surface-hover);
}

.folder-heading {
    display: flex;
    align-items: center;
    gap: 0.75rem;
}

.folder-name {
    min-width: 0;
    margin: 0;
    color: var(--text);
    font-size: 1.3rem;
    font-weight: 600;
    line-height: 1.5;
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
    margin-top: 0.65rem;
    color: var(--text-muted);
    font-size: 0.9rem;
}

@media (max-width: 780px) {
    .folder-card {
        padding: 1.25rem;
    }

    .folder-name {
        font-size: 1.15rem;
    }
}
</style>
