import { defineConfig } from "vitest/config";
import { fileURLToPath } from "node:url";

// Config separada do vite.config.ts (que usa o preset Lovable/TanStack Start com SSR).
export default defineConfig({
  resolve: {
    alias: { "@": fileURLToPath(new URL("./src", import.meta.url)) },
  },
  test: {
    environment: "node",
    include: ["src/**/*.test.ts"],
  },
});
