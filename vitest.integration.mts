import { defineConfig } from "vitest/config";
import path from "node:path";
import { loadEnvFile } from "node:process";

// Testes de integração: exigem o Supabase local em execução (npm run db:start) e o .env.local.
try {
  loadEnvFile(path.resolve(import.meta.dirname, ".env.local"));
} catch {
  /* variáveis podem vir do ambiente */
}

export default defineConfig({
  resolve: {
    alias: {
      "@": path.resolve(import.meta.dirname, "src"),
      "server-only": path.resolve(import.meta.dirname, "tests/server-only-stub.ts"),
    },
  },
  test: {
    include: ["tests/integration/**/*.itest.ts"],
    environment: "node",
    testTimeout: 120_000,
    hookTimeout: 120_000,
    fileParallelism: false,
    env: { TZ: "UTC" },
  },
});
