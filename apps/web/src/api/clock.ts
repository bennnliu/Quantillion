interface Sample {
  rtt: number;
  offset: number;
}

const KEEP = 5;
/** Above this, the two device clocks did not merely drift: the time was changed or the device slept. */
const JUMP_MS = 500;

const epochStart = Date.now() - performance.now();
/** Milliseconds that only ever run forward, whatever happens to the device's date and time. */
const steadyNow = (): number => epochStart + performance.now();

/**
 * Estimates the server clock from response timestamps. The sample with the smallest round trip wins.
 *
 * Time between samples is measured on the page's steady clock, never on Date, so changing the device time changes
 * nothing. That steady clock may stand still while the device sleeps, though. Date does not, so a gap between the
 * two marks the estimate as stale, and the game then asks the server for the time again.
 */
export class ServerClock {
  private samples: Sample[] = [];
  private staleSince: number | null = null;
  private gap: number;
  private readonly steady: () => number;
  private readonly wall: () => number;

  /** `now` replaces both device clocks (tests, lab). */
  constructor(now?: () => number) {
    this.steady = now ?? steadyNow;
    this.wall = now ?? Date.now;
    this.gap = this.wall() - this.steady();
  }

  /** Device time for the stamps given to add(). */
  local(): number {
    this.check();
    return this.steady();
  }

  /** Looks for a jump since the last look. Returns true while the estimate cannot be trusted. */
  check(): boolean {
    const gap = this.wall() - this.steady();
    if (Math.abs(gap - this.gap) > JUMP_MS) this.staleSince = this.steady();
    this.gap = gap;
    return this.staleSince !== null;
  }

  add(sentAt: number, receivedAt: number, serverNow: number): void {
    if (!Number.isFinite(serverNow) || receivedAt < sentAt) return;
    if (this.staleSince !== null) {
      // The jump happened while this request was out: its round trip is not known.
      if (sentAt < this.staleSince) return;
      this.staleSince = null;
      this.samples = [];
    }
    const sample = { rtt: receivedAt - sentAt, offset: serverNow - (sentAt + receivedAt) / 2 };
    // Two honest samples of one clock differ by half of both round trips at most. More means that the server's time
    // was set, or that an earlier reply was wrong: a quick wrong reply must not outlive the ones after it.
    this.samples = this.samples.filter((s) => Math.abs(s.offset - sample.offset) <= (s.rtt + sample.rtt) / 2 + JUMP_MS);
    this.samples.push(sample);
    if (this.samples.length > KEEP) this.samples.shift();
  }

  /** The server has contradicted the estimate: only its latest word counts. */
  trustLatest(): void {
    this.samples = this.samples.slice(-1);
  }

  get offset(): number {
    let best: Sample | undefined;
    for (const s of this.samples) if (!best || s.rtt <= best.rtt) best = s;
    return best?.offset ?? 0;
  }

  /** How far the estimate may be off: half a round trip, if one of its two ways took all the time. */
  get error(): number {
    return this.samples.length ? Math.min(...this.samples.map((s) => s.rtt)) / 2 : 0;
  }

  now(): number {
    return this.steady() + this.offset;
  }
}
