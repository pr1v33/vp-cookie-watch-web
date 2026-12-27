/**
 * End-to-end check: loads dist/ into Chromium, visits a fake shop whose tracker requests are answered
 * by a local HTTPS server (Chromium resolves every hostname to it, so nothing reaches Google or Meta),
 * then checks findings, badge, popup, dashboard and complaint kit. Needs `openssl` on the PATH.
 *   pnpm build && pnpm e2e        (CHROMIUM_PATH=... to pick a browser; SCREENSHOTS=dir to save shots)
 */
import { chromium, type BrowserContext, type Page, type Worker } from 'playwright';
import { mkdir, mkdtemp, readFile, writeFile } from 'node:fs/promises';
import { createServer } from 'node:https';
import type { IncomingMessage, ServerResponse } from 'node:http';
import { execFileSync } from 'node:child_process';
import type { AddressInfo } from 'node:net';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import assert from 'node:assert/strict';

const DIST = resolve('dist');
const SHOTS = process.env.SCREENSHOTS;

const SHOP = `<!doctype html><html><head><title>Shop</title>
<script>
  window.dataLayer = [['consent', 'default', { ad_storage: 'denied', analytics_storage: 'denied' }]];
</script>
<script src="https://connect.facebook.net/en_US/fbevents.js"></script>
<script src="https://js.stripe.com/v3/"></script>
<script src="https://fp.example.net/fp.js"></script>
<script src="https://sdk.privacy-center.org/abc/loader.js"></script>
<script src="https://securepubads.g.doubleclick.net/tag/js/gpt.js"></script>
</head><body><h1>Shop</h1>
<img src="https://www.google-analytics.com/g/collect?v=2&gcs=G100">
<img src="https://www.facebook.com/tr?id=1&ev=PageView&fbp=fb.1.1700000000000.123456789">
<iframe src="https://www.youtube.com/embed/abc"></iframe>
<button id="reject">Reject all</button>
<script>
  document.getElementById('reject').onclick = () => {
    // A site that ignores the refusal: tells Google consent was granted.
    dataLayer.push(['consent', 'update', { ad_storage: 'granted' }]);
    fetch('https://www.google-analytics.com/g/collect?v=2&gcs=G111', { mode: 'no-cors' });
  };
</script>
</body></html>`;

const FP_JS = `
  const c = document.createElement('canvas'); c.getContext('2d').fillText('hi', 1, 1); c.toDataURL();
  const gl = document.createElement('canvas').getContext('webgl'); if (gl) gl.getParameter(0x9246);
`;

const GA = 'https://www.google-analytics.com/g/collect?v=2&cid=1234567890.1234567890';

/** Small Sites for the evidence checks. */
const PAGES: Record<string, string> = {
  'quiet.example': '<p>no tracker</p>',
  'beta.example': '<p>no tracker either</p>',
  'leaving.example': `<script>addEventListener('pagehide', () => navigator.sendBeacon('${GA}'))</script>`,
  'polling.example': `<script>setInterval(() => fetch('${GA}', { mode: 'no-cors' }), 100)</script>`,
  'blocked.example': `<img src="https://bat.bing.com/action/0?ti=1&uid=1234567890abcdef">`,
  'worker.example': `<script>navigator.serviceWorker.register('/sw.js').then(() => navigator.serviceWorker.ready).then((r) => r.active.postMessage(1))</script>`,
  'ahead.example': `<script type="speculationrules">{"prerender":[{"source":"list","urls":["/next"],"eagerness":"immediate"}]}</script>`,
};

function fulfil(req: IncomingMessage, res: ServerResponse) {
  const url = new URL(req.url ?? '/', `https://${req.headers.host}`);
  const body = (type: string, text: string, headers: Record<string, string> = {}) => {
    res.writeHead(200, { 'content-type': type, ...headers });
    res.end(text);
  };
  if (url.hostname === 'shop.example') return body('text/html', SHOP);
  if (url.pathname === '/sw.js') return body('text/javascript', `self.addEventListener('install', () => skipWaiting()); self.addEventListener('message', () => fetch('${GA}', { mode: 'no-cors' }))`);
  if (url.pathname === '/next') return body('text/html', `<img src="${GA}">`);
  if (url.pathname === '/download') return body('application/octet-stream', 'x', { 'content-disposition': 'attachment; filename="x.bin"' });
  if (url.pathname === '/nothing') return void res.writeHead(204).end();
  if (PAGES[url.hostname]) {
    const page = () => body('text/html', `<!doctype html><title>x</title>${PAGES[url.hostname]}`);
    return void (url.pathname === '/slow' ? setTimeout(page, 700) : page());
  }
  if (url.hostname === 'connect.facebook.net') return body('text/javascript', 'document.cookie = "_fbp=fb.1.1700000000000.123456789; path=/";');
  if (url.hostname === 'fp.example.net') return body('text/javascript', FP_JS);
  if (url.hostname === 'www.youtube.com')
    return body('text/html', '<p>video</p>', { 'set-cookie': 'VISITOR_INFO1_LIVE=abcdefghijk; Path=/; Secure; SameSite=None' });
  if (url.hostname === 'www.google-analytics.com') return body('image/gif', '');
  return body('text/plain', '');
}

