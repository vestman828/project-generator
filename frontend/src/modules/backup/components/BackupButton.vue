<template>
    <a class="backup-button" href="/backup"> 백업 </a>
</template>

<style scoped>
.backup-button {
    display: inline-flex;
    align-items: center;
    justify-content: center;
    padding: 0.55rem 0.9rem;
    border: 1px solid var(--border);
    border-radius: 4px;
    background: transparent;
    color: var(--text-secondary);
    white-space: nowrap;
    cursor: pointer;
}

.backup-button:hover {
    background: var(--surface-hover);
    color: var(--text);
}
</style>
