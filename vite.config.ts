import { defineConfig } from 'vite'
import react from '@vitejs/plugin-react'

// https://vite.dev/config/
export default defineConfig({
  plugins: [react()],
  base: './',
  server: {
    watch: {
      // src-tauri/target contém DLLs sendo escritas pelo cargo build — o
      // watcher do Vite trava (EBUSY) tentando observá-las no Windows.
      ignored: ['**/src-tauri/**'],
    },
  },
})
