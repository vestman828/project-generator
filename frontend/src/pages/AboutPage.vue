<script setup lang="ts">
import { ref } from "vue";
import { useRouter } from "vue-router";

import { useAuth } from "@/modules/auth/composables/useAuth";
import type { VerifyRgbInput } from "@/modules/auth/auth.types";

import RgbDial from "@/modules/auth/components/RgbDial.vue";
import ResumeTheme from "./ResumeTheme.vue";

const router = useRouter();
const { state, verifyRgb } = useAuth();

const titleColor = ref("var(--text)");
const submitting = ref(false);

async function applyRgb(input: VerifyRgbInput): Promise<void> {
    titleColor.value = `rgb(${input.r}, ${input.g}, ${input.b})`;

    if (
        submitting.value ||
        state.loading ||
        !state.initialized ||
        state.isAdmin
    ) {
        return;
    }

    submitting.value = true;

    try {
        const verified = await verifyRgb(input);

        if (verified && state.rgbVerified) {
            await router.push({ name: "admin-login" });
        }
    } catch {
        // pass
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
                <RgbDial @apply="applyRgb" />
            </div>
        </header>

        <ResumeTheme />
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

@media (max-width: 480px) {
    .about-title {
        font-size: 1.65rem;
    }

    .about-header {
        gap: 0.5rem;
    }
}
</style>
