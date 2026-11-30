<script setup lang="ts">
import { ref } from "vue";
import { useRouter } from "vue-router";

import { useAuth } from "@/modules/auth/composables/useAuth";
import type { VerifyRgbInput } from "@/modules/auth/auth.types";

import RgbDial from "@/modules/auth/components/RgbDial.vue";

const router = useRouter();
const { state, verifyRgb } = useAuth();

const titleColor = ref("var(--text)");
const submitting = ref(false);
const error = ref<string | null>(null);

async function applyRgb(input: VerifyRgbInput): Promise<void> {
    if (submitting.value) {
        return;
    }

    titleColor.value = `rgb(${input.r}, ${input.g}, ${input.b})`;

    error.value = null;

    if (state.isAdmin) {
        return;
    }

    submitting.value = true;

    try {
        const verified = await verifyRgb(input);

        if (verified && state.rgbVerified) {
            await router.push({ name: "admin-login" });
        }
    } catch {
        error.value = "요청을 처리하지 못했습니다.";
    } finally {
        submitting.value = false;
    }
}
</script>

<template>
    <section class="about-page">
        <header class="about-header">
            <h1 class="about-title" :style="{ color: titleColor }">About Me</h1>

            <div class="rgb-section">
                <RgbDial
                    :disabled="
                        submitting || state.loading || !state.initialized
                    "
                    @apply="applyRgb"
                />

                <p v-if="error" class="error-message" role="alert">
                    {{ error }}
                </p>
            </div>
        </header>

        <div class="about-content">
            <section class="about-section">
                <h2>Introduction</h2>
                <!-- 자기소개 작성 영역 -->
            </section>

            <section class="about-section">
                <h2>Experience</h2>
                <!-- 이력서 작성 영역 -->
            </section>

            <section class="about-section">
                <h2>Portfolio</h2>
                <!-- 포트폴리오 작성 영역 -->
            </section>
        </div>
    </section>
</template>

<style scoped>
.about-page {
    width: 100%;
}

.about-header {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 1rem;
    padding: 1rem 0 1.5rem;
    border-bottom: 1px solid var(--border);
}

.about-title {
    min-width: 0;
    margin: 0;
    font-size: clamp(2rem, 5vw, 3rem);
    font-weight: 700;
    letter-spacing: -0.035em;
    overflow-wrap: anywhere;
    transition: color 150ms;
}

.rgb-section {
    flex-shrink: 0;
    margin-left: auto;
}

.about-content {
    display: flex;
    flex-direction: column;
    gap: 2.5rem;
    padding: 2rem 0;
}

.about-section {
    color: var(--text-secondary);
    line-height: 1.8;
}

.about-section h2 {
    margin: 0 0 1rem;
    color: var(--text);
    font-size: 1.35rem;
    font-weight: 600;
}

.error-message {
    max-width: 150px;
    margin: 0.5rem 0 0;
    color: #ff8585;
    font-size: 0.75rem;
    text-align: center;
}

@media (max-width: 480px) {
    .about-title {
        font-size: 1.65rem;
    }

    .about-header {
        gap: 0.5rem;
    }
}
</style>
