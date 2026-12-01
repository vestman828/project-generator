<script setup lang="ts">
import { onMounted, onUnmounted, reactive, ref, watch } from "vue";
import type { VerifyRgbInput } from "../auth.types";

type Channel = keyof VerifyRgbInput;

const props = defineProps<{
    disabled?: boolean;
}>();

const emit = defineEmits<{
    apply: [input: VerifyRgbInput];
}>();

const channels = [
    { key: "r", label: "R", color: "#ff6262" },
    { key: "g", label: "G", color: "#63e68c" },
    { key: "b", label: "B", color: "#629dff" },
] as const;

const rgb = reactive<VerifyRgbInput>({
    r: 128,
    g: 128,
    b: 128,
});

const selected = ref<Channel | null>(null);
const dialGroup = ref<HTMLElement | null>(null);

let holdTimeout: ReturnType<typeof setTimeout> | undefined;
let holdInterval: ReturnType<typeof setInterval> | undefined;
let heldKey: string | null = null;

let touchDrag: {
    pointerId: number;
    channel: Channel;
    lastX: number;
    remainder: number;
} | null = null;

function stopRotation(): void {
    clearTimeout(holdTimeout);
    clearInterval(holdInterval);

    holdTimeout = undefined;
    holdInterval = undefined;
    heldKey = null;
}

function selectDial(channel: Channel): void {
    stopRotation();
    selected.value = channel;
}

function deselect(): void {
    stopRotation();
    touchDrag = null;
    selected.value = null;
}

function rotate(channel: Channel, direction: number): void {
    rgb[channel] = Math.min(255, Math.max(0, rgb[channel] + direction));
}

function startTouchDrag(event: PointerEvent, channel: Channel): void {
    if (props.disabled || event.pointerType === "mouse" || !event.isPrimary) {
        return;
    }

    event.preventDefault();

    const target = event.currentTarget as HTMLButtonElement;

    target.focus({ preventScroll: true });
    selectDial(channel);

    touchDrag = {
        pointerId: event.pointerId,
        channel,
        lastX: event.clientX,
        remainder: 0,
    };

    target.setPointerCapture(event.pointerId);
}

function moveTouchDrag(event: PointerEvent): void {
    if (
        !touchDrag ||
        touchDrag.pointerId !== event.pointerId ||
        props.disabled
    ) {
        return;
    }

    const delta = event.clientX - touchDrag.lastX;

    touchDrag.lastX = event.clientX;
    touchDrag.remainder += delta;

    const steps = Math.trunc(touchDrag.remainder);

    if (steps === 0) {
        return;
    }

    touchDrag.remainder -= steps;

    rotate(touchDrag.channel, -steps);
}

function endTouchDrag(event: PointerEvent): void {
    if (touchDrag?.pointerId === event.pointerId) {
        touchDrag = null;
    }
}

function handleKeydown(event: KeyboardEvent, channel: Channel): void {
    if (selected.value !== channel || props.disabled) {
        return;
    }

    if (event.ctrlKey || event.altKey || event.metaKey) {
        return;
    }

    const key = event.key.toLowerCase();

    let direction: number;

    if (key === "a" || key === "arrowleft") {
        direction = 1;
    } else if (key === "d" || key === "arrowright") {
        direction = -1;
    } else {
        return;
    }

    event.preventDefault();

    if (event.repeat) {
        return;
    }

    stopRotation();

    heldKey = key;

    rotate(channel, direction);

    holdTimeout = setTimeout(() => {
        rotate(channel, direction);

        holdInterval = setInterval(() => {
            rotate(channel, direction);
        }, 20);
    }, 200);
}

function handleKeyup(event: KeyboardEvent): void {
    if (event.key.toLowerCase() === heldKey) {
        stopRotation();
    }
}

function deselectOutside(event: PointerEvent): void {
    const target = event.target;

    if (
        !(target instanceof Element) ||
        !dialGroup.value?.contains(target) ||
        !target.closest(".rgb-dial")
    ) {
        deselect();
    }
}

function apply(): void {
    deselect();

    emit("apply", {
        r: rgb.r,
        g: rgb.g,
        b: rgb.b,
    });
}

