<script setup lang="ts">
import { onMounted, onUnmounted, reactive, ref, watch } from "vue";

import { MdEditor, MdPreview } from "md-editor-v3";
import type { ExposeParam } from "md-editor-v3";

import { uploadImage } from "@/modules/media/api/media.api";
import type { MemoInput } from "../memo.types";

import "md-editor-v3/lib/style.css";

const props = defineProps<{
    initial: MemoInput;
    isEdit: boolean;
    saving: boolean;
    saveError: string | null;
}>();

const emit = defineEmits<{
    save: [input: MemoInput];
    cancel: [];
}>();

const form = reactive<MemoInput>({
    title: props.initial.title,
    content: props.initial.content,
    isPublic: props.initial.isPublic,
});

const titleInput = ref<HTMLTextAreaElement | null>(null);
const imageInput = ref<HTMLInputElement | null>(null);
const editorRef = ref<ExposeParam>();

const preview = ref(false);
const uploading = ref(false);
const error = ref<string | null>(null);

function resizeTitle(): void {
    if (!titleInput.value) {
        return;
    }

    titleInput.value.style.height = "auto";
    titleInput.value.style.height = `${titleInput.value.scrollHeight}px`;
}

watch(() => form.title, resizeTitle, { flush: "post" });

onMounted(() => {
    resizeTitle();
    window.addEventListener("resize", resizeTitle);
});

onUnmounted(() => {
    window.removeEventListener("resize", resizeTitle);
});

async function uploadFiles(
    files: File[],
    callback: (urls: string[]) => void,
): Promise<void> {
    if (uploading.value || props.saving || preview.value) {
        callback([]);
        return;
    }

    uploading.value = true;
    error.value = null;

    const urls: string[] = [];

    try {
        for (const file of files) {
            if (file.size > 25_000_000) {
                throw new Error(
                    "이미지는 최대 25 MB까지 업로드할 수 있습니다.",
                );
            }

            const image = await uploadImage(file);
            urls.push(image.path);
        }
    } catch (cause) {
        error.value =
            cause instanceof Error
                ? cause.message
                : "이미지를 업로드하지 못했습니다.";
    } finally {
        try {
            callback(urls);
        } finally {
            uploading.value = false;
        }
    }
}

function handleEditorUpload(
    files: File[],
    callback: (urls: string[]) => void,
): void {
    void uploadFiles(files, callback);
}

function openImageSelector(): void {
    imageInput.value?.click();
}

async function handleImageSelection(event: Event): Promise<void> {
    const input = event.target as HTMLInputElement;
    const files = Array.from(input.files ?? []);

    input.value = "";

    if (files.length === 0) {
        return;
    }

    await uploadFiles(files, (urls) => {
        if (urls.length === 0) {
            return;
        }

        const markdown = urls.map((url) => `![image](${url})`).join("\n\n");

        editorRef.value?.insert((selectedText) => ({
            targetValue: `${selectedText}\n\n${markdown}\n\n`,
            select: false,
        }));
    });
}

function togglePreview(): void {
    preview.value = !preview.value;
}

function save(): void {
    if (props.saving || uploading.value) {
        return;
    }

    error.value = null;

    if (form.title.length < 1 || form.title.length > 70) {
        error.value = "제목은 1자 이상 70자 이하로 입력하세요.";
        return;
    }

    if (form.content.length === 0) {
        error.value = "메모 내용을 입력하세요.";
        return;
    }

    if (new TextEncoder().encode(form.content).byteLength > 14_000_000) {
        error.value = "메모 본문은 최대 14 MB까지 저장할 수 있습니다.";
        return;
    }

    emit("save", {
        title: form.title,
        content: form.content,
        isPublic: form.isPublic,
    });
}
</script>

