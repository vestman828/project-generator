import { defineConfig } from "vitest/config";
import { loadEnv } from "vite";
import { resolve } from "node:path";

export default defineConfig({
    test: {
        globals: true,
        environment: "node",
        include: ["test/**/*.ts"],
        env: loadEnv("test", resolve(process.cwd(), ".."), "TEST_"),
    },
});
