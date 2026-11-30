<script setup lang="ts">
import { computed, ref, watch } from "vue";
import { useRoute, useRouter } from "vue-router";

import { useAuth } from "@/modules/auth/composables/useAuth";

import { getImages, deleteImage } from "@/modules/media/api/media.api";

import type { ImageReference } from "@/modules/media/media.types";

import { getMemos } from "@/modules/memo/api/memo.api";
import type { MemoSummary } from "@/modules/memo/memo.types";

import ImageCard from "@/modules/media/components/ImageCard.vue";

const route = useRoute();
const router = useRouter();
const { state } = useAuth();

const images = ref<ImageReference[]>([]);
const memos = ref<MemoSummary[]>([]);

const loading = ref(true);
const deletingImageId = ref<string | null>(null);
const error = ref<string | null>(null);

const memoMap = computed(() => {
    return new Map(memos.value.map((memo) => [memo.id, memo]));
});

watch(
    [() => state.initialized, () => state.isAdmin],
    async ([initialized, isAdmin], _, onCleanup) => {
        if (!initialized) {
            return;
        }

        let active = true;

        onCleanup(() => {
            active = false;
        });

        images.value = [];
        memos.value = [];

        if (!isAdmin) {
            if (route.name === "images") {
                await router.replace({ name: "general" });
            }

            return;
        }

        loading.value = true;
        error.value = null;

        try {
            const [imageList, memoList] = await Promise.all([
                getImages(),
                getMemos(),
            ]);

            if (active) {
                images.value = imageList;
                memos.value = memoList;
            }
        } catch {
            if (active) {
                error.value = "이미지 목록을 불러오지 못했습니다.";
            }
        } finally {
            if (active) {
                loading.value = false;
            }
        }
    },
    { immediate: true },
);

async function handleDelete(image: ImageReference): Promise<void> {
    if (!state.isAdmin || deletingImageId.value !== null) {
        return;
    }

    const message =
        image.memoRefs.length > 0
            ? `현재 ${image.memoRefs.length}개의 메모에서 참조하는 이미지입니다.\n삭제하면 해당 메모에서 이미지가 표시되지 않습니다.\n삭제하시겠습니까?`
            : "이 이미지를 삭제하시겠습니까?";

    if (!window.confirm(message)) {
        return;
    }

    deletingImageId.value = image.imageId;

    try {
        const success = await deleteImage(image.imageId);

        if (!success) {
            throw new Error("Image deletion failed");
        }

        images.value = images.value.filter(
            (item) => item.imageId !== image.imageId,
        );
    } catch {
        window.alert("이미지를 삭제하지 못했습니다.");
    } finally {
        deletingImageId.value = null;
    }
}
</script>

<template>
    <section v-if="state.isAdmin" class="images-page">
        <p v-if="loading" class="status-message">
            이미지 목록을 불러오는 중입니다.
        </p>

        <p v-else-if="error" class="status-message" role="alert">
            {{ error }}
        </p>

        <p v-else-if="images.length === 0" class="status-message">
            저장된 이미지가 없습니다.
        </p>

        <template v-else>
            <div class="images-header">
                <span>전체 이미지 {{ images.length }}개</span>
            </div>

            <div class="image-list">
                <ImageCard
                    v-for="image in images"
                    :key="image.imageId"
                    :image="image"
                    :memo-map="memoMap"
                    :deleting="deletingImageId === image.imageId"
                    :disabled="deletingImageId !== null"
                    @delete="handleDelete"
                />
            </div>
        </template>
    </section>
</template>

<style scoped>
.images-page {
    width: 100%;
    min-width: 0;
}

.images-header {
    display: flex;
    align-items: center;
    justify-content: space-between;
    margin-bottom: 1.25rem;
    color: var(--text-muted);
    font-size: 0.9rem;
}

.image-list {
    display: flex;
    flex-direction: column;
    gap: 1rem;
}

.status-message {
    margin: 4rem 0;
    color: var(--text-muted);
    text-align: center;
}
</style>
