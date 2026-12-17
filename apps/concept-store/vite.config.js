import { defineConfig } from "vite";

// `npm run build` writes the page into `public/`, which `server.mjs` serves.
// `npm run dev` serves it live and sends the server routes to `server.mjs`.
export default defineConfig({
  build: { outDir: "public", emptyOutDir: true },
  server: {
    proxy: {
      "/nuance-live-session": "http://localhost:8810",
      "/catalog": "http://localhost:8810",
      "/debug": "http://localhost:8810",
      "/health": "http://localhost:8810",
    },
  },
});
