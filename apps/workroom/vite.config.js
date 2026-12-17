import { fileURLToPath } from "node:url";

import { defineConfig } from "vite";

const page = (name) => fileURLToPath(new URL(name, import.meta.url));

/**
 * `npm run build` writes the page into `public/`, which `server.mjs` serves.
 * `npm run dev` serves it live on 8867 and sends the server's routes to
 * `server.mjs` on 8866, so you can run both while editing.
 */
export default defineConfig({
  build: {
    outDir: "public",
    emptyOutDir: true,
    // The stage's distances are container units and its arrangements are media queries. Without a named
    // Safari the minifier writes the queries in the range syntax, which Safari before 16.4 cannot read.
    cssTarget: ["chrome107", "safari16", "firefox104", "edge107"],
    // Two pages: the room, and the canvas a handheld device opens (`remote.mjs` serves it to the network).
    rollupOptions: { input: { main: page("index.html"), remote: page("remote.html") } },
  },
  server: {
    port: 8867,
    strictPort: true,
    proxy: {
      "/nuance-live-session": "http://localhost:8866",
      "/debug": "http://localhost:8866",
      "/health": "http://localhost:8866",
      // The remote canvas's routes, not the page `remote.html`.
      "^/remote/": "http://localhost:8866",
    },
  },
});
