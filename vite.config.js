// @ts-check
import { cpSync } from 'node:fs';
import { defineConfig } from 'vite';

// base relativo: el sitio se sirve en https://zebraclubvcp.github.io/puerta-test/
// (GitHub Pages de proyecto, no de usuario), así que los assets no pueden
// asumir que viven en la raíz del dominio.
export default defineConfig({
  base: './',
  // dni/ (Zebra DNI) no se compila: se publica tal cual, igual que la sirve Pages desde main.
  plugins: [{ name: 'copiar-dni', apply: 'build', closeBundle: () => cpSync('dni', 'dist/dni', { recursive: true }) }],
  build: {
    outDir: 'dist'
  },
  test: {
    environment: 'node'
  }
});
