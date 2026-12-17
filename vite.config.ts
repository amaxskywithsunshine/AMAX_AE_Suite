import { defineConfig, type Plugin, type UserConfig } from 'vite';
import type { InlineConfig } from 'vitest/node';
import react from '@vitejs/plugin-react';

function cepClassicHtml(): Plugin {
  return {
    name: 'cep-classic-html',
    enforce: 'post',
    transformIndexHtml(html) {
      return html
        .replace(/<script\s+type="module"\s+crossorigin\s+src="([^"]+)"><\/script>/g, '<script defer src="$1"></script>')
        .replace(/<script\s+type="module"\s+src="([^"]+)"><\/script>/g, '<script defer src="$1"></script>')
        .replace(/(<link\s+[^>]*?)crossorigin\s+/g, '$1');
    }
  };
}

const config: UserConfig & { test: InlineConfig } = {
  plugins: [react(), cepClassicHtml()],
  base: './',
  build: {
    outDir: 'dist/cep',
    emptyOutDir: true,
    rollupOptions: {
      output: {
        format: 'iife',
        inlineDynamicImports: true,
        entryFileNames: 'assets/main.js',
        chunkFileNames: 'assets/[name].js',
        assetFileNames: 'assets/[name][extname]'
      }
    }
  },
  test: {
    environment: 'node',
    environmentMatchGlobs: [
      ['tests/**/*.test.tsx', 'jsdom'],
      ['tests/cepBridge.test.ts', 'jsdom']
    ]
  }
};

export default defineConfig(config);
