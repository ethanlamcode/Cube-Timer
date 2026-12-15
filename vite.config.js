import { defineConfig } from 'vite';
import { cubingWorkerPlugin } from './build/cubing-worker-plugin.js';

export default defineConfig(({ mode }) => ({
  // GitHub project sites live under the repository name. Local development
  // keeps its existing root URL.
  base: mode === 'github-pages' ? '/Cube-Timer/' : '/',
  plugins: [cubingWorkerPlugin()],
  // Preserve relative worker modules in development instead of flattening
  // them into node_modules/.vite/deps, where their entry paths no longer exist.
  optimizeDeps: { exclude: ['cubing'] },
  worker: { format: 'es' },
}));
