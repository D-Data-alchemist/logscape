import react from "@vitejs/plugin-react";
import { defineConfig } from "vite";

export default defineConfig({
  base: "./", // works from any folder, such as /apps/logscape/
  plugins: [react()],
  build: { outDir: "demo/dist", emptyOutDir: true },
  worker: { format: "es" },
});
