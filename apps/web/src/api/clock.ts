interface Sample {
  rtt: number;
  offset: number;
}

const KEEP = 5;

/** Estimates the server clock from response timestamps. The sample with the smallest round trip wins. */
export class ServerClock {
  private samples: Sample[] = [];

  constructor(private readonly localNow: () => number = Date.now) {}

  local(): number {
    return this.localNow();
  }

  add(sentAt: number, receivedAt: number, serverNow: number): void {
    // A negative round trip means the device clock was changed while the request was in flight.
    if (!Number.isFinite(serverNow) || receivedAt < sentAt) return;
    this.samples.push({ rtt: receivedAt - sentAt, offset: serverNow - (sentAt + receivedAt) / 2 });
    if (this.samples.length > KEEP) this.samples.shift();
  }

  get offset(): number {
    let best: Sample | undefined;
    for (const s of this.samples) if (!best || s.rtt <= best.rtt) best = s;
    return best?.offset ?? 0;
  }

  now(): number {
    return this.localNow() + this.offset;
  }
}
