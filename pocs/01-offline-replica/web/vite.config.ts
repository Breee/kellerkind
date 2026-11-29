import { defineConfig } from 'vite'
import react from '@vitejs/plugin-react'
import { VitePWA } from 'vite-plugin-pwa'

export default defineConfig({
  plugins: [
    react(),
    VitePWA({
      // generateSW (default): Workbox builds sw.js from the dist output.
      // injectManifest would be needed only for a hand-written fetch handler.
      registerType: 'prompt', // onNeedRefresh -> user clicks Update -> skipWaiting
      injectRegister: null, // main.tsx registers via virtual:pwa-register
      manifest: {
        name: 'Kellerkind PoC 01',
        short_name: 'KK PoC',
        start_url: '/',
        display: 'standalone',
        background_color: '#0B0C0E',
        theme_color: '#0B0C0E',
      },
      workbox: {
        clientsClaim: true, // control the page on first install
        // skipWaiting stays false: registerType 'prompt' waits for the user.
        navigateFallback: '/index.html',
        navigateFallbackDenylist: [/^\/api\//], // never answer /api with the shell
        globPatterns: ['**/*.{js,css,html,svg,webmanifest}'],
      },
    }),
  ],
})
