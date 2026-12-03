import react from "@vitejs/plugin-react";
import { defineConfig } from "vite";

const srcDir = (() => {
  const pathname = decodeURIComponent(new URL("./src", import.meta.url).pathname);
  return /^\/[A-Za-z]:\//.test(pathname) ? pathname.slice(1) : pathname;
})();

export default defineConfig({
  plugins: [react()],
  resolve: {
    alias: {
      "@": srcDir,
    },
  },
  server: {
    host: "0.0.0.0",
    port: 5173,
    watch: {
      usePolling: true,
    },
  },
});
