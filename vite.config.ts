import { defineConfig, type Plugin } from 'vite';
import react from '@vitejs/plugin-react';
import { resolve } from 'path';
import svgr from '@svgr/rollup';

const BUILD_VERSION = `v${Date.now()}`;

function kawalVersionManifestPlugin(version: string): Plugin {
  return {
    name: 'kawal-version-manifest',
    generateBundle() {
      this.emitFile({
        type: 'asset',
        fileName: 'version.json',
        source: JSON.stringify(
          {
            version,
            builtAt: new Date().toISOString(),
          },
          null,
          2,
        ),
      });
    },
  };
}

// Deployment GitHub Pages: https://monitor-prov.github.io/monitor-provisioning/
export default defineConfig({
  base: '/monitor-provisioning/',
  define: {
    __APP_VERSION__: JSON.stringify(BUILD_VERSION),
  },
  resolve: {
    alias: {
      src: resolve(__dirname, 'src'),
    },
    dedupe: ['react', 'react-dom', 'react-router'],
  },
  optimizeDeps: {
    include: [
      'react',
      'react-dom',
      'react-dom/client',
      'react-router',
      'apexcharts',
      'react-apexcharts',
      'cmdk',
      'lucide-react',
      '@iconify/react',
      '@supabase/supabase-js',
      'sonner',
      'simplebar-react',
      'xlsx',
    ],
  },
  build: {
    outDir: 'dist',
  },
  plugins: [svgr(), react(), kawalVersionManifestPlugin(BUILD_VERSION)],
});
