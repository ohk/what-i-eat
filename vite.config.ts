import path from "path";
import { fileURLToPath } from "url";
import { defineConfig } from "vite";
import react from "@vitejs/plugin-react";
import tailwindcss from "@tailwindcss/vite";
import { cloudflare } from "@cloudflare/vite-plugin";
import { VitePWA } from "vite-plugin-pwa";

const __dirname = path.dirname(fileURLToPath(import.meta.url));

export default defineConfig(({ command }) => ({
  define: {
    __APP_BUILD_TIMESTAMP__: JSON.stringify(Math.floor(Date.now() / 1000)),
    // Dev-only auth bypass. `command` is "serve" for `vite` (dev) and "build"
    // for the production `vite build` used by `npm run deploy`, so this is
    // statically replaced with `false` in production and dead-code eliminated.
    __DEV_AUTH_BYPASS__: JSON.stringify(command === "serve"),
  },
  plugins: [
    react(),
    tailwindcss(),
    cloudflare(),
    VitePWA({
      registerType: "autoUpdate",
      includeAssets: ["icon.svg"],
      workbox: {
        importScripts: ["push-sw.js"],
        globPatterns: ["**/*.{js,css,html,svg,woff2}"],
        // The HEIC conversion libraries are large and only loaded on demand,
        // so keep them out of the precache manifest (served from network).
        globIgnores: ["**/heic-to-*.js", "**/heic2any-*.js"],
        maximumFileSizeToCacheInBytes: 3 * 1024 * 1024,
        navigateFallback: "/index.html",
        // Agent docs (llms.txt, /llms/*.md) are plain files, not app routes.
        navigateFallbackDenylist: [/^\/api\//, /^\/llms/],
      },
      manifest: {
        name: "What I Eat",
        short_name: "What I Eat",
        description: "Track your meals, hydration, and body composition.",
        theme_color: "#2d6a4f",
        background_color: "#ffffff",
        display: "standalone",
        start_url: "/meals",
        scope: "/",
        icons: [
          {
            src: "/icon.svg",
            sizes: "any",
            type: "image/svg+xml",
            purpose: "any",
          },
          {
            src: "/icon.svg",
            sizes: "any",
            type: "image/svg+xml",
            purpose: "maskable",
          },
        ],
      },
    }),
  ],
  resolve: {
    alias: {
      "@": path.resolve(__dirname, "./src"),
    },
  },
}));
