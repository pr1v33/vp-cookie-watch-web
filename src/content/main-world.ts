/**
 * Runs in the page's own JavaScript world at document_start. It watches, never blocks:
 *  - Fingerprinting probes (canvas readback, WebGL renderer info, offline audio, font measuring),
 *    credited to the calling script's URL.
 *  - Consent the page declares itself: gtag()/dataLayer consent commands and the IAB TCF API.
 * Results go to the isolated-world bridge with window.postMessage.
 */
import { PAGE_CHANNEL } from '../background/messages';
import type { ProbeFamily } from '../core/fingerprint';

(() => {
  const post = (payload: object) => window.postMessage({ [PAGE_CHANNEL]: true, ...payload }, '*');

  // --- Fingerprinting -------------------------------------------------------------------------

  const ownScript = /^chrome-extension:/;
  function callerUrl(): string {
    const stack = new Error().stack ?? '';
    for (const m of stack.matchAll(/(https?:\/\/[^\s)]+?):\d+:\d+/g)) {
      if (!ownScript.test(m[1])) return m[1];
    }
    return '';
  }

  const probes = new Map<string, Partial<Record<ProbeFamily, number>>>();
  const fontsSeen = new Map<string, Set<string>>();
  let flushTimer: number | undefined;

  function record(family: ProbeFamily, font?: string) {
    const url = callerUrl();
    const calls = probes.get(url) ?? {};
    if (family === 'fonts' && font) {
      const set = fontsSeen.get(url) ?? new Set<string>();
      set.add(font);
      fontsSeen.set(url, set);
      calls.fonts = set.size;
    } else {
      calls[family] = (calls[family] ?? 0) + 1;
    }
    probes.set(url, calls);
    flushTimer ??= window.setTimeout(flushProbes, 1500);
  }

  function flushProbes() {
    flushTimer = undefined;
    for (const [scriptUrl, calls] of probes) post({ type: 'probe', probe: { scriptUrl, calls } });
    probes.clear();
  }

  function wrap<T extends object>(target: T, method: keyof T & string, onCall: (args: unknown[]) => void) {
    const original = target[method];
    if (typeof original !== 'function') return;
    target[method] = new Proxy(original, {
      apply(fn, thisArg, args) {
        try {
          onCall(args);
        } catch {
          /* never break the page */
        }
        return Reflect.apply(fn, thisArg, args);
      },
    }) as T[keyof T & string];
  }

  wrap(HTMLCanvasElement.prototype, 'toDataURL', () => record('canvas'));
  wrap(HTMLCanvasElement.prototype, 'toBlob', () => record('canvas'));
  wrap(CanvasRenderingContext2D.prototype, 'getImageData', () => record('canvas'));
  // measureText: count distinct fonts, read from the context the call is made on.
  {
    const proto = CanvasRenderingContext2D.prototype;
    const original = proto.measureText;
    proto.measureText = new Proxy(original, {
      apply(fn, ctx: CanvasRenderingContext2D, args) {
        try {
          record('fonts', ctx.font);
        } catch {
          /* ignore */
        }
        return Reflect.apply(fn, ctx, args);
      },
    });
  }
  const UNMASKED_VENDOR = 0x9245;
  const UNMASKED_RENDERER = 0x9246;
  for (const proto of [WebGLRenderingContext.prototype, WebGL2RenderingContext.prototype]) {
    wrap(proto, 'getParameter', ([p]) => {
      if (p === UNMASKED_VENDOR || p === UNMASKED_RENDERER) record('webgl');
    });
  }
  if (typeof OfflineAudioContext === 'function') {
    window.OfflineAudioContext = new Proxy(OfflineAudioContext, {
      construct(target, args, newTarget) {
        try {
          record('audio');
        } catch {
          /* ignore */
        }
        return Reflect.construct(target, args, newTarget);
      },
    });
  }

  // --- Consent the page declares (top frame only) ---------------------------------------------

  if (window !== window.top) return;

  function sendDataLayer() {
    const dl = (window as unknown as { dataLayer?: unknown[] }).dataLayer;
    if (!Array.isArray(dl)) return;
    const entries = dl
      .map((e) => (e && typeof e === 'object' && 'length' in e ? Array.from(e as ArrayLike<unknown>) : null))
      .filter((a): a is unknown[] => !!a && a[0] === 'consent')
      .map((a) => JSON.parse(JSON.stringify(a)) as unknown[]);
    if (entries.length) post({ type: 'datalayer', entries });
  }

  type TcfApi = (cmd: string, version: number, cb: (data: TcData, ok: boolean) => void) => void;
  interface TcData {
    eventStatus?: string;
    gdprApplies?: boolean;
    cmpId?: number;
    purpose?: { consents?: Record<string, boolean> };
  }
  let tcfListening = false;
  function listenTcf() {
    const api = (window as unknown as { __tcfapi?: TcfApi }).__tcfapi;
    if (tcfListening || typeof api !== 'function') return;
    tcfListening = true;
    api('addEventListener', 2, (tc, ok) => {
      if (!ok || !tc || (tc.eventStatus !== 'tcloaded' && tc.eventStatus !== 'useractioncomplete')) return;
      post({
        type: 'tcf',
        tcf: { gdprApplies: tc.gdprApplies, cmpId: tc.cmpId, purposeConsents: { ...(tc.purpose?.consents ?? {}) } },
      });
    });
  }

  // Consent often changes after the user clicks the banner: check a few times, and on each click.
  const check = () => {
    sendDataLayer();
    listenTcf();
  };
  window.addEventListener('load', check);
  for (const delay of [3000, 10000, 30000]) window.setTimeout(check, delay);
  window.addEventListener('click', () => window.setTimeout(check, 1500), { capture: true, passive: true });
})();
