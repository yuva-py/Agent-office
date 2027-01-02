// Drives the replay in a real browser: the local page, and the built office with a stand-in
// for the Worker. Not part of CI, because the project does not depend on Playwright.
//   npm run build
//   npm install --no-save playwright && npx playwright install chromium
//   node tests/browser/replay.cjs [folder for screenshots and the video] [part of a check's name]
const assert = require('node:assert/strict');
const { spawn } = require('node:child_process');
const { existsSync, mkdirSync, readFileSync, renameSync } = require('node:fs');
const { createServer } = require('node:http');
const { extname, join } = require('node:path');
const { chromium } = require('playwright');

const root = join(__dirname, '../..');
const [, , out, only = ''] = process.argv;
if (out) mkdirSync(out, { recursive: true });
const github = JSON.parse(readFileSync(join(root, 'src/source/__fixtures__/base.json'), 'utf8'));
const TITLES = [
  'The builder gets a small task', 'The first version passes its tests',
  'A separate reviewer reads that exact commit', 'The reviewer finds what the tests missed',
  'The finding went straight back, and the builder fixed it',
  'The second review approves exactly this commit',
  'You published it. Its required check is still running.',
  'For a moment, everything matched', 'Then main moved, and the approval stopped counting',
];
const pause = (ms) => new Promise((done) => setTimeout(done, ms));

/** The built office. Answers to paths that `hold` matches wait for release(). */
function serveOffice() {
  const waiting = [];
  const state = {
    hold: null,
    release: () => { for (const answer of waiting.splice(0)) answer(); },
  };
  const server = createServer(async (request, response) => {
    const { pathname, search } = new URL(request.url, 'http://x');
    const json = (body) => {
      response.setHeader('content-type', 'application/json');
      response.end(JSON.stringify(body));
    };
    if (pathname === '/auth/session') return json({ login: 'demo', expiresAt: Date.now() + 3e6 });
    if (pathname === '/auth/repositories') {
      return json({ installations: [{ account: 'mira', manageUrl: 'https://github.com/settings/installations/12', repositories: ['mira/office'] }] });
    }
    if (pathname.startsWith('/auth/repos/mira/office')) {
      if (state.hold?.test(pathname)) await new Promise((done) => waiting.push(done));
      const hit = github[pathname.replace('/auth/repos/mira/office', '') + search];
      if (!hit) { response.statusCode = 404; return response.end(); }
      return typeof hit.body === 'string' ? response.end(hit.body) : json(hit.body);
    }
    const file = join(root, 'dist', pathname === '/' ? 'index.html' : pathname);
    if (!existsSync(file)) { response.statusCode = 404; return response.end(); }
    response.setHeader('content-type', { '.js': 'text/javascript', '.css': 'text/css', '.html': 'text/html' }[extname(file)]);
    response.end(readFileSync(file));
  });
  return new Promise((done) => server.listen(0, '127.0.0.1', () => done({ server, state, url: `http://127.0.0.1:${server.address().port}/` })));
}

async function serveLocal() {
  const port = 5190;
  const vite = spawn(process.execPath, [join(root, 'node_modules/vite/bin/vite.js'), '--port', String(port), '--strictPort'], { cwd: root, stdio: 'ignore' });
  const url = `http://localhost:${port}/replay.html`;
  for (let tries = 0; tries < 50; tries++) {
    if (await fetch(url).then(({ ok }) => ok, () => false)) return { vite, url };
    await pause(200);
  }
  vite.kill();
  throw new Error('Vite did not start.');
}

/** Opens a page that fails the run on any error, and counts what it asks the network for. */
async function open(browser, url, options) {
  const context = await browser.newContext(options);
  const page = await context.newPage();
  const requests = [];
  const problems = [];
  page.on('request', (request) => requests.push(request.url()));
  page.on('websocket', (socket) => requests.push(socket.url()));
  page.on('pageerror', (error) => problems.push(error.message));
  await page.goto(url);
  return { context, page, requests, problems };
}

