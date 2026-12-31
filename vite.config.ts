import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';
import tailwindcss from '@tailwindcss/vite';

export default defineConfig({
  plugins: [
    react(),
    tailwindcss(),
    {
      name: 'offline-map-assets',
      apply: 'build',
      transformIndexHtml(_html, { bundle }) {
        // Include lazy Leaflet dependencies even when the first visit used WebGL.
        const assets = Object.keys(bundle ?? {}).filter(
          (file) => /^assets\/.*\.(js|css)$/.test(file) && !/^assets\/(MapView3D|firebase-vendor|communityService)-/.test(file),
        );
        return [{ tag: 'meta', attrs: { name: 'offline-assets', content: assets.join(',') } }];
      },
    },
  ],
  server: {
    port: 5173,
    host: true,
  },
  build: {
    outDir: 'dist',
    sourcemap: false,
    rolldownOptions: {
      output: {
        codeSplitting: {
          groups: [
            {
              name: 'react-vendor',
              test: /node_modules[\\/](react|react-dom|scheduler)[\\/]/,
            },
            {
              name: 'firebase-vendor',
              test: /node_modules[\\/](@?firebase)[\\/]/,
            },
            {
              name: 'icons-vendor',
              test: /node_modules[\\/]lucide-react[\\/]/,
            },
          ],
        },
      },
    },
  },
});