async function startServer(dir: string) {
  const key = join(dir, 'key.pem');
  const cert = join(dir, 'cert.pem');
  execFileSync('openssl', ['req', '-x509', '-newkey', 'rsa:2048', '-nodes', '-subj', '/CN=cookie-watch-e2e', '-days', '1', '-keyout', key, '-out', cert], { stdio: 'ignore' });
  const server = createServer({ key: await readFile(key), cert: await readFile(cert) }, fulfil);
  await new Promise<void>((ok) => server.listen(0, '127.0.0.1', ok));
  return server;
}

/** Stands in for an ad blocker: stops bat.bing.com, which only blocked.example uses. */
async function blocker(dir: string): Promise<string> {
  const path = join(dir, 'blocker');
  await mkdir(path);
  await writeFile(
    join(path, 'manifest.json'),
    JSON.stringify({
      manifest_version: 3,
      name: 'Blocker',
      version: '1',
      permissions: ['declarativeNetRequest'],
      declarative_net_request: { rule_resources: [{ id: 'rules', enabled: true, path: 'rules.json' }] },
    }),
  );
  await writeFile(join(path, 'rules.json'), JSON.stringify([{ id: 1, action: { type: 'block' }, condition: { urlFilter: '||bat.bing.com' } }]));
  return path;
}

/**
 * Helium has uBlock Origin built in. It reloads pages while starting and stops the fake trackers, so wait
 * for it, then trust the test Sites. This only touches the throwaway profile. Other browsers: nothing to do.
 */
async function trustTestSites(context: BrowserContext) {
  const cdp = await context.newCDPSession(context.pages()[0]);
  const { targetInfos } = await cdp.send('Target.getTargets');
  const blocker = targetInfos.find((t) => t.type === 'background_page' && t.url.endsWith('/background.html'));
  if (!blocker) return;
  // Playwright does not expose background pages: talk to this one directly.
  const { sessionId } = await cdp.send('Target.attachToTarget', { targetId: blocker.targetId, flatten: false });
  const sites = JSON.stringify(['shop.example', ...Object.keys(PAGES)].map((site) => `https://${site}/`));
  const expression = `(async () => {
    while (!µBlock.readyToFilter) await new Promise((ok) => setTimeout(ok, 100));
    for (const url of ${sites}) µBlock.toggleTrustedStatus(url, '', true);
    return ${sites}.every((url) => µBlock.isTrustedSite(url));
  })()`;
  const trusted = await new Promise<boolean>((ok, fail) => {
    const timer = setTimeout(() => fail(new Error('the built-in blocker did not get ready')), 15_000);
    cdp.on('Target.receivedMessageFromTarget', (m) => {
      clearTimeout(timer);
      ok(JSON.parse(m.message).result?.result?.value === true);
    });
    const message = JSON.stringify({ id: 1, method: 'Runtime.evaluate', params: { expression, awaitPromise: true, returnByValue: true } });
    cdp.send('Target.sendMessageToTarget', { sessionId, message }).catch(fail);
  });
  assert.ok(trusted, 'the built-in blocker trusts the test Sites');
  await sleep(500);
}

interface Browser {
  context: BrowserContext;
  sw: Worker;
  extId: string;
  close: () => Promise<void>;
}

