import { fileURLToPath } from "node:url";
import { defineConfig } from "vitest/config";

// Unit tests for the pure logic in src/lib (wire seams, capability gates, config
// resolution) and component tests beside the components. The default environment
// is node: the clients read config through runtimeConfig(), which takes its server
// path when there is no `window`. A component test opts into a DOM with
// `// @vitest-environment jsdom` at the top of the file.
export default defineConfig({
  resolve: {
    alias: { "@": fileURLToPath(new URL("./src", import.meta.url)) },
  },
  test: {
    include: ["src/**/*.test.{ts,tsx}"],
    environment: "node",
  },
});
