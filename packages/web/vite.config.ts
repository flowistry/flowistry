import { defineConfig } from "vite";
import react from "@vitejs/plugin-react";
import tailwindcss from "@tailwindcss/vite";

export default defineConfig({
  plugins: [react(), tailwindcss()],
  // Serve the linked workspace package from source so changes to core's dist
  // are picked up without forcing dependency re-optimization.
  optimizeDeps: { exclude: ["@flowistry/core"] },
  server: {
    proxy: {
      "/api": "http://localhost:8080",
    },
  },
});
