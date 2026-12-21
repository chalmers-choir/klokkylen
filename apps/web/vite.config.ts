import { readFileSync, readdirSync } from "node:fs";
import { fileURLToPath } from "node:url";
import tailwindcss from "@tailwindcss/vite";
import { tanstackRouter } from "@tanstack/router-plugin/vite";
import react from "@vitejs/plugin-react";
import { defineConfig } from "vite";
import { routerConfig } from "./router.config";
import { releaseHistory } from "./src/changelog/releases";

const version = readFileSync(new URL("../../VERSION", import.meta.url), "utf8").trim();
const directory = new URL("../../releases/", import.meta.url);
const files = readdirSync(directory)
  .filter((name) => name.endsWith(".json"))
  .map((name) => JSON.parse(readFileSync(new URL(name, directory), "utf8")));

export default defineConfig({
  define: {
    KLOKKYLEN_RELEASES: JSON.stringify(releaseHistory(version, files)),
    KLOKKYLEN_VERSION: JSON.stringify(version),
  },
  plugins: [tanstackRouter(routerConfig), react(), tailwindcss()],
  resolve: {
    alias: { "~": fileURLToPath(new URL("./src", import.meta.url)) },
  },
  server: {
    host: "127.0.0.1",
    strictPort: true,
    proxy: {
      "/api/": process.env.VITE_API_PROXY_TARGET ?? "http://127.0.0.1:3000",
    },
  },
});