async function launch(): Promise<Browser> {
  const userDataDir = await mkdtemp(join(tmpdir(), 'cookie-watch-e2e-'));
  const server = await startServer(userDataDir);
  const port = (server.address() as AddressInfo).port;
  // Some browsers block third-party cookies by default; the shop scenario needs them.
  await mkdir(join(userDataDir, 'Default'));
  await writeFile(join(userDataDir, 'Default', 'Preferences'), JSON.stringify({ profile: { cookie_controls_mode: 0, block_third_party_cookies: false } }));
  const extensions = `${DIST},${await blocker(userDataDir)}`;
  const context: BrowserContext = await chromium.launchPersistentContext(userDataDir, {
    executablePath: process.env.CHROMIUM_PATH,
    headless: true,
    channel: 'chromium',
    locale: process.env.UI_LANG ?? 'en-US',
    ignoreHTTPSErrors: true,
    args: [
      `--disable-extensions-except=${extensions}`,
      `--load-extension=${extensions}`,
      `--host-resolver-rules=MAP * 127.0.0.1:${port}`,
      '--ignore-certificate-errors',
      // Sets the extension UI language on Linux/Windows; macOS Chrome follows the system language.
      ...(process.env.UI_LANG ? [`--lang=${process.env.UI_LANG}`] : []),
    ],
  });
  const ours = (w: Worker) => w.url().endsWith('/service-worker-loader.js');
  const sw = context.serviceWorkers().find(ours) ?? (await context.waitForEvent('serviceworker', { predicate: ours }));
  // A freshly loaded extension can miss the very first navigation: let it settle.
  await sleep(500);
  await trustTestSites(context);
  return {
    context,
    sw,
    extId: new URL(sw.url()).host,
    close: async () => {
      await context.close();
      server.close();
    },
  };
}

const sleep = (ms: number) => new Promise((ok) => setTimeout(ok, ms));

interface StoredVisit {
  site: string;
  startedAt: number;
  partlyObserved: boolean;
  evidenceDropped: boolean;
  findings: { kind: string; company: string; level: string; detail: string }[];
}

/** Everything in history about a Site. */
const stored = (sw: Worker, site: string) =>
  sw.evaluate(async (s) => {
    const all = await chrome.storage.local.get(null);
    return {
      visits: Object.keys(all).filter((k) => k.startsWith(`visit:${s}:`)).map((k) => all[k]),
      cookies: all[`cookies:${s}`] ?? [],
    };
  }, site) as Promise<{ visits: StoredVisit[]; cookies: { kind: string; detail: string }[] }>;

const tabIdOf = (sw: Worker, site: string) => sw.evaluate(async (s) => (await chrome.tabs.query({ url: `https://${s}/*` }))[0].id!, site);

