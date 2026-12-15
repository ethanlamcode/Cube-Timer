import { defineConfig } from 'vite';

export default defineConfig(({ mode }) => ({
  // GitHub project sites live under the repository name. Local development
  // keeps its existing root URL.
  base: mode === 'github-pages' ? '/Cube-Timer/' : '/',
}));
