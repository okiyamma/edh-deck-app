import react from '@vitejs/plugin-react'
import { defineConfig } from 'vite'

// base を相対パスにして、GitHub Pages などどのURLの下でも動くようにする
export default defineConfig({
  base: './',
  plugins: [react()],
})
