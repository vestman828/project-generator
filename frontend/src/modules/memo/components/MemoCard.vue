<script setup lang="ts">
import { RouterLink } from "vue-router";
import type { MemoSummary } from "../memo.types";

defineProps<{
    memo: MemoSummary;
}>();
</script>

<template>
    <RouterLink
        class="memo-card"
        :to="{ name: 'memo-detail', params: { id: memo.id } }"
    >
        <div class="memo-heading">
            <h2 class="memo-title">{{ memo.title }}</h2>

            <span v-if="!memo.isPublic" class="private-label"> 비공개 </span>
        </div>

        <time class="memo-date" :datetime="memo.createdAt">
            {{ new Date(memo.createdAt).toLocaleDateString("ko-KR") }}
        </time>
    </RouterLink>
</template>

<style scoped>
.memo-card {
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

.memo-card:hover {
    border-color: var(--accent);
    background: var(--surface-hover);
}

.memo-heading {
    display: flex;
    align-items: center;
    gap: 0.75rem;
}

.memo-title {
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

.memo-date {
    display: block;
    margin-top: 0.65rem;
    color: var(--text-muted);
    font-size: 0.9rem;
}

@media (max-width: 780px) {
    .memo-card {
        padding: 1.25rem;
    }

    .memo-title {
        font-size: 1.15rem;
    }
}
</style>
