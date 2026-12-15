import { defineConfig } from 'vite';
import { VitePWA } from 'vite-plugin-pwa';
export default defineConfig({
  base: './',
  build: { chunkSizeWarningLimit: 2500 },
  plugins: [VitePWA({
    registerType: 'autoUpdate',
    workbox: { maximumFileSizeToCacheInBytes: 6e6,
      runtimeCaching: [{ urlPattern: /tfhub|kaggle|storage\.googleapis/, handler: 'CacheFirst',
        options: { cacheName: 'ml-model', cacheableResponse: { statuses: [0, 200] } } }] },
    manifest: { name: 'كاشير', short_name: 'كاشير', lang: 'ar', dir: 'rtl', display: 'standalone',
      theme_color: '#0f766e', background_color: '#ffffff',
      icons: [{ src: 'icon.svg', sizes: 'any', type: 'image/svg+xml', purpose: 'any maskable' }] }
  })]
});
