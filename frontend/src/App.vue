<script setup lang="ts">
import { RouterView } from "vue-router";

import { useAuth } from "@/modules/auth/composables/useAuth";

const { state, refreshAuth } = useAuth();
</script>

<template>
    <div v-if="state.error" class="auth-error" role="alert">
        <span>{{ state.error }}</span>

        <button type="button" :disabled="state.loading" @click="refreshAuth">
            다시 시도
        </button>
    </div>

    <RouterView />
</template>

<style scoped>
.auth-error {
    display: flex;
    align-items: center;
    justify-content: center;
    gap: 1rem;
    padding: 0.75rem 1rem;
    background: #fff1f0;
    color: #a12622;
    font-size: 0.9rem;
}

.auth-error button {
    padding: 0.4rem 0.8rem;
    border: 1px solid #a12622;
    border-radius: 4px;
    background: transparent;
    color: inherit;
}
</style>
