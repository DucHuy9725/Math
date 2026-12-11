import { fileURLToPath } from 'node:url';
import { defineConfig, loadEnv } from 'vite';

const backendDirectory = fileURLToPath(new URL('../backend/', import.meta.url));

export default defineConfig(({ mode }) => {
  const { PORT = '5000' } = loadEnv(mode, backendDirectory, 'PORT');
  const proxy = {
    '/api': { target: `http://127.0.0.1:${PORT}`, changeOrigin: false },
  };

  return {
    server: { host: '127.0.0.1', port: 5173, strictPort: true, proxy },
    preview: { host: '127.0.0.1', proxy },
  };
});
