import { fileURLToPath, URL } from 'node:url';
import react from '@vitejs/plugin-react';
import tailwindcss from '@tailwindcss/vite';
import { defineConfig } from 'vite';

export default defineConfig({
  plugins: [react(), tailwindcss()],
  resolve: {
    alias: {
      '@': fileURLToPath(new URL('./src', import.meta.url)),
      // Dane reguł prawnych (ADR-029) — kod w src/ nie importuje przez „../”.
      '@reguly-dane': fileURLToPath(new URL('./reguly', import.meta.url)),
    },
  },
  build: {
    sourcemap: true,
  },
});
