import { fileURLToPath } from "node:url";
import react from "@vitejs/plugin-react";
import { defineConfig } from "vite";

// Output goes straight into the iOS spike, which copies it into its "bundle cache" at launch.
export default defineConfig({
  plugins: [react()],
  base: "/",
  build: {
    outDir: fileURLToPath(new URL("../ios/Bundles/test-app", import.meta.url)),
    emptyOutDir: true,
  },
});
