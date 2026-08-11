import type { SiteAdapter } from '../types.js';
import { rimiAdapter } from './rimi.js';
import { umamiAdapter } from './umami.js';

/** Uue saidi lisamiseks: implementeeri SiteAdapter ja registreeri siin. */
export const adapters: Record<string, SiteAdapter> = {
  rimi: rimiAdapter,
  umami: umamiAdapter,
};

export function getAdapter(name: string): SiteAdapter {
  const adapter = adapters[name];
  if (!adapter) {
    throw new Error(`Tundmatu sait "${name}". Valikud: ${Object.keys(adapters).join(', ')}`);
  }
  return adapter;
}

export { rimiAdapter, umamiAdapter };
