<script setup lang="ts">
import { ref, watch } from "vue";

import { useRouter } from "vue-router";
import FolderForm from "@/modules/folder/components/FolderForm.vue";

import { useAuth } from "@/modules/auth/composables/useAuth";
import { getFolders } from "@/modules/folder/api/folder.api";
import type { Folder } from "@/modules/folder/folder.types";

import FolderCard from "@/modules/folder/components/FolderCard.vue";

const { state } = useAuth();

const folders = ref<Folder[]>([]);
const loading = ref(true);
const error = ref<string | null>(null);

const router = useRouter();
const creating = ref(false);

async function handleCreated(folder: Folder): Promise<void> {
    creating.value = false;

    await router.push({
        name: "folder-detail",
        params: { id: folder.id },
    });
}

watch(
    () => state.isAdmin,
    (isAdmin) => {
        if (!isAdmin) {
            creating.value = false;
        }
    },
);

watch(
    [() => state.initialized, () => state.isAdmin],
    async ([initialized], _, onCleanup) => {
        if (!initialized) {
            return;
        }

        let active = true;

        onCleanup(() => {
            active = false;
        });

        loading.value = true;
        error.value = null;
        folders.value = [];

        try {
            const result = await getFolders();

            if (active) {
                folders.value = result;
            }
        } catch {
            if (active) {
                error.value = "폴더 목록을 불러오지 못했습니다.";
            }
        } finally {
            if (active) {
                loading.value = false;
            }
        }
    },
    { immediate: true },
);
</script>

<template>
    <section class="folder-page">
        <div v-if="state.isAdmin" class="folder-actions">
            <button
                v-if="!creating"
                type="button"
                class="create-button"
                @click="creating = true"
            >
                새 폴더
            </button>
        </div>

        <FolderForm
            v-if="state.isAdmin && creating"
            @saved="handleCreated"
            @cancel="creating = false"
        />

        <p v-if="loading" class="status-message">
            폴더 목록을 불러오는 중입니다.
        </p>

        <p v-else-if="error" class="status-message" role="alert">
            {{ error }}
        </p>

        <p v-else-if="folders.length === 0" class="status-message">
            생성된 폴더가 없습니다.
        </p>

        <div v-else class="folder-list">
            <FolderCard
                v-for="folder in folders"
                :key="folder.id"
                :folder="folder"
            />
        </div>
    </section>
</template>

<style scoped>
.folder-page {
    width: 100%;
}

.folder-list {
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
    margin-bottom: 1.5rem;
}

.create-button {
    padding: 0.65rem 1.1rem;
    border: 0;
    border-radius: 4px;
    background: var(--accent);
    color: #fff;
    font-weight: 600;
}

.create-button:hover {
    background: var(--accent-hover);
}
</style>
