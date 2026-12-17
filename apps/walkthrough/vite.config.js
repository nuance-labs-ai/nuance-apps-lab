import { defineConfig } from "vite";

/**
 * The app's own server, for the routes the development server passes on to it. Each request is marked as passed
 * on (`xfwd`), which the server reads as any proxy's mark: a development server may be told to listen to the
 * network, so its page is shown the server's own project, opens no other, and shows its board on no phone.
 */
const SERVER = { target: "http://localhost:8834", changeOrigin: true, xfwd: true };

// `npm run build` writes the page into `public/`, which `server.mjs` serves.
// `npm run dev` serves it live and sends the server's routes to `server.mjs`.
export default defineConfig({
  build: {
    outDir: "public",
    emptyOutDir: true,
    // The page's arrangements are media queries. Without a named Safari the minifier writes them in the range
    // syntax (`width >= 860px`), which Safari before 16.4 cannot read, so those browsers would drop every one.
    cssTarget: ["chrome107", "safari16", "firefox104", "edge107"],
    // Two pages: the call's, and the board alone, which a sharing's listener serves to a phone or a tablet.
    rollupOptions: { input: { index: "index.html", hand: "hand.html" } },
  },
  server: {
    proxy: Object.fromEntries(["/session", "/think", "/code", "/map", "/projects", "/make", "/share", "/debug", "/health"].map((route) => [route, SERVER])),
  },
});
