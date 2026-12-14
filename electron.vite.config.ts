import { resolve } from 'path'
import { defineConfig } from 'electron-vite'
import react from '@vitejs/plugin-react'

export default defineConfig({
  main: {
    build: {
      // Packages stay outside the bundle and are loaded as code, which a font can't be: the
      // visuals' fonts are copied into it instead (src/main/visuals/kit-fonts.ts).
      externalizeDeps: {
        exclude: [
          '@fontsource/ibm-plex-sans',
          '@fontsource/ibm-plex-mono',
          '@fontsource-variable/golos-text',
          '@fontsource-variable/literata'
        ]
      }
    }
  },
  preload: {},
  renderer: {
    resolve: {
      alias: {
        '@renderer': resolve('src/renderer/src')
      }
    },
    plugins: [react()]
  }
})
