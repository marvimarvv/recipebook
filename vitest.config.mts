import { defineConfig } from "vitest/config";

export default defineConfig({
  // Resolves the "@/*" imports from tsconfig.json's paths.
  resolve: { tsconfigPaths: true },
});
