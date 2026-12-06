import { defineConfig } from "vitest/config";

export default defineConfig({
  test: {
    include: ["{shared,server,helper,client}/src/**/*.test.ts"],
  },
});
