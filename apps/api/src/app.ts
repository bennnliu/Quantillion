// AppDeps is the contract; task A1 adds createApp(deps) to this file.
import type { RunConfig } from '@quantillion/shared';
import type { ContentRepo } from '@quantillion/content';
import type { Store } from './store/types';

export interface AppDeps {
  store: Store;
  content: ContentRepo;
  now: () => number;
  random: () => number;
  newId: (bytes?: number) => string;
  config: RunConfig & { cookieSecret: string; originVerify: string | null; secureCookie: boolean; standalone: boolean; version: string };
  log: (event: Record<string, unknown>) => void;
}
