<script setup lang="ts">
import { MdPreview } from "md-editor-v3";
import type { Memo } from "../memo.types";

import "md-editor-v3/lib/preview.css";

defineProps<{
    memo: Memo;
}>();
</script>

<template>
    <article class="memo-viewer">
        <header class="memo-header">
            <h1 class="memo-title">{{ memo.title }}</h1>

            <div class="memo-meta">
                <time :datetime="memo.createdAt">
                    {{ new Date(memo.createdAt).toLocaleDateString("ko-KR") }}
                </time>

                <span v-if="!memo.isPublic" class="private-label">
                    비공개
                </span>
            </div>
        </header>

        <div class="memo-body">
            <MdPreview
                :id="`memo-${memo.id}`"
                :model-value="memo.content"
                theme="dark"
                language="en-US"
                preview-theme="github"
                code-theme="github"
            />
        </div>
    </article>
</template>

<style scoped>
.memo-viewer {
    min-width: 0;
}

.memo-header {
    padding-bottom: 1.75rem;
    border-bottom: 1px solid var(--border);
}

.memo-title {
    margin: 0 0 1rem;
    color: var(--text);
    font-size: clamp(1.75rem, 3vw, 2.5rem);
    font-weight: 700;
    line-height: 1.4;
    letter-spacing: -0.035em;
    overflow-wrap: anywhere;
}

.memo-meta {
    display: flex;
    align-items: center;
    gap: 1rem;
    color: var(--text-muted);
    font-size: 0.9rem;
}

.private-label {
    padding: 0.2rem 0.5rem;
    border: 1px solid var(--border);
    border-radius: 4px;
}

.memo-body {
    min-width: 0;
    padding-top: 1.75rem;
}

.memo-body :deep(.md-editor) {
    background: transparent;
}

.memo-body :deep(.md-editor-preview-wrapper) {
    padding: 0;
}
</style>
