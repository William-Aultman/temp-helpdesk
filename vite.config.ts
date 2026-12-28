import { defineConfig } from "vite";
import react from "@vitejs/plugin-react";
import tailwind from "@tailwindcss/vite";
import { viteSingleFile } from "vite-plugin-singlefile";
export default defineConfig(({ mode }) => {
  const demo = mode === "demo";
  return {
    plugins: [react(), tailwind(), ...(demo ? [viteSingleFile()] : [])],
    base: demo ? "./" : "/",
    define: { __DEMO__: JSON.stringify(demo) },
    build: {
      outDir: demo ? "preview-dist" : "dist",
      emptyOutDir: true,
      assetsInlineLimit: demo ? 10000000 : 4096,
    },
  };
});
