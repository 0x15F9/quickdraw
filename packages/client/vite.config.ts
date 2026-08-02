import { defineConfig } from 'vite'
import vue from '@vitejs/plugin-vue'
import ui from '@nuxt/ui/vite'

export default defineConfig({
  plugins: [vue(), ui()],
  server: {
    port: 5173,
    proxy: {
      '/game': { target: 'ws://localhost:3000', ws: true },
      '/health': 'http://localhost:3000'
    }
  }
})
