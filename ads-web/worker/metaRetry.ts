/**
 * Meta's "(#613) … 1 calls per 30 seconds" (subcode 4841018) hit a launch half-way on 30 Nov (4 times): the app is on
 * development access and a launch makes several writes in a row. Each Meta call that fails that way waits 31 s and
 * is tried once more.
 */
export function retryMetaLimit<T extends object>(meta: T, wait = (ms: number) => new Promise((r) => setTimeout(r, ms))): T {
  return new Proxy(meta, {
    get(target, prop, receiver) {
      const v = Reflect.get(target, prop, receiver);
      if (typeof v !== 'function') return v;
      return async (...args: unknown[]) => {
        try { return await v.apply(target, args); } catch (err: any) {
          if (!/#613|4841018|1 calls per 30 seconds/.test(String(err?.message ?? err))) throw err;
          await wait(31_000);
          return v.apply(target, args);
        }
      };
    },
  });
}

