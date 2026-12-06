import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';
import tailwindcss from '@tailwindcss/vite';
import { VitePWA } from 'vite-plugin-pwa';

// Las pruebas corren con la zona horaria de producción (los cálculos de fecha dependen de ella)
if (process.env.VITEST) process.env.TZ = 'America/Argentina/Buenos_Aires';

export default defineConfig({
  plugins: [
    react(),
    tailwindcss(),
    VitePWA({
      registerType: 'autoUpdate',
      includeAssets: ['icon.svg'],
      manifest: {
        name: 'Break Scheduler',
        short_name: 'Breaks',
        description: 'Asignación de breaks y control de cumplimiento por intervalo',
        lang: 'es-AR',
        theme_color: '#2D2D2D',
        background_color: '#F7F7F7',
        display: 'standalone',
        start_url: '/',
        icons: [
          { src: 'pwa-192.png', sizes: '192x192', type: 'image/png' },
          { src: 'pwa-512.png', sizes: '512x512', type: 'image/png' },
          { src: 'pwa-maskable-512.png', sizes: '512x512', type: 'image/png', purpose: 'maskable' },
        ],
      },
      workbox: {
        // Solo se cachea la "cáscara" de la app; la API y los websockets siempre van a la red
        navigateFallbackDenylist: [/^\/api\//, /^\/socket\.io\//, /^\/health/],
        globPatterns: ['**/*.{js,css,html,svg,png,jpg}'],
        maximumFileSizeToCacheInBytes: 3 * 1024 * 1024,
      },
    }),
  ],
  server: { port: 5173 },
  build: { chunkSizeWarningLimit: 1200 },
  // Pruebas (npm test): componentes en un DOM simulado, con la API simulada en cada prueba
  test: {
    environment: 'jsdom',
    setupFiles: ['./src/test/setup.js'],
    include: ['src/**/*.test.{js,jsx}'],
    restoreMocks: true,
  },
});