<template>
    <main class="memo-editor">
        <div class="editor-content">
            <header class="memo-meta">
                <textarea
                    ref="titleInput"
                    v-model="form.title"
                    aria-label="메모 제목"
                    class="memo-title"
                    rows="1"
                    placeholder="제목을 입력하세요..."
                    spellcheck="false"
                    maxlength="70"
                    :disabled="saving"
                ></textarea>
            </header>

            <div class="writing-area">
                <MdEditor
                    v-show="!preview"
                    id="memo-writing-editor"
                    ref="editorRef"
                    v-model="form.content"
                    class="markdown-editor"
                    theme="dark"
                    language="en-US"
                    placeholder="내용을 입력하세요..."
                    :toolbars="[]"
                    :footers="[]"
                    :preview="false"
                    :read-only="saving"
                    no-prettier
                    @onUploadImg="handleEditorUpload"
                />

                <div v-if="preview" class="preview-area">
                    <MdPreview
                        id="memo-writing-preview"
                        :model-value="form.content"
                        theme="dark"
                        language="en-US"
                        preview-theme="github"
                        code-theme="github"
                    />
                </div>
            </div>
        </div>

        <p v-if="error || saveError" class="editor-error" role="alert">
            {{ error || saveError }}
        </p>

        <input
            ref="imageInput"
            type="file"
            accept="image/jpeg,image/png,image/gif,image/webp"
            multiple
            hidden
            @change="handleImageSelection"
        />

        <footer class="editor-footer">
            <button
                type="button"
                class="cancel-button"
                :disabled="saving || uploading"
                @click="emit('cancel')"
            >
                취소
            </button>

            <div class="footer-actions">
                <label class="visibility-option">
                    <input
                        v-model="form.isPublic"
                        type="checkbox"
                        :disabled="saving"
                    />
                    공개
                </label>

                <button
                    type="button"
                    class="btn btn-secondary"
                    :disabled="saving || uploading || preview"
                    @click="openImageSelector"
                >
                    {{ uploading ? "업로드 중..." : "이미지" }}
                </button>

                <button
                    type="button"
                    class="btn btn-secondary"
                    :aria-pressed="preview"
                    :disabled="saving || uploading"
                    @click="togglePreview"
                >
                    {{ preview ? "편집하기" : "미리보기" }}
                </button>

                <button
                    type="button"
                    class="btn btn-publish"
                    :disabled="saving || uploading"
                    @click="save"
                >
                    {{
                        saving ? "저장 중..." : isEdit ? "저장하기" : "출간하기"
                    }}
                </button>
            </div>
        </footer>
    </main>
</template>

<style scoped>
.memo-editor {
    display: flex;
    flex-direction: column;
    width: 100%;
    height: 100dvh;
    min-height: 0;
    background: var(--bg);
    color: var(--text);
}

.editor-content {
    position: relative;
    display: flex;
    flex: 1;
    flex-direction: column;
    min-height: 0;
}

.editor-content::before {
    content: "";
    position: absolute;
    inset: 0 auto 0 0;
    width: 6px;
    background: #286d88;
    pointer-events: none;
    z-index: 1;
}

.memo-meta {
    flex: none;
    width: 100%;
    min-width: 0;
    padding: 2.65rem 3rem 0.9rem;
}

.memo-title {
    display: block;
    width: 100%;
    min-height: 3.5rem;
    padding: 0;
    resize: none;
    overflow: hidden;
    border: 0;
    outline: none;
    box-shadow: none;
    background: transparent;
    color: var(--text);
    font-size: clamp(1.65rem, 2.3vw, 2.65rem);
    font-weight: 700;
    line-height: 1.35;
    letter-spacing: -0.035em;
}

.memo-title::placeholder {
    color: var(--text-muted);
    opacity: 1;
}

.writing-area {
    display: flex;
    flex: 1;
    width: 100%;
    min-width: 0;
    min-height: 0;
    overflow: hidden;
}

.markdown-editor {
    --md-bk-color: var(--bg);
    --md-color: var(--text);
    --md-border-color: transparent;

    flex: 1;
    width: 100%;
    height: 100%;
    min-height: 0;
    border: 0;
    background: transparent;
}

