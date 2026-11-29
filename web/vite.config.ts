import { writeFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { defineConfig, type Plugin } from 'vite'
import react from '@vitejs/plugin-react'
import tailwindcss from '@tailwindcss/vite'
import { tanstackRouter } from '@tanstack/router-plugin/vite'
import { VitePWA } from 'vite-plugin-pwa'

// dist/.gitkeep is tracked so `go:embed all:dist` works on a clean checkout;
// Vite empties dist on build, so recreate the marker afterwards.
const keepDist = (): Plugin => ({
  name: 'keep-dist',
  closeBundle: () => writeFileSync('dist/.gitkeep', ''),
})

export default defineConfig({
  plugins: [
    tanstackRouter({ target: 'react', autoCodeSplitting: true }),
    react(),
    tailwindcss(),
    VitePWA({
      registerType: 'prompt',
      injectRegister: null, // src/pwa.ts registers and owns the update prompt
      includeAssets: ['favicon.svg', 'icons/*.png'],
      manifest: {
        name: 'Kellerkind',
        short_name: 'Kellerkind',
        lang: 'de',
        start_url: '/scan',
        scope: '/',
        display: 'standalone',
        background_color: '#0B0C0E',
        theme_color: '#0B0C0E',
        icons: [
          { src: '/icons/icon-192.png', sizes: '192x192', type: 'image/png' },
          { src: '/icons/icon-512.png', sizes: '512x512', type: 'image/png' },
          { src: '/icons/icon-maskable-192.png', sizes: '192x192', type: 'image/png', purpose: 'maskable' },
          { src: '/icons/icon-maskable-512.png', sizes: '512x512', type: 'image/png', purpose: 'maskable' },
        ],
      },
      workbox: {
        clientsClaim: true,
        // skipWaiting stays false: registerType 'prompt' waits for the user.
        navigateFallback: '/index.html',
        navigateFallbackDenylist: [/^\/api\//],
        globPatterns: ['**/*.{js,css,html,svg,webmanifest,woff2,woff,png,ico,wasm}'],
      },
    }),
    keepDist(),
  ],
  resolve: {
    alias: { '@': fileURLToPath(new URL('./src', import.meta.url)) },
  },
  // No inlined data: assets: the CSP allows fonts and images from 'self' only.
  build: { outDir: 'dist', assetsInlineLimit: 0 },
  server: { proxy: { '/api': 'http://localhost:8080' } },
})
