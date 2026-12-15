import { parentPort, workerData } from 'node:worker_threads';

// Exercise the browser branch without a DOM or Node-specific library fallback.
const listeners = new Map();
globalThis.self = globalThis;
globalThis.postMessage = message => parentPort.postMessage(message);
globalThis.addEventListener = (type, listener) => {
  const wrapped = data => listener({ data, origin: '' });
  listeners.set(listener, wrapped);
  parentPort.on(type, wrapped);
};
globalThis.removeEventListener = (type, listener) => parentPort.off(type, listeners.get(listener));
globalThis.process = undefined;
await import(workerData.entry);
