import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';

// The frontend only ever talks to the API gateway, never to services directly.
export default defineConfig({
  plugins: [react()],
  server: {
    host: true, // reachable from phone on same Wi-Fi via laptop IP
    port: 5173,
    proxy: {
      '/api': {
        target: process.env.VITE_GATEWAY_URL ?? 'http://localhost:8080',
        changeOrigin: true,
      },
      '/actuator': {
        target: process.env.VITE_GATEWAY_URL ?? 'http://localhost:8080',
        changeOrigin: true,
      },
    },
  },
});
