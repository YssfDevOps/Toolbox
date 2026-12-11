import { defineConfig, type Plugin } from "vitest/config";
import react from "@vitejs/plugin-react";
import { fileURLToPath } from "node:url";

/** `vite --mode demo`: la interfaz con datos de ejemplo, sin Tauri (para revisar el diseño y hacer capturas). */
function demoApi(): Plugin {
  const demo = fileURLToPath(new URL("./src/demo/api.ts", import.meta.url));
  return {
    name: "toolbox-demo-api",
    enforce: "pre",
    async resolveId(source, importer, options) {
      if (!importer || importer === demo || !/(^|\/)api(\.ts)?$/.test(source)) return null;
      const r = await this.resolve(source, importer, { ...options, skipSelf: true });
      return r && r.id.replace(/\\/g, "/").endsWith("/src/api.ts") ? demo : null;
    },
  };
}

export default defineConfig(({ mode }) => ({
  plugins: [react(), ...(mode === "demo" ? [demoApi()] : [])],
  clearScreen: false,
  server: {
    port: 1420,
    strictPort: true,
    watch: { ignored: ["**/src-tauri/**", "**/third_party/**"] },
  },
  test: {
    environment: "jsdom",
    globals: true,
    setupFiles: "./src/test-setup.ts",
    include: ["src/**/*.test.{ts,tsx}"],
  },
}));
