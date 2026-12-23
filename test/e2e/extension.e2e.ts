/**
 * End-to-end check: loads dist/ into Chromium, visits a fake shop whose tracker requests are answered
 * by a local HTTPS server (Chromium resolves every hostname to it, so nothing reaches Google or Meta),
 * then checks findings, badge, popup, dashboard and complaint kit. Needs `openssl` on the PATH.
 *   pnpm build && pnpm e2e        (CHROMIUM_PATH=... to pick a browser; SCREENSHOTS=dir to save shots)
 */
import { chromium, type BrowserContext } from 'playwright';
import { mkdtemp, readFile } from 'node:fs/promises';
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

function fulfil(req: IncomingMessage, res: ServerResponse) {
  const url = new URL(req.url ?? '/', `https://${req.headers.host}`);
  const body = (type: string, text: string, headers: Record<string, string> = {}) => {
    res.writeHead(200, { 'content-type': type, ...headers });
    res.end(text);
  };
  if (url.hostname === 'shop.example') return body('text/html', SHOP);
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

async function main() {
  const userDataDir = await mkdtemp(join(tmpdir(), 'cookie-watch-e2e-'));
  const server = await startServer(userDataDir);
  const port = (server.address() as AddressInfo).port;
  const context: BrowserContext = await chromium.launchPersistentContext(userDataDir, {
    executablePath: process.env.CHROMIUM_PATH,
    headless: true,
    channel: 'chromium',
    locale: process.env.UI_LANG ?? 'en-US',
    ignoreHTTPSErrors: true,
    args: [
      `--disable-extensions-except=${DIST}`,
      `--load-extension=${DIST}`,
      `--host-resolver-rules=MAP * 127.0.0.1:${port}`,
      '--ignore-certificate-errors',
      // Sets the extension UI language on Linux/Windows; macOS Chrome follows the system language.
      ...(process.env.UI_LANG ? [`--lang=${process.env.UI_LANG}`] : []),
    ],
  });
  try {
    const sw = context.serviceWorkers()[0] ?? (await context.waitForEvent('serviceworker'));
    const extId = new URL(sw.url()).host;
    await sw.evaluate(() => {
      const errors: string[] = ((self as unknown as { __errors: string[] }).__errors = []);
      self.addEventListener('error', (e) => errors.push(String((e as ErrorEvent).message)));
      self.addEventListener('unhandledrejection', (e) => errors.push(String((e as PromiseRejectionEvent).reason)));
    });

    // An ad cookie left by an earlier visit elsewhere: the browser sends it with gpt.js.
    await context.addCookies([
      { name: 'IDE', value: 'AHWqTUkabcdef123456', domain: '.doubleclick.net', path: '/', secure: true, sameSite: 'None', expires: Date.now() / 1000 + 3600 },
    ]);

    // A freshly loaded extension can miss the very first navigation: let it settle.
    await new Promise((ok) => setTimeout(ok, 500));
    const page = await context.newPage();
    await page.goto('https://shop.example/');
    await page.click('#reject');
    await page.waitForTimeout(4000); // consent checks run on click + 1.5 s, probes flush after 1.5 s

    const swErrors = await sw.evaluate(() => (self as unknown as { __errors: string[] }).__errors);
    if (swErrors.length) console.error('Service worker errors:', swErrors);
    const tabId: number = await sw.evaluate(async () => (await chrome.tabs.query({ url: 'https://shop.example/*' }))[0].id!);
    const tab = await sw.evaluate(async (id) => (await chrome.storage.session.get(`tab:${id}`))[`tab:${id}`], tabId);
    const findings = (tab as { findings: { kind: string; company: string; level: string; detail: string }[] }).findings;
    const has = (kind: string, company: string, level?: string) =>
      findings.some((f) => f.kind === kind && f.company === company && (!level || f.level === level));

    console.table(findings.map(({ kind, company, level, detail }) => ({ kind, company, level, detail })));
    assert.ok(has('request', 'Facebook, Inc.', 'orange'), 'Meta Pixel script download alone is orange');
    assert.ok(findings.some((f) => f.kind === 'request' && f.level === 'red' && f.detail.includes('[identifier: fbp]')), 'Meta Pixel hit with fbp');
    assert.ok(!findings.some((f) => f.company === 'Didomi'), 'consent banner ignored');
    assert.ok(findings.some((f) => f.kind === 'cookie' && f.detail.startsWith('IDE (sent to')), 'stored ad cookie sent to Google');
    assert.ok(has('cookie', 'Facebook, Inc.', 'red'), '_fbp first-party cookie');
    assert.ok(has('cookieless-ping', 'Google LLC', 'orange'), 'Consent Mode cookieless ping');
    assert.ok(has('consent-claim', 'Google LLC', 'red'), 'consent claim to Google');
    assert.ok(has('embed', 'Google LLC', 'orange'), 'YouTube embed');
    assert.ok(has('cookie', 'Google LLC', 'orange'), 'YouTube identifier cookie');
    assert.ok(has('fingerprinting', 'host:fp.example.net', 'red'), 'fingerprinting');
    assert.ok(!findings.some((f) => f.detail.includes('stripe')), 'Stripe ignored');

    const badge = await sw.evaluate((id) => chrome.action.getBadgeText({ tabId: id }), tabId);
    assert.equal(badge, '3', 'badge counts Facebook, Google and fp.example.net');

    const history = await sw.evaluate(() => chrome.storage.local.get('site:shop.example'));
    assert.ok(history['site:shop.example'], 'Site saved to history');

    const popup = await context.newPage();
    await popup.setViewportSize({ width: 380, height: 640 });
    await popup.goto(`chrome-extension://${extId}/src/ui/popup/index.html?tabId=${tabId}`);
    await popup.waitForSelector('.verdict h1');
    const headline = await popup.textContent('.verdict h1');
    console.log('Popup:', headline);
    if (SHOTS) await popup.screenshot({ path: join(SHOTS, 'popup.png'), fullPage: true });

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

    // Banner refused, refusing only through settings, with the time of the refusal: before/after lists.
    await kit.selectOption('#lang', 'en');
    await kit.check('input[name="banner-shop.example"] >> nth=0');
    await kit.check('input[name="choice-shop.example"] >> nth=0');
    await kit.check('input[name="refuse-shop.example"] >> nth=1');
    const clickedAt = await page.evaluate(() => performance.timeOrigin); // page load: everything after is "after"
    const local = new Date(clickedAt - new Date(clickedAt).getTimezoneOffset() * 60000).toISOString().slice(0, 16);
    await kit.fill('.statement input[type=datetime-local]', local);
    await kit.locator('.statement input[type=datetime-local]').dispatchEvent('change');
    const refused = await kit.textContent('article.letter');
    assert.ok(refused?.includes('despite my refusal'), 'refusal subject');
    assert.ok(refused?.includes('After my refusal'), 'after-refusal list');
    assert.ok(refused?.includes('no equally simple way to refuse'), 'hard-to-refuse banner');
    assert.ok(await kit.locator('section.appendix th', { hasText: 'Relative to my choice' }).count(), 'appendix moment column');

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
    await context.close();
    server.close();
  }
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
