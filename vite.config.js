import { defineConfig } from "vite";
import { resolve } from "node:path";

// Two HTML pages: the board (index.html) and the sign-in page (login.html).
export default defineConfig({
  build: {
    chunkSizeWarningLimit: 800, // the Firebase SDK alone is ~600 kB before gzip
    rollupOptions: {
      input: {
        main: resolve(import.meta.dirname, "index.html"),
        login: resolve(import.meta.dirname, "login.html"),
      },
    },
  },
});