const title = (page) => page.locator('.step-title').textContent();
const focused = (page) => page.evaluate(() => document.activeElement?.textContent?.trim());
const labelSeen = (page) => page.evaluate(() => {
  const { top, bottom } = document.querySelector('.simulated-strip').getBoundingClientRect();
  return top >= 0 && bottom <= innerHeight && /SIMULATED/.test(document.querySelector('.simulated-strip').textContent);
});

const checks = {
  async 'keyboard: every control and step, with the focus kept in place'({ browser, local }) {
    const { context, page, problems } = await open(browser, local, { viewport: { width: 1360, height: 900 } });
    await page.locator('.phaser-root canvas').waitFor();
    assert.equal(await title(page), TITLES[0]);
    await pause(1500);
    assert.equal(await title(page), TITLES[0], 'starts paused');
    await page.locator('.player-button', { hasText: 'Back' }).focus();
    const order = [await focused(page)];
    for (let i = 0; i < 12; i++) { await page.keyboard.press('Tab'); order.push(await focused(page)); }
    assert.deepEqual(order, ['Back', 'Play', 'Next', 'Restart', 'Task', 'Built', 'Review', 'Rejected', 'Fixed', 'Approved', 'Published', 'Was ready', 'Outdated']);
    const ring = await page.evaluate(() => getComputedStyle(document.activeElement).outlineStyle);
    assert.equal(ring, 'solid', 'the focus is visible');
    await page.locator('.player-button', { hasText: 'Next' }).focus();
    for (const expected of TITLES.slice(1)) {
      await page.keyboard.press('Enter');
      assert.equal(await title(page), expected);
      assert.equal(await focused(page), 'Next');
    }
    assert.equal(await page.locator('.player-button', { hasText: 'Next' }).getAttribute('aria-disabled'), 'true');
    await page.keyboard.press('Enter');
    assert.equal(await title(page), TITLES[8], 'Next does nothing at the end');
    await page.keyboard.press('ArrowLeft');
    assert.equal(await title(page), TITLES[7]);
    await page.locator('.rail button').nth(3).focus();
    await page.keyboard.press('Space');
    assert.equal(await title(page), TITLES[3]);
    await page.keyboard.press('ArrowRight');
    assert.equal(await focused(page), 'Fixed', 'the focus follows the step');
    await page.locator('.more summary').first().focus();
    await page.keyboard.press('Enter');
    assert.equal(await page.locator('.evidence-facts').isVisible(), true);
    await page.locator('.player-button', { hasText: 'Restart' }).press('Enter');
    assert.equal(await title(page), TITLES[0]);
    assert.deepEqual(problems, []);
    await context.close();
  },

  async 'room, text and label agree on every step, with nothing to follow or press'({ browser, local }) {
    const { context, page, requests, problems } = await open(browser, local, { viewport: { width: 1360, height: 900 }, deviceScaleFactor: 2 });
    await page.locator('.phaser-root canvas').waitFor();
    await pause(1200);
    const before = requests.length;
    for (const [i, button] of (await page.locator('.rail button').all()).entries()) {
      await button.click();
      assert.equal(await labelSeen(page), true);
      assert.equal(await page.locator('.room-corner').textContent(), `SIMULATED · Step ${i + 1} of 9`);
      const room = await page.locator('.phaser-root').getAttribute('aria-label');
      const cells = await page.locator('.office-table tbody tr').evaluateAll((rows) => rows.map((row) => [row.cells[0].textContent, row.cells[1].textContent]));
      for (const [place, says] of cells) {
        const bubble = says.replace(/ ?Has the folder \S+\.$/, '');
        if (bubble && bubble !== '—') assert.ok(room.includes(`${place}: ${bubble}`), `${place}: ${bubble}`);
      }
      assert.equal(await page.locator('#replay a, #replay form, #replay input, #replay .step-card button').count(), 0);
      if (out) {
        await pause(2600);
        await page.screenshot({ path: join(out, `step-${i + 1}.png`) });
      }
    }
    assert.deepEqual(requests.slice(before), [], 'no request while it plays');
    assert.deepEqual(problems, []);
    await context.close();
  },

  async 'reduced motion: every step is there, and the room stands still'({ browser, local }) {
    const { context, page, problems } = await open(browser, local, { viewport: { width: 1360, height: 900 }, reducedMotion: 'reduce' });
    await page.locator('.phaser-root canvas').waitFor();
    await pause(800);
    const room = page.locator('.phaser-root');
    for (const [i, button] of (await page.locator('.rail button').all()).entries()) {
      await button.click();
      assert.equal(await title(page), TITLES[i]);
      assert.equal(await page.evaluate(() => document.getAnimations().length), 0);
      if (i !== 3 && i !== 8) continue;
      await pause(250);
      const first = await room.screenshot();
      await pause(700);
      assert.ok(first.equals(await room.screenshot()), 'nothing moved');
    }
    assert.deepEqual(problems, []);
    await context.close();
  },

  async 'small screens: nothing overflows, and controls and label stay in sight'({ browser, local }) {
    for (const [width, height] of [[390, 844], [320, 640], [768, 1024]]) {
      const { context, page, problems } = await open(browser, local, { viewport: { width, height }, deviceScaleFactor: 2 });
      await page.locator('.phaser-root canvas').waitFor();
      await pause(600);
      for (const i of [0, 3, 4, 8]) {
        await page.locator('.rail button').nth(i).click();
        assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth), `${width}px, step ${i + 1}`);
        for (const top of [0, 300]) {
          await page.evaluate((to) => scrollTo(0, to), top);
          const play = await page.locator('.player-button--main').boundingBox();
          assert.ok(play.y >= 0 && play.y + play.height <= height, `Play is in sight at ${width}px`);
        }
        assert.equal(await labelSeen(page), true);
      }
      if (out) {
        await page.locator('.rail button').nth(3).click();
        await page.evaluate(() => scrollTo(0, 0));
        await pause(2600);
        await page.screenshot({ path: join(out, `small-${width}.png`) });
      }
      assert.deepEqual(problems, []);
      await context.close();
    }
  },

  async 'plays by itself to the end and offers no further step'({ browser, local }) {
    const size = { width: 1280, height: 800 };
    const { context, page, problems } = await open(browser, local, { viewport: size, ...(out && { recordVideo: { dir: out, size } }) });
    await page.locator('.phaser-root canvas').waitFor();
    // Close to the stage, so that room and story are both in the picture
    await page.evaluate(() => scrollTo(0, 70));
    await pause(1200);
    await page.locator('.player-button--main').click();
    for (const expected of TITLES.slice(1)) {
      await page.locator('.step-title', { hasText: expected }).waitFor({ timeout: 15_000 });
    }
    assert.equal(await page.locator('.player-button--main').textContent(), 'Watch again');
    assert.match(await page.locator('.step-count').textContent(), /End of the recording/);
    await pause(4000);
    assert.equal(await title(page), TITLES[8]);
    assert.deepEqual(problems, []);
    await context.close();
    if (out) renameSync(await page.video().path(), join(out, 'replay.webm'));
  },

  async 'from Live: no request, no link and no late answer reaches the replay'({ browser, office }) {
    const { context, page, requests, problems } = await open(browser, office.url, { viewport: { width: 1360, height: 900 }, deviceScaleFactor: 2 });
    await page.locator('#replay-open').waitFor();
    await page.locator('#repo-select:enabled').waitFor();
    if (out) { await pause(800); await page.screenshot({ path: join(out, 'office-offer.png') }); }
    await page.selectOption('#repo-select', 'mira/office');
    await page.selectOption('#fixture-select', 'live');
    await page.locator('#refresh-meta', { hasText: 'Live · Verified' }).waitFor();
    assert.ok(await page.locator('#office a:visible').count() > 0, 'Live shows links');

    // Leave in the middle of a second read
    office.state.hold = /\/pulls\//;
    const pull = page.waitForRequest(/\/pulls\//);
    await page.locator('#refresh-button').click();
    await pull;
    const before = requests.length;
    await page.locator('#replay-open').click();
    office.state.release();
    await page.locator('#replay canvas').waitFor();
    assert.equal(await focused(page), 'Back to the office');
    assert.equal(await page.title(), 'Simulated replay | Agent Office');
    for (const button of await page.locator('.rail button').all()) {
      await button.click();
      await pause(150);
    }
    assert.deepEqual(requests.slice(before), []);
    assert.equal(await page.title(), 'Simulated replay | Agent Office');
    assert.equal(await page.locator('#refresh-meta').textContent(), 'Simulated replay');
    // The page's own skip link stays
    assert.deepEqual(await page.locator('a[href]:visible').evaluateAll((links) => links.map((link) => link.getAttribute('href'))), ['#main-content']);
    assert.equal(await page.locator('#refresh-button, #repo-select, #station-bar, #stale-banner, #detail-panel').locator('visible=true').count(), 0);
    if (out) { await page.locator('.rail button').nth(3).click(); await pause(2600); await page.screenshot({ path: join(out, 'office-replay.png') }); }

    office.state.hold = null;
    await page.locator('#replay-close').click();
    assert.equal(await focused(page), 'Watch the replay');
    assert.equal(await page.locator('#fixture-select').inputValue(), 'live');
    await page.locator('#refresh-meta', { hasText: 'Live · Verified' }).waitFor();
    assert.equal(await page.locator('#replay canvas').count(), 0);
    // The office's own room gets its size back with the next frame
    await page.waitForFunction(() => document.querySelector('#phaser-root canvas').clientWidth > 400, null, { timeout: 5000 });
    await page.selectOption('#fixture-select', 'replay');
    await page.locator('#replay canvas').waitFor();
    assert.equal(await title(page), TITLES[0]);
    assert.deepEqual(problems, []);
    await context.close();
  },

  async 'cold Live read: nothing starts after the replay opens, and Live loads on return'({ browser }) {
    for (const way of ['button', 'selector']) {
      // Its own server, because the other checks run at the same time
      const office = await serveOffice();
      const { context, page, requests, problems } = await open(browser, office.url, { viewport: { width: 1360, height: 900 } });
      await page.locator('#repo-select:enabled').waitFor();
      await page.selectOption('#repo-select', 'mira/office');
      office.state.hold = /\/git\/ref\//;
      const first = page.waitForRequest(/\/git\/ref\//);
      await page.selectOption('#fixture-select', 'live');
      await first;

      // Counted from before the switch. Every later request start is a failure
      const before = requests.length;
      if (way === 'button') await page.locator('#replay-open').click();
      else await page.selectOption('#fixture-select', 'replay');
      await page.locator('#replay canvas').waitFor();
      office.state.release();
      for (const button of await page.locator('.rail button').all()) {
        await button.click();
        await pause(150);
      }
      assert.deepEqual(requests.slice(before).map((url) => new URL(url).pathname), [], way);

      // Back before the held answer of a second attempt has arrived
      const again = page.waitForRequest(/\/git\/ref\//);
      await page.locator('#replay-close').click();
      await again;
      await page.locator('#replay-open').click();
      office.state.hold = null;
      await page.locator('#replay-close').click();
      await page.locator('#refresh-meta', { hasText: 'Live · Verified' }).waitFor({ timeout: 10_000 });
      const shown = requests.length;
      office.state.release();
      await pause(1000);
      assert.equal(requests.length, shown, 'the old answer starts nothing');
      assert.equal(await page.locator('#refresh-button').textContent(), 'Refresh');
      assert.deepEqual(problems, []);
      await context.close();
      office.server.closeAllConnections();
      office.server.close();
    }
  },

  async 'the deployed office has no local replay page'({ office }) {
    assert.equal(existsSync(join(root, 'dist/replay.html')), false);
    assert.equal((await fetch(`${office.url}replay.html`)).status, 404);
  },
};

(async () => {
  const office = await serveOffice();
  const { vite, url: local } = await serveLocal();
  const browser = await chromium.launch();
  let failed = 0;
  try {
    const chosen = Object.entries(checks).filter(([name]) => name.includes(only));
    await Promise.all(chosen.map(async ([name, check]) => {
      try {
        await check({ browser, local, office });
        console.log(`ok    ${name}`);
      } catch (error) {
        failed++;
        console.log(`FAIL  ${name}\n      ${error.message}`);
      }
    }));
  } finally {
    await browser.close();
    vite.kill();
    office.server.close();
  }
  // A failed check can leave an answer waiting
  process.exit(failed ? 1 : 0);
})();
