import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';
import { resolve } from 'path';
import svgr from '@svgr/rollup';

// Deployment GitHub Pages: https://monitor-prov.github.io/monitor-provisioning/
export default defineConfig({
  base: '/monitor-provisioning/',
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
  plugins: [svgr(), react()],
});
