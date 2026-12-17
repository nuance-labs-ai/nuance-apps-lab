import { defineConfig } from "vite";

/** `npm run build` writes the page into `public/`, which `server.mjs` serves. */
export default defineConfig({
  build: { outDir: "public", emptyOutDir: true },
  server: {
    proxy: {
      "/nuance-live-session": "http://localhost:8820",
      "/nuance-live-session": "http://localhost:8820",
      "/debug": "http://localhost:8820",
      "/health": "http://localhost:8820",
    },
  },
});
