import { mkdir } from 'node:fs/promises';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';

const web = 'http://localhost:3101';
const api = 'http://localhost:4101';
const routes = [['For you', '/v1/recommendations/jobs'], ['Browse jobs', '/v1/jobs/open']];
const throttle = { latency: 300, downloadThroughput: 750_000 / 8, uploadThroughput: 250_000 / 8 };
const screenshotDir = process.argv[2];
const playwrightModule = process.env.PLAYWRIGHT_MODULE;
if (!playwrightModule) throw new Error('Set PLAYWRIGHT_MODULE to the absolute path of Playwright’s index.mjs.');
const { chromium } = await import(pathToFileURL(playwrightModule).href);
if (screenshotDir) await mkdir(screenshotDir, { recursive: true });

const browser = await chromium.launch({ channel: 'chrome' });
try {
  for (const [routeIndex, [label, endpoint]] of routes.entries()) {
    const results = [];
    for (let run = 1; run <= 3; run++) {
      const scheme = run === 2 ? 'dark' : 'light';
      const context = await browser.newContext({
        colorScheme: scheme, viewport: { width: 360, height: 800 },
        geolocation: { latitude: -33.92, longitude: 18.42 }, permissions: ['geolocation'],
        storageState: { cookies: [], origins: [{ origin: web, localStorage: [
          { name: 'jeeker.session_token', value: 'benchmark-worker' },
        ] }] },
      });
      try {
        const page = await context.newPage();
        const session = await context.newCDPSession(page);
        await session.send('Network.enable');
        await session.send('Network.setCacheDisabled', { cacheDisabled: true });
        // Make the authenticated home screen ready before the timed interaction.
        await page.goto(web);
        const button = page.getByRole('button', { name: label, exact: true });
        await button.waitFor();
        await session.send('Network.emulateNetworkConditions', { offline: false, connectionType: 'cellular3g', ...throttle });

        await page.evaluate((buttonLabel) => {
          window.jobPaint = new Promise((resolve) => {
            document.addEventListener('click', function start(event) {
              if (!(event.target instanceof Element) || event.target.closest('button')?.textContent?.trim() !== buttonLabel) return;
              document.removeEventListener('click', start, true);
              const started = performance.now();
              const observer = new MutationObserver(() => {
                const heading = [...document.querySelectorAll('a[href^="/browse/"] h2')]
                  .find((element) => element.textContent.startsWith('Benchmark event shift'));
                if (!heading) return;
                const bounds = heading.getBoundingClientRect();
                if (!bounds.width || !bounds.height || bounds.top >= innerHeight || bounds.bottom <= 0) return;
                observer.disconnect();
                requestAnimationFrame(() => requestAnimationFrame(() => {
                  const painted = performance.now();
                  resolve({ milliseconds: Math.round(painted - started), paintedAt: performance.timeOrigin + painted });
                }));
              });
              observer.observe(document.body, { childList: true, subtree: true });
            }, true);
          });
        }, label);
        const requests = [];
        session.on('Network.requestWillBeSent', ({ request, type, wallTime }) => {
          requests.push({ path: new URL(request.url).pathname, at: wallTime * 1000, type });
        });
        const data = page.waitForResponse((response) => new URL(response.url()).origin === api
          && new URL(response.url()).pathname === endpoint && response.request().method() === 'GET');
        await button.click();
        const response = await data;
        if (!response.ok()) throw new Error(`${endpoint} returned ${response.status()}`);
        const body = await response.body();
        const { milliseconds, paintedAt } = await page.waitForFunction(() => window.jobPaint)
          .then((result) => result.jsonValue());
        const jobs = JSON.parse(body).jobs;
        const sample = {
          milliseconds,
          responseBytes: body.length,
          jobs: jobs.length,
          cardResponse: jobs.every((job) => !('description' in job)),
          detailRequestsBeforePaint: requests.filter(({ path, at }) =>
            at <= paintedAt && /^\/(?:v1\/jobs\/open|browse)\//.test(path)).length,
          mediaRequestsBeforePaint: requests.filter(({ type, at }) =>
            at <= paintedAt && (type === 'Image' || type === 'Media')).length,
        };
        results.push(sample);
        const firstJob = page.getByRole('link', { name: /Benchmark event shift/ }).first();
        if (screenshotDir) await page.screenshot({ path: join(screenshotDir, `job-list-${routeIndex + 1}-${run}-${scheme}.png`) });
        const detail = page.waitForResponse((candidate) => new URL(candidate.url()).origin === api
          && new URL(candidate.url()).pathname.startsWith('/v1/jobs/open/'));
        await firstJob.click();
        if (!(await detail).ok()) throw new Error('The first job detail request failed.');
        await page.getByText('This sample shift helps', { exact: false }).waitFor();
        if (screenshotDir && run <= 2) await page.screenshot({ path: join(screenshotDir, `job-detail-${routeIndex + 1}-${scheme}.png`) });
      } finally {
        await context.close();
      }
    }
    console.log(JSON.stringify({ screen: label, chromium: browser.version(), throttle, results }));
    if (results.some((sample) => sample.milliseconds >= 3000 || sample.jobs !== 20 || !sample.cardResponse
      || sample.detailRequestsBeforePaint !== 0 || sample.mediaRequestsBeforePaint !== 0)) {
      process.exitCode = 1;
    }
  }
} finally {
  await browser.close();
}