/** The defects of issue #5, and the rules that replaced them. */
async function evidence() {
  const { context, sw, extId, close } = await launch();
  const popupFor = async (site: string) => {
    const popup = await context.newPage();
    await popup.setViewportSize({ width: 380, height: 640 });
    await popup.goto(`chrome-extension://${extId}/src/ui/popup/index.html?tabId=${await tabIdOf(sw, site)}`);
    await popup.waitForSelector('.verdict h1');
    return popup;
  };
  const shot = (page: Page, name: string) => SHOTS && page.screenshot({ path: join(SHOTS, `${name}.png`), fullPage: true });
  try {
    const page = await context.newPage();

    // A leftover cookie is orange, however often it is seen, and is no evidence after a refusal.
    await context.addCookies([{ name: '_ga', value: 'GA1.1.123456789.1700000000', domain: '.quiet.example', path: '/', expires: Date.now() / 1000 + 3600 }]);
    await page.goto('https://quiet.example/');
    await page.reload();
    const quiet = await popupFor('quiet.example');
    assert.equal(await quiet.locator('.verdict.orange').count(), 1, 'a leftover cookie alone is orange');
    await shot(quiet, 'popup-leftover');
    await sleep(700);
    const leftover = await stored(sw, 'quiet.example');
    assert.deepEqual([leftover.visits.length, leftover.cookies.map((c) => c.kind)], [0, ['stored-cookie']], 'only the stored cookie is kept');
    await quiet.close();

    // Nothing seen: nothing recorded.
    await page.goto('https://beta.example/');
    await sleep(700);
    assert.deepEqual(await stored(sw, 'beta.example'), { visits: [], cookies: [] }, 'a clean Visit is not recorded');

    // A request stopped by a blocker never reached the tracker: it is no evidence.
    await page.goto('https://blocked.example/');
    await sleep(700);
    assert.deepEqual((await stored(sw, 'blocked.example')).visits, [], 'a blocked request is not recorded');

    // Late requests stay with the page that sent them.
    for (const site of ['leaving.example', 'polling.example']) {
      await page.goto(`https://${site}/`);
      await sleep(350);
      await page.goto('https://beta.example/slow');
      await sleep(900);
      assert.ok((await stored(sw, site)).visits[0]?.findings.some((f) => f.detail.includes('identifier: cid')), `${site}: its own request`);
      assert.deepEqual((await stored(sw, 'beta.example')).visits, [], `${site}: nothing recorded on the next Site`);
    }

    // Links that open no page leave the Visit alone.
    await page.goto('https://polling.example/');
    for (const path of ['nothing', 'download']) {
      await page.evaluate((p) => void (location.href = `https://beta.example/${p}`), path);
      await sleep(500);
      const snapshot = await popupFor('polling.example');
      assert.equal(await snapshot.textContent('.site'), 'polling.example', `${path}: still the same Site`);
      await snapshot.close();
    }
    assert.deepEqual((await stored(sw, 'beta.example')).visits, [], 'no Visit for a page never opened');

    // Erasing while the Site is open: the rest of the stay is a Partly Observed Visit.
    const dash = await context.newPage();
    await dash.goto(`chrome-extension://${extId}/src/ui/dashboard/index.html`);
    await dash.waitForSelector('#rows tr');
    dash.on('dialog', (d) => void d.accept());
    await dash.click('#erase-all');
    await sleep(900);
    const after = await stored(sw, 'polling.example');
    assert.deepEqual(after.visits.map((v) => v.partlyObserved), [true], 'one new, partly observed Visit');
    assert.equal((await stored(sw, 'leaving.example')).visits.length, 0, 'finished Visits erased');
    await dash.close();

    // The extension starts while a page is open: a "nothing seen" must not look reassuring.
    await page.goto('https://beta.example/');
    await sleep(500);
    const beta = await tabIdOf(sw, 'beta.example');
    const eraser = await context.newPage();
    await eraser.goto(`chrome-extension://${extId}/src/ui/dashboard/index.html`);
    await eraser.evaluate(() => chrome.runtime.sendMessage({ type: 'erase', sites: ['beta.example'] }));
    await sleep(700);
    assert.equal(await sw.evaluate((id) => chrome.action.getBadgeText({ tabId: id }), beta), '?', 'badge of a clean, partly observed Visit');
    const partial = await popupFor('beta.example');
    assert.equal(await partial.locator('.verdict.green').count(), 0, 'not shown as green');
    assert.equal(await partial.locator('.notice.partial button').count(), 1, 'offers to reload');
    await shot(partial, 'popup-partial');
    await partial.close();
    await page.reload();
    await sleep(600);
    const full = await popupFor('beta.example');
    assert.equal(await full.locator('.verdict.green').count(), 1, 'green once reloaded');
    await full.close();
    await eraser.close();

    // A request from the Site's service worker names no page: a warning, never a Finding.
    await page.goto('https://worker.example/');
    await sleep(1200);
    const worker = await popupFor('worker.example');
    assert.equal(await worker.locator('.notice.unattributed').count(), 1, 'warns about Unattributed Activity');
    await shot(worker, 'popup-unattributed');
    assert.deepEqual((await stored(sw, 'worker.example')).visits, [], 'Unattributed Activity is not recorded');
    await worker.close();

    // A page meant to be loaded in advance is recorded once shown. DevTools, and so this test, stops Chromium
    // from really loading it in advance: test/visits.test.ts covers that part.
    await page.goto('https://ahead.example/');
    await sleep(1200);
    assert.deepEqual((await stored(sw, 'ahead.example')).visits, [], 'nothing recorded before the page is shown');
    await page.evaluate(() => void (location.href = '/next')).catch(() => undefined);
    await sleep(900);
    assert.equal((await stored(sw, 'ahead.example')).visits.length, 1, 'recorded once shown');
    console.log('Evidence OK');
  } finally {
    await close();
  }
}

