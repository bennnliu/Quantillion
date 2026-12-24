import type { BrowserContext } from '@playwright/test';

/** Collects what a player would never see: console errors and warnings, exceptions, failed requests. */
export class Problems {
  private readonly seen: string[] = [];
  private readonly allowed: RegExp[] = [];

  constructor(context: BrowserContext) {
    context.on('console', (m) => {
      if (m.type() === 'error' || m.type() === 'warning')
        this.seen.push(`console ${m.type()}: ${m.text()} (${m.location().url})`);
    });
    context.on('weberror', (e) => this.seen.push(`exception: ${e.error().message}`));
    context.on('requestfailed', (r) => {
      this.seen.push(`request failed: ${r.method()} ${r.url()} ${r.failure()?.errorText}`);
    });
    context.on('response', (r) => {
      if (r.status() >= 400) this.seen.push(`status ${r.status()}: ${r.request().method()} ${r.url()}`);
    });
  }

  /** For tests that break something on purpose. */
  allow(...patterns: RegExp[]): void {
    this.allowed.push(...patterns);
  }

  unexpected(): string[] {
    return this.seen.filter((line) => !this.allowed.some((pattern) => pattern.test(line)));
  }
}
