import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';
import tailwindcss from '@tailwindcss/vite';
import { VitePWA } from 'vite-plugin-pwa';

const REPO_BASE = '/grit-workout/';

export default defineConfig(({ command }) => {
  const isCapacitor = process.env.CAPACITOR_BUILD === 'true';
  const base = isCapacitor ? './' : command === 'build' ? REPO_BASE : '/';

  return {
    base,
    server: {
      watch: {
        usePolling: true,
        interval: 300
      }
    },
    plugins: [
      react(),
      tailwindcss(),
      VitePWA({
        disable: isCapacitor,
        registerType: 'autoUpdate',
        includeAssets: ['icon.svg', 'icon-192.png', 'icon-512.png'],
        manifest: {
          name: 'GRIT · 极简训练日志',
          short_name: 'GRIT',
          description: '徒手神技与力量训练极简离线记录器',
          theme_color: '#09090B',
          background_color: '#09090B',
          display: 'standalone',
          orientation: 'portrait',
          start_url: base,
          scope: base,
          icons: [
            {
              src: 'icon-192.png',
              sizes: '192x192',
              type: 'image/png',
              purpose: 'any'
            },
            {
              src: 'icon-512.png',
              sizes: '512x512',
              type: 'image/png',
              purpose: 'any'
            }
          ]
        },
        workbox: {
          globPatterns: ['**/*.{js,css,html,ico,png,svg}']
        }
      })
    ]
  };
});
