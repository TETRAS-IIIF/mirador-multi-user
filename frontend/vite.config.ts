import { defineConfig } from 'vitest/config';
import { loadEnv, transformWithEsbuild } from 'vite';
import react from '@vitejs/plugin-react';
import tsconfigPaths from 'vite-tsconfig-paths';
import { fileURLToPath } from 'node:url';
import { cspHeaders } from './csp.mjs';

// Same Content Security Policy as production (see csp.mjs), built from the
// process environment (Docker) and Vite's env files.
const cspEnv = {
  ...loadEnv(process.env.NODE_ENV ?? 'development', process.cwd(), ''),
  ...process.env,
};

export default defineConfig({
  define: { global: 'window' },
  plugins: [
    {
      name: 'treat-js-files-as-jsx',
      async transform(code, id) {
      if (!/\/src\/.*\.js$/.test(id)) return null;
        return transformWithEsbuild(code, id, {
          loader: 'jsx',
          jsx: 'automatic',
        });
      },
    },
    tsconfigPaths(),
    react(),
  ],
  resolve: {
    alias: {
      'mirador': fileURLToPath(new URL('./node_modules/mirador/src/index.js', import.meta.url)),
      'mirador-mltools-plugin-mmu': fileURLToPath(
        new URL(
          './node_modules/mirador-mltools-plugin-mmu/dist/mirador-mltools-plugin.es.js',
          import.meta.url,
        ),
      ),
      'mirador-annotation-editor': fileURLToPath(
        new URL(
          './node_modules/mirador-annotation-editor/dist/mirador-annotation-editor.es.js',
          import.meta.url,
        ),
      ),
      'prop-types': 'prop-types/index.js',
    },
    dedupe: [
      'react',
      'react-dom',
      '@mui/material',
      '@emotion/react',
      '@emotion/styled',
    ],
    mainFields: ['module', 'jsnext:main', 'browser', 'main'],
  },
  optimizeDeps: {
    // react-redux: mirador-annotation-editor (excluded below) imports it
    // since MAEV 1.6.0; pre-bundle it so MAEV and Mirador share one copy.
    include: [
      'react-is',
      'hoist-non-react-statics',
      'scheduler',
      'prop-types',
      'react-redux',
    ],
    esbuildOptions: {},
    exclude: ['mirador-annotation-editor'],
  },
  build: {
    commonjsOptions: {
      include: [/node_modules/],
      transformMixedEsModules: true,
    },
  },
  server: {
    host: true,
    port: 4000,
    headers: cspHeaders(cspEnv, { dev: true }),
    watch: {
      usePolling: true,
    },
  },
  preview: {
    headers: cspHeaders(cspEnv),
  },
  test: {
    environment: 'jsdom',
    globals: true,
    setupFiles: './src/test/setupTests.ts',
    alias: {
      mirador: fileURLToPath(new URL('./src/test/mocks/mirador.ts', import.meta.url)),
      'mirador-mltools-plugin-mmu': fileURLToPath(
        new URL('./src/test/mocks/miradorPlugin.ts', import.meta.url),
      ),
      'mirador-annotation-editor': fileURLToPath(
        new URL('./src/test/mocks/miradorPlugin.ts', import.meta.url),
      ),
    },
    css: true,
    // Rendering whole pages with coverage on (npm run test:ci) can take
    // more than the default 5 s per test.
    testTimeout: 20_000,
    coverage: {
      provider: 'v8',
      reportsDirectory: './coverage',
      reporter: ['text', 'lcov'],
    },
  },
});
