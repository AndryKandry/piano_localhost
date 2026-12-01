import { defineConfig } from "vite";

// base — из окружения: GitHub Pages для репозитория живёт в подкаталоге
// /piano_localhost/ — локальный dev и preview остаются в корне.
export default defineConfig({
  base: process.env.BASE_PATH ?? "/",
  server: { port: 5173 },
  build: { target: "es2022" },
});