watch(
    () => props.disabled,
    (disabled) => {
        if (disabled) {
            deselect();
        }
    },
);

onMounted(() => {
    document.addEventListener("pointerdown", deselectOutside);
    window.addEventListener("keyup", handleKeyup);
    window.addEventListener("blur", deselect);
});

onUnmounted(() => {
    stopRotation();

    document.removeEventListener("pointerdown", deselectOutside);
    window.removeEventListener("keyup", handleKeyup);
    window.removeEventListener("blur", deselect);
});
</script>

<template>
    <div class="rgb-panel">
        <div ref="dialGroup" class="dial-group">
            <button
                v-for="channel in channels"
                :key="channel.key"
                type="button"
                class="rgb-dial"
                :class="{ selected: selected === channel.key }"
                :style="{ '--dial-color': channel.color }"
                :disabled="disabled"
                :aria-label="`${channel.label}: ${rgb[channel.key]}`"
                :aria-pressed="selected === channel.key"
                @click="selectDial(channel.key)"
                @focus="selectDial(channel.key)"
                @blur="deselect"
                @keydown="handleKeydown($event, channel.key)"
                @pointerdown="startTouchDrag($event, channel.key)"
                @pointermove="moveTouchDrag"
                @pointerup="endTouchDrag"
                @pointercancel="endTouchDrag"
                @lostpointercapture="endTouchDrag"
            >
                <span class="dial-scale"></span>

                <span
                    class="dial-indicator"
                    :style="{
                        transform: `rotate(${(rgb[channel.key] / 256) * 360}deg)`,
                    }"
                ></span>

                <span class="dial-value">
                    {{ rgb[channel.key] }}
                </span>
            </button>
        </div>

        <button
            type="button"
            class="apply-button"
            :disabled="disabled"
            @click="apply"
        >
            적용
        </button>
    </div>
</template>

<style scoped>
.rgb-panel {
    display: flex;
    flex-direction: column;
    align-items: center;
    gap: 0.5rem;
}

.dial-group {
    display: flex;
    justify-content: center;
    gap: 0.6rem;
}

.rgb-dial {
    position: relative;
    display: grid;
    place-items: center;
    width: 42px;
    height: 42px;
    padding: 0;
    border: 1px solid #536978;
    border-radius: 50%;
    background: radial-gradient(circle, #314858, #142430);
    color: var(--text);
    transition:
        border-color 150ms,
        box-shadow 150ms;
    touch-action: none;
    user-select: none;
}

.rgb-dial:hover {
    border-color: var(--dial-color);
}

.rgb-dial.selected {
    border-color: var(--dial-color);
    box-shadow:
        0 0 8px var(--dial-color),
        inset 0 0 5px var(--dial-color);
    outline: none;
}

.rgb-dial:disabled {
    opacity: 0.6;
}

.dial-scale {
    position: absolute;
    inset: 2px;
    border-radius: 50%;
    background: repeating-conic-gradient(
        #77909f 0deg 1.5deg,
        transparent 1.5deg 30deg
    );
    mask: radial-gradient(circle, transparent 0 82%, #000 83%);
    pointer-events: none;
}

.dial-indicator {
    position: absolute;
    inset: 5px;
    border-radius: 50%;
    pointer-events: none;
}

.dial-indicator::before {
    position: absolute;
    top: 0;
    left: 50%;
    width: 2px;
    height: 5px;
    border-radius: 1px;
    background: var(--dial-color);
    transform: translateX(-50%);
    content: "";
}

.dial-value {
    font-family: Consolas, "D2Coding", monospace;
    font-size: 0.8rem;
    font-weight: 600;
    font-variant-numeric: tabular-nums;
}

.apply-button {
    padding: 0.25rem 0.8rem;
    border: 0;
    border-radius: 3px;
    background: var(--surface);
    color: var(--text-secondary);
    font-size: 0.8rem;
    font-weight: 600;
}

.apply-button:hover {
    background: var(--surface-hover);
    color: var(--text);
}

.apply-button:disabled {
    opacity: 0.5;
}
</style>
