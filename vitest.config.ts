import { defineConfig } from "vitest/config";

export default defineConfig({
  test: {
    include: ["{shared,server,desktop,client}/src/**/*.test.ts"],
  },
});
