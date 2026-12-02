import { defineConfig } from 'vite'
import react from '@vitejs/plugin-react'
import { VitePWA } from 'vite-plugin-pwa'

export default defineConfig({
  base: process.env.PAGES_BASE || '/',
  plugins: [
    react(),
    VitePWA({
      registerType: 'prompt',
      includeAssets: ['icon-180.png'],
      manifest: {
        id: './', name: 'GeoColeta', short_name: 'GeoColeta',
        description: 'Coleta de dados espaciais em campo',
        lang: 'pt-BR', start_url: './', scope: './', display: 'standalone',
        theme_color: '#111e2e', background_color: '#111e2e',
        icons: [
          { src: 'icon-192.png', sizes: '192x192', type: 'image/png', purpose: 'any' },
          { src: 'icon-512.png', sizes: '512x512', type: 'image/png', purpose: 'any' },
          { src: 'icon-maskable.png', sizes: '512x512', type: 'image/png', purpose: 'maskable' },
        ],
      },
      workbox: {
        globPatterns: ['**/*.{js,css,html,ico,png,woff2,webmanifest}'],
        navigateFallbackDenylist: [/\/[^/?]+\.[^/]+$/],
        clientsClaim: true,
        cleanupOutdatedCaches: true,
      },
    }),
  ],
})