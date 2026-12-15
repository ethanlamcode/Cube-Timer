// cubing 0.66 resolves its worker dynamically. Without an explicit worker
// import, Rollup merges that worker into the page's module graph (React/CSS).
// Let Vite build the original library entry as an isolated module worker.
export function cubingWorkerPlugin() {
  return {
    name: 'cubing-isolated-search-worker',
    enforce: 'pre',
    transform(source, id) {
      if (!id.includes('/node_modules/cubing/') || !source.includes('function searchWorkerURLImportMetaResolve()')) return null;
      const start = source.indexOf('// src/cubing/search/worker-workarounds/index.ts');
      const end = source.indexOf('// src/cubing/search/instantiator.ts');
      if (start < 0 || end <= start) throw new Error('cubing worker structure changed; update the worker integration before deploying.');
      const replacement = `import cubingWorkerURL from './search-worker-entry.js?worker&url';
function searchWorkerURLImportMetaResolve() { return cubingWorkerURL; }
function searchWorkerURLNewURLImportMetaURL() { return cubingWorkerURL; }
async function searchWorkerURLEsbuildWorkaround() { return cubingWorkerURL; }
`;
      return { code: source.slice(0, start) + replacement + source.slice(end), map: null };
    },
  };
}
