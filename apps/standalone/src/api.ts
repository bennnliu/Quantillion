/** The whole server, in the page: createApp() over a MemoryStore that is kept in localStorage when allowed. */
import { createApp, DEFAULT_RUN_CONFIG, randomId } from '@quantillion/api';
import { MemoryStore } from '@quantillion/api/store/memory';
import { createContentRepo } from '@quantillion/content';
import bundle from 'virtual:content-bundle';

// Raise the number when the shape or the unit of a saved run changes (3: profit in dollars, the original tier ids).
// A new content version starts a new save too: old runs may name prompts that no longer exist.
const SAVE_KEY = `quantillion:standalone:3:${bundle.version}`;
const KEEP_RUNS = 12;

/** null when storage is blocked (sandboxed frame, privacy settings): the game then lives in memory. */
function openStorage(): Storage | null {
  try {
    const storage = window.localStorage;
    storage.getItem(SAVE_KEY);
    return storage;
  } catch {
    return null;
  }
}

export function createLocalFetch(): (url: string, init: RequestInit) => Promise<Response> {
  const storage = openStorage();
  const store = new MemoryStore();
  let saved: string | null = null;

  /** Picks up what was saved by an earlier visit, or by another tab since our last write. */
  function load(): void {
    try {
      const text = storage?.getItem(SAVE_KEY) ?? null;
      if (text === null || text === saved) return;
      saved = text;
      store.importSnapshot(JSON.parse(text));
    } catch {
      // A damaged save is ignored and overwritten.
    }
  }

  function save(): void {
    if (!storage) return;
    try {
      const snapshot = store.exportSnapshot();
      snapshot.runs = snapshot.runs.slice(-KEEP_RUNS);
      const text = JSON.stringify(snapshot);
      if (text === saved) return;
      storage.setItem(SAVE_KEY, text);
      saved = text;
    } catch {
      // Full or blocked: keep playing from memory.
    }
  }

  // A round must not end because the device's time was changed: between visits to the landing page or a new sheet,
  // time is measured on the page's steady clock.
  let anchor = Date.now() - performance.now();

  const app = createApp({
    store,
    content: createContentRepo(bundle),
    now: () => anchor + performance.now(),
    random: Math.random,
    newId: randomId,
    config: {
      ...DEFAULT_RUN_CONFIG,
      cookieSecret: '',
      originVerify: null,
      secureCookie: false,
      standalone: true,
      version: 'standalone',
    },
    log: (event) => {
      if (event.evt === 'error') console.error(event);
    },
  });

  return async (url, init) => {
    if (/\/(session|runs)$/.test(url)) anchor = Date.now() - performance.now();
    load();
    const response = await app.request(url, init);
    save();
    return response;
  };
}