.markdown-editor :deep(.cm-editor) {
    background: transparent;
    color: var(--text);
}

.markdown-editor :deep(.cm-scroller) {
    font-family: Consolas, "D2Coding", "Noto Sans Mono CJK KR", monospace;
    font-size: 1.07rem;
    line-height: 1.75;
}

.markdown-editor :deep(.cm-content) {
    padding: 0.7rem 3rem 2rem;
    caret-color: var(--text);
}

.markdown-editor :deep(.cm-placeholder) {
    color: var(--text-muted);
}

/* textarea 기반 버전의 MdEditor에도 동일한 스타일 적용 */
.markdown-editor :deep(textarea) {
    padding: 0.7rem 3rem 2rem;
    background: transparent;
    color: var(--text);
    font-family: Consolas, "D2Coding", "Noto Sans Mono CJK KR", monospace;
    font-size: 1.07rem;
    line-height: 1.75;
    letter-spacing: -0.012em;
}

.preview-area {
    flex: 1;
    min-width: 0;
    overflow-y: auto;
    padding: 0.7rem 3rem 2rem;
}

.preview-area :deep(.md-editor) {
    --md-bk-color: var(--bg);

    background: transparent;
}

.preview-area :deep(.md-editor-preview-wrapper) {
    padding: 0;
}

.editor-error {
    margin: 0;
    padding: 0.6rem 1.35rem;
    background: var(--surface);
    color: #ff8585;
    font-size: 0.9rem;
}

.editor-footer {
    display: flex;
    flex: none;
    align-items: center;
    justify-content: space-between;
    gap: 0.75rem;
    min-height: 4rem;
    padding: 0.5rem 1.25rem 0.5rem 1.35rem;
    background: var(--surface);
    border-top: 1px solid var(--border);
}

.cancel-button {
    appearance: none;
    padding: 0.4rem 0.75rem;
    border: 0;
    border-radius: 4px;
    background: transparent;
    color: var(--text-secondary);
    font-size: 1.05rem;
    font-weight: 600;
}

.cancel-button:hover {
    background: var(--surface-hover);
    color: var(--text);
}

.footer-actions {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    justify-content: flex-end;
    gap: 0.6rem;
}

.visibility-option {
    display: flex;
    align-items: center;
    gap: 0.35rem;
    color: var(--text-secondary);
    white-space: nowrap;
}

.visibility-option input {
    accent-color: var(--accent);
}

.btn {
    padding: 0.57rem 1.1rem;
    border: 0;
    border-radius: 4px;
    font-size: 1rem;
    font-weight: 700;
    white-space: nowrap;
}

.btn-secondary {
    background: #20394b;
    color: var(--text-secondary);
}

.btn-secondary:hover,
.btn-secondary[aria-pressed="true"] {
    background: #193a4e;
    color: #92d2e9;
}

.btn-publish {
    background: var(--accent);
    color: #fff;
}

.btn-publish:hover {
    background: var(--accent-hover);
}

button:disabled {
    opacity: 0.5;
}

@media (max-width: 1100px) {
    .memo-meta {
        padding: 2rem 2rem 0.65rem;
    }

    .markdown-editor :deep(.cm-content),
    .markdown-editor :deep(textarea),
    .preview-area {
        padding-inline: 2rem;
    }
}

@media (max-width: 780px) {
    .memo-meta {
        padding: 1.4rem 1.5rem 0.5rem;
    }

    .markdown-editor :deep(.cm-content),
    .markdown-editor :deep(textarea),
    .preview-area {
        padding-inline: 1.5rem;
    }

    .editor-footer {
        padding-inline: 0.6rem;
    }

    .footer-actions {
        gap: 0.3rem;
    }

    .btn {
        padding-inline: 0.65rem;
        font-size: 0.9rem;
    }
}

@media (max-width: 390px) {
    .cancel-button {
        padding: 0.3rem;
        font-size: 0.85rem;
    }

    .btn,
    .visibility-option {
        font-size: 0.8rem;
    }
}
</style>
