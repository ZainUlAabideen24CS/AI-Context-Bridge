import { resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { defineConfig } from "vite";
import react from "@vitejs/plugin-react";

const projectRoot = fileURLToPath(new URL(".", import.meta.url));
const popupRoot = resolve(projectRoot, "src/popup");

export default defineConfig({
  root: popupRoot,
  plugins: [react()],
  publicDir: resolve(projectRoot, "public"),
  build: {
    outDir: resolve(projectRoot, "dist"),
    emptyOutDir: true,
    rollupOptions: {
      input: {
        popup: resolve(popupRoot, "index.html"),
      },
    },
  },
});
