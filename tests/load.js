'use strict';
// Loads the classic browser scripts into an isolated context, without a browser.
process.env.TZ = 'Asia/Kolkata';

const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

function fakeStorage(initial = {}) {
  const map = new Map(Object.entries(initial));
  return {
    get length() { return map.size; },
    key: (i) => [...map.keys()][i] ?? null,
    getItem: (k) => (map.has(k) ? map.get(k) : null),
    setItem: (k, v) => { map.set(k, String(v)); },
    removeItem: (k) => { map.delete(k); },
    keys: () => [...map.keys()]
  };
}

const FILES = ['utils', 'schema', 'storage', 'actions', 'rollover', 'scheduler', 'timer'];

function load(initial, extra = {}) {
  const localStorage = fakeStorage(initial);
  const window = { localStorage, ...extra };
  const context = vm.createContext({ window, console, setInterval, clearInterval });
  for (const name of FILES) {
    const file = path.join(__dirname, '..', 'js', `${name}.js`);
    if (!fs.existsSync(file)) continue;
    vm.runInContext(fs.readFileSync(file, 'utf8'), context, { filename: file });
  }
  return { FF: window.FocusFlow, localStorage };
}

// Objects created inside the vm have other prototypes; compare plain copies.
const plain = (value) => JSON.parse(JSON.stringify(value));

module.exports = { load, plain };
