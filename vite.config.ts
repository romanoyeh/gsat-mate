import tailwindcss from '@tailwindcss/vite'
import react from '@vitejs/plugin-react'
import { defineConfig } from 'vite'
import { VitePWA } from 'vite-plugin-pwa'

export default defineConfig(({ command, isPreview }) => {
  const base =
    process.env.VITE_BASE_PATH ?? (command === 'serve' && !isPreview ? '/' : '/gsat-mate/')

  return {
    base,
    plugins: [
      react(),
      tailwindcss(),
      VitePWA({
        registerType: 'autoUpdate',
        manifest: {
          name: 'GSAT Mate — 學測模考數位答案卡',
          short_name: 'GSAT Mate',
          description: '台灣學測紙本模考專用數位答案卡、快速輸入標準答案、自動批改與錯題整理（支援完全離線使用）。',
          theme_color: '#000000',
          background_color: '#000000',
          display: 'standalone',
          orientation: 'portrait',
          lang: 'zh-Hant-TW',
          scope: base,
          start_url: base,
          id: base,
          icons: [
            {
              src: 'icons/icon-v2-192.png',
              sizes: '192x192',
              type: 'image/png',
              purpose: 'any',
            },
            {
              src: 'icons/icon-v2-512.png',
              sizes: '512x512',
              type: 'image/png',
              purpose: 'any',
            },
            {
              src: 'icons/icon-v2-512-maskable.png',
              sizes: '512x512',
              type: 'image/png',
              purpose: 'maskable',
            },
          ],
        },
        workbox: {
          globPatterns: ['**/*.{js,css,html,ico,png,svg,woff2}'],
          navigateFallback: 'index.html',
          cleanupOutdatedCaches: true,
          clientsClaim: true,
          skipWaiting: true,
        },
        devOptions: {
          enabled: false,
        },
      }),
    ],
    build: {
      sourcemap: false,
      rollupOptions: {
        output: {
          manualChunks(id) {
            if (id.includes('node_modules/firebase') || id.includes('node_modules/@firebase')) {
              return 'firebase'
            }
            if (id.includes('node_modules/recharts') || id.includes('node_modules/d3-')) {
              return 'recharts'
            }
            if (id.includes('node_modules/dexie')) {
              return 'dexie'
            }
          },
        },
      },
    },
  }
})