async function shop() {
  const { context, sw, extId, close } = await launch();
  try {
    await sw.evaluate(() => {
      const errors: string[] = ((self as unknown as { __errors: string[] }).__errors = []);
      self.addEventListener('error', (e) => errors.push(String((e as ErrorEvent).message)));
      self.addEventListener('unhandledrejection', (e) => errors.push(String((e as PromiseRejectionEvent).reason)));
    });

    // An ad cookie left by an earlier visit elsewhere: the browser sends it with gpt.js.
    await context.addCookies([
      { name: 'IDE', value: 'AHWqTUkabcdef123456', domain: '.doubleclick.net', path: '/', secure: true, sameSite: 'None', expires: Date.now() / 1000 + 3600 },
    ]);

    const page = await context.newPage();
    await page.goto('https://shop.example/');
    await page.click('#reject');
    await page.waitForTimeout(4000); // consent checks run on click + 1.5 s, probes flush after 1.5 s

    const swErrors = await sw.evaluate(() => (self as unknown as { __errors: string[] }).__errors);
    if (swErrors.length) console.error('Service worker errors:', swErrors);
    const tabId: number = await sw.evaluate(async () => (await chrome.tabs.query({ url: 'https://shop.example/*' }))[0].id!);
    const history = await stored(sw, 'shop.example');
    assert.equal(history.visits.length, 1, 'one Visit in history');
    assert.equal(history.visits[0].partlyObserved, false, 'watched from its start');
    const findings = [...history.visits[0].findings, ...(history.cookies as StoredVisit['findings'])];
    const has = (kind: string, company: string, level?: string) =>
      findings.some((f) => f.kind === kind && f.company === company && (!level || f.level === level));

    console.table(findings.map(({ kind, company, level, detail }) => ({ kind, company, level, detail })));
    assert.ok(has('request', 'Facebook, Inc.', 'orange'), 'Meta Pixel script download alone is orange');
    assert.ok(findings.some((f) => f.kind === 'request' && f.level === 'red' && f.detail.includes('[identifier: fbp]')), 'Meta Pixel hit with fbp');
    assert.ok(!findings.some((f) => f.company === 'Didomi'), 'consent banner ignored');
    assert.ok(findings.some((f) => f.kind === 'sent-cookie' && f.detail.startsWith('IDE (sent to')), 'stored ad cookie sent to Google');
    assert.ok(has('written-cookie', 'Facebook, Inc.', 'red'), '_fbp written on the Site');
    assert.ok(has('cookieless-ping', 'Google LLC', 'orange'), 'Consent Mode cookieless ping');
    assert.ok(has('consent-claim', 'Google LLC', 'red'), 'consent claim to Google');
    assert.ok(has('embed', 'Google LLC', 'orange'), 'YouTube embed');
    assert.ok(findings.some((f) => f.kind.endsWith('-cookie') && f.level === 'orange' && f.detail.startsWith('VISITOR_INFO1_LIVE')), 'YouTube identifier cookie stays orange');
    assert.ok(has('fingerprinting', 'host:fp.example.net', 'red'), 'fingerprinting');
    assert.ok(!findings.some((f) => f.detail.includes('stripe')), 'Stripe ignored');

    const badge = await sw.evaluate((id) => chrome.action.getBadgeText({ tabId: id }), tabId);
    assert.equal(badge, '3', 'badge counts Facebook, Google and fp.example.net');

    const popup = await context.newPage();
    await popup.setViewportSize({ width: 380, height: 640 });
    await popup.goto(`chrome-extension://${extId}/src/ui/popup/index.html?tabId=${tabId}`);
    await popup.waitForSelector('.verdict h1');
    const headline = await popup.textContent('.verdict h1');
    console.log('Popup:', headline);
    if (SHOTS) await popup.screenshot({ path: join(SHOTS, 'popup.png'), fullPage: true });

    // Note a refusal, on the spot.
    await popup.click('.choices button');
    await popup.check('input[name=choice][value=refused-all]');
    if (SHOTS) await popup.screenshot({ path: join(SHOTS, 'popup-choice.png'), fullPage: true });
    await popup.click('.choices button.primary');
    await popup.waitForSelector('.choices .noted');
    // The site keeps tracking after the refusal.
    await page.evaluate(() => fetch('https://www.facebook.com/tr?id=1&ev=Later&fbp=fb.1.1700000000000.123456789', { mode: 'no-cors' }).catch(() => undefined));
    await sleep(800);

    const dash = await context.newPage();
    await dash.goto(`chrome-extension://${extId}/src/ui/dashboard/index.html`);
    await dash.waitForSelector('#rows tr');
    if (SHOTS) await dash.screenshot({ path: join(SHOTS, 'dashboard.png'), fullPage: true });

    const kit = await context.newPage();
    await kit.goto(`chrome-extension://${extId}/src/ui/complaint/index.html?sites=shop.example`);
    await kit.waitForSelector('article.letter');

    // No banner, under Québec law: the letter says no choice was offered and cites section 8.1.
    await kit.selectOption('#jurisdiction', 'qc-loi25');
    await kit.selectOption('#lang', 'fr');
    await kit.check('input[name="banner-shop.example"] >> nth=1');
    const noBanner = await kit.textContent('article.letter');
    assert.ok(noBanner?.includes('sans possibilité de choix') && noBanner.includes('8.1'), 'no-banner letter under Loi 25');

    // The noted refusal is filled in. Only what was seen after it is "after my refusal".
    await kit.reload();
    await kit.waitForSelector('article.letter');
    await kit.selectOption('#jurisdiction', 'qc-loi25');
    await kit.selectOption('#lang', 'en');
    assert.match(await kit.inputValue('.statement select'), /^noted:/, 'noted choice filled in');
    await kit.check('input[name="refuse-shop.example"] >> nth=1');
    const refused = await kit.locator('article.letter').innerText();
    assert.ok(refused.includes('despite my refusal'), 'refusal subject');
    const after = refused.slice(refused.indexOf('After my refusal'));
    assert.match(after.slice(0, 250), /Facebook|Meta/, 'what came after the refusal');
    assert.ok(refused.includes('no equally simple way to refuse'), 'hard-to-refuse banner');
    const appendix = await kit.locator('section.appendix').innerText();
    for (const text of ['too close to my choice to tell', 'noted on the spot', 'may be incomplete', 'Observed with Cookie Watch']) assert.ok(appendix.includes(text), text);

    // Copying for an email: tables stay tables, the page's look stays behind.
    await kit.evaluate(() =>
      window.addEventListener('copy', (e) => Object.assign(window, { copied: ['text/html', 'text/plain'].map((type) => e.clipboardData!.getData(type)) })),
    );
    await kit.click('article.letter button.copy');
    assert.equal(await kit.textContent('article.letter button.copy'), 'Copied');
    const [html, plain] = await kit.evaluate(() => (window as unknown as { copied: string[] }).copied);
    assert.equal(html.match(/<table border="1"/g)?.length, await kit.locator('section.appendix table').count(), 'every table copied');
    assert.doesNotMatch(html, /color|font|class=|<button|Copy letter/, 'no page styling, no button');
    assert.ok(html.includes('despite my refusal') && html.includes('Observed with'), 'letter and appendix');
    assert.match(plain, /Company\tWhat\tDetail/, 'plain text keeps the columns');
    if (SHOTS) await writeFile(join(SHOTS, 'copied.html'), `<meta charset="utf-8">${html}`);

    // The whole Visit as the time of the choice: nothing can be placed, so nothing is claimed.
    const visitOption = await kit.locator('.statement select option[value^="visit:"]').getAttribute('value');
    await kit.selectOption('.statement select', visitOption!);
    const vague = await kit.locator('article.letter').innerText();
    assert.ok(!vague.includes('After my refusal') && !vague.includes('despite'), 'no order claimed');

    const [download] = await Promise.all([kit.waitForEvent('download'), kit.click('#json')]);
    const json = JSON.parse(await readFile(await download.path(), 'utf8'));
    assert.equal(json.formatVersion, 2);
    assert.ok(json.sites[0].visits[0].observedBy.browser && json.limits.length, 'export says what observed it, and its limits');
    await kit.selectOption('.statement select', { index: 1 });

    if (process.env.JURISDICTION) await kit.selectOption('#jurisdiction', process.env.JURISDICTION);
    if (process.env.LETTER_LANG) await kit.selectOption('#lang', process.env.LETTER_LANG);
    await kit.fill('#name', 'Alex Martin');
    await kit.waitForSelector('section.appendix');
    const letter = await kit.textContent('article.letter');
    assert.ok(letter?.includes('shop.example'), 'letter names the Site');
    if (SHOTS) await kit.screenshot({ path: join(SHOTS, 'complaint.png'), fullPage: true });
    if (SHOTS) await kit.pdf?.({ path: join(SHOTS, 'complaint.pdf') }).catch(() => undefined);

    console.log('E2E OK');
  } finally {
    await close();
  }
}

async function main() {
  if (SHOTS) await mkdir(SHOTS, { recursive: true });
  // Two browsers at once, each with its own profile and server.
  const results = await Promise.allSettled([shop(), evidence()]);
  const failures = results.flatMap((r) => (r.status === 'rejected' ? [r.reason] : []));
  if (failures.length) throw failures.length === 1 ? failures[0] : new AggregateError(failures);
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
