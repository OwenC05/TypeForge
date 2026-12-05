import assert from 'node:assert/strict';
import { existsSync } from 'node:fs';
import path from 'node:path';
import { pathToFileURL } from 'node:url';

// Install before navigation in a fresh context. Only the app's expected database is accessible.
export function installSyntheticDatabase(name) {
  const native = globalThis.indexedDB;
  const opened = [];
  const proxy = new Proxy(native, { get(target, property) {
    if (property === 'open') return (requested, version) => {
      if (requested !== 'typeforge') throw new Error(`synthetic fixture refused database ${requested}`);
      opened.push(name);
      return version === undefined ? target.open(name) : target.open(name, version);
    };
    if (property === 'deleteDatabase') return () => { throw new Error('synthetic fixture refuses deleteDatabase'); };
    const value = Reflect.get(target, property, target);
    return typeof value === 'function' ? value.bind(target) : value;
  } });
  Object.defineProperty(globalThis, 'indexedDB', { configurable: true, value: proxy });
  Object.defineProperty(globalThis, '__synthetic', { value: { name, opened } });
}

export async function launchBrowser() {
  const engine = process.env.BROWSER_ENGINE ?? 'chromium';
  assert.ok(['chromium', 'firefox', 'webkit'].includes(engine), 'BROWSER_ENGINE must be chromium, firefox or webkit');
  assert.ok(process.env.PLAYWRIGHT_MODULE, 'Set PLAYWRIGHT_MODULE to playwright-core/index.mjs');
  const playwright = await import(pathToFileURL(path.resolve(process.env.PLAYWRIGHT_MODULE)).href);
  const type = playwright[engine];
  const chrome = 'C:/Program Files/Google/Chrome/Application/chrome.exe';
  const executablePath = engine === 'chromium' && existsSync(chrome) ? chrome : undefined;
  const browser = await type.launch({ executablePath, headless: true });
  // Playwright can select its separate headless shell for bundled Chromium.
  const executable = engine === 'chromium' ? executablePath : type.executablePath();
  return { browser, engine, executable };
}
