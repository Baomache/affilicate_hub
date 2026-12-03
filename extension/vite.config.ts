import { crx } from "@crxjs/vite-plugin";
import react from "@vitejs/plugin-react";
import { defineConfig, loadEnv } from "vite";
import manifest from "./manifest.json";

const resolveDir = (relativePath: string): string => {
  const pathname = decodeURIComponent(new URL(relativePath, import.meta.url).pathname);
  return /^\/[A-Za-z]:\//.test(pathname) ? pathname.slice(1) : pathname;
};

const rootDir = resolveDir(".");
const srcDir = resolveDir("./src");

export default defineConfig(({ mode }) => {
  const env = loadEnv(mode, rootDir, "");
  const rawApiUrl = (env.VITE_API_URL || "http://localhost:8000").trim();

  let apiHostPattern = "http://localhost:8000/*";
  try {
    const parsed = new URL(rawApiUrl);
    apiHostPattern = `${parsed.origin}/*`;
  } catch {
    // Keep default local pattern if VITE_API_URL is malformed
  }

  const hostPermissions = Array.from(
    new Set([...(manifest.host_permissions || []), apiHostPattern])
  );

  return {
    plugins: [
      react(),
      crx({
        manifest: {
          ...manifest,
          host_permissions: hostPermissions,
        },
        contentScripts: {
          standaloneFiles: [
            "src/content/liveInterceptor.ts",
            "src/content/shopeeLive.ts",
          ],
        },
      }),
    ],
    resolve: {
      alias: {
        "@": srcDir,
      },
    },
    server: {
      port: 5174,
      strictPort: true,
      hmr: {
        port: 5174,
      },
    },
  };
});
