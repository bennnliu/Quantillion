/** Must be imported first: zod reads this when it loads. Otherwise it probes `new Function`, which our CSP reports. */
(globalThis as { __zod_globalConfig?: { jitless?: boolean } }).__zod_globalConfig = { jitless: true };
