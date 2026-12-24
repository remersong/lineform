import tailwindcss from "@tailwindcss/vite";
import react from "@vitejs/plugin-react";
import { defineConfig } from "vite";

// The API Worker serves dist/ as static assets (same origin as /v1 and /b).
export default defineConfig({
  plugins: [react(), tailwindcss()],
  worker: { format: "es" },
});
