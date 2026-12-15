import { openDB } from 'idb';
const dbp = openDB('cashier-v2', 1, {
  upgrade(d) {
    d.createObjectStore('products', { keyPath: 'id', autoIncrement: true });
    d.createObjectStore('sales', { keyPath: 'id', autoIncrement: true });
  }
});
export const db = {
  all: (s) => dbp.then(d => d.getAll(s)),
  put: (s, v) => dbp.then(d => d.put(s, v)),
  del: (s, k) => dbp.then(d => d.delete(s, k)),
  clear: (s) => dbp.then(d => d.clear(s)),
};
