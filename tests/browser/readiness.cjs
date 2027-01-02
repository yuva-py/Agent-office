// Drives the built office through approvals and check results that do not count. Not part of CI, like replay.cjs.
//   npm run build
//   node tests/browser/readiness.cjs [folder for screenshots]
const assert = require('node:assert/strict');
const { mkdirSync, mkdtempSync, rmSync } = require('node:fs');
const { tmpdir } = require('node:os');
const { join } = require('node:path');
const { chromium } = require('playwright');
const { github, open, pause, root, serveOffice } = require('./office.cjs');

const [, , out] = process.argv;
if (out) mkdirSync(out, { recursive: true });

const MAIN = '/git/ref/heads/main';
const BLOB = '/git/blobs/00000000000000000000000000000000000000';
const change = (path, from, to) => {
  const { body } = github[path];
  assert.ok(body.includes(from), from);
  return { [path]: { body: body.replace(from, to) } };
};
const reviewed = github[MAIN].body.object.sha;
// The same first seven characters, so a short comparison would miss it
const moved = { [MAIN]: { body: { object: { sha: `${reviewed.slice(0, 7)}${'e'.repeat(33)}` } } } };
const hold = { owner: 'yuvaraj', question: 'Ship this today?', since: '2026-12-29T09:00:00Z' };

const CHECKS = Object.keys(github).find((path) => path.endsWith('/check-runs?per_page=100'));
const results = (edit) => {
  const body = structuredClone(github[CHECKS].body);
  edit(body.check_runs);
  return { [CHECKS]: { body: { ...body, total_count: body.check_runs.length } } };
};
const other = { id: 77, slug: 'some-ci' };
const optionalFails = results((runs) => runs.push(
  { ...runs[0], name: 'Lint', conclusion: 'failure', output: { title: '2 problems' } },
  { ...runs[0], conclusion: 'failure', output: { title: '1 failed' }, app: other },
  { ...runs[0], name: 'Hints', conclusion: 'neutral', output: { title: '2 hints' }, app: { id: 78 } },
));
const wrongApp = results((runs) => { runs[0].app = { ...other, slug: 'github-actions' }; });
const fromBoth = (conclusion) => results((runs) => runs.push({ ...runs[0], conclusion, output: { title: '9 checked' }, app: other }));

/** What changes on GitHub, who acts then, what the page says, how many PRs are ready, and some rows under Checks. */
const STEPS = [
  ['ready', {}, 'Yuvaraj', 'PR #18 passes its required checks on 7aa31c2. Inspect on GitHub.', 1],
  ['target-moved', moved, 'Builder', 'Merge main into task/T-004-last-commit and push for a new review.', 0],
  ['target-not-recorded', change(`${BLOB}b4`, `"baseSha": "${reviewed}", `, ''), 'Astra', 'names no target commit, so its base is unknown', 0],
  ['plan-revised', change(`${BLOB}b0`, '"planRevision": "p1"', '"planRevision": "p2"'), 'Astra', 'Review plan (p2) for T-004.', 0],
  ['on-hold', change(`${BLOB}b0`, '"blocker": null', `"blocker": ${JSON.stringify(hold)}`), 'Yuvaraj', 'Ship this today?', 0],
  ['hold-without-known-owner', change(`${BLOB}b0`, '"blocker": null', `"blocker": ${JSON.stringify({ ...hold, owner: 'zoe' })}`), 'Yuvaraj', 'zoe (not on the team): Ship this today?', 0],
  ['optional-failure', optionalFails, 'Yuvaraj', 'Not counted: Lint from GitHub Actions failed (not required), Unit tests from some-ci (app 77) failed (not trusted for it).', 1,
    ['Pass Unit tests from GitHub Actions 14 passed', 'Fail Lint from GitHub Actions 2 problems not required', 'Fail Unit tests from some-ci (app 77) 1 failed not trusted for it', 'Skipped Hints from app 78 neutral: 2 hints not required']],
  ['wrong-app', wrongApp, 'Builder', 'github-actions (app 77) reported Unit tests, but is not trusted for it.', 0,
    ['Missing Unit tests expected from GitHub Actions github-actions (app 77) reported', 'Pass Unit tests from github-actions (app 77) 14 passed not trusted for it']],
  ['ready-again', {}, 'Yuvaraj', 'Approved on 7aa31c2 for main at 062dfd1 by Astra', 1],
];

/** One repository with its own list, where two apps have to report the same name. */
const OWN_LIST = { 'Mira/Office': { expectedChecks: ['Unit tests', { name: 'Unit tests', appId: 77 }, 'Acceptance tests'] } };
const OWN_STEPS = [
  ['second-app-missing', {}, 'Builder', 'Unit tests from app 77 is missing on 7aa31c2.', 0,
    ['Pass Unit tests from GitHub Actions 14 passed', 'Missing Unit tests expected from app 77 No result']],
  ['second-app-fails', fromBoth('failure'), 'Builder', 'Unit tests from some-ci (app 77) failed on 7aa31c2.', 0,
    ['Pass Unit tests from GitHub Actions 14 passed', 'Fail Unit tests from some-ci (app 77) 9 checked']],
  ['both-apps-pass', fromBoth('success'), 'Yuvaraj', 'PR #18 passes its required checks on 7aa31c2.', 1,
    ['Pass Unit tests from GitHub Actions 14 passed', 'Pass Unit tests from some-ci (app 77) 9 checked']],
];

/** The office as it would be built with another office.config.json. */
async function buildWith(change, outDir) {
  const { build } = await import('vite');
  const config = { ...require(join(root, 'office.config.json')), ...change };
  await build({
    root,
    logLevel: 'error',
    build: { outDir },
    plugins: [{
      name: 'other-config',
      enforce: 'pre',
      load: (id) => (id.endsWith('/office.config.json') ? JSON.stringify(config) : null),
    }],
  });
}

(async () => {
  const other = mkdtempSync(join(tmpdir(), 'office-'));
  const browser = await chromium.launch();
  const offices = [];
  let failed = 0;
  async function drive(width, office, steps, rules) {
    const { context, page, problems } = await open(browser, office.url, { viewport: { width, height: 900 }, deviceScaleFactor: 2 });
    await page.locator('#repo-select:enabled').waitFor();
    await page.selectOption('#repo-select', 'mira/office');
    let widest;
    for (const [i, [name, answers, next, line, ready, rows = []]] of steps.entries()) {
      try {
        // A mailbox file never changes under its SHA, so every state is a new mailbox
        const sha = (i + 1).toString(16).repeat(40);
        const files = Object.entries(answers).filter(([path]) => path.startsWith(BLOB));
        const treePath = Object.keys(github).find((path) => path.startsWith('/git/trees/'));
        const tree = structuredClone(github[treePath].body);
        const fresh = {};
        for (const [path, answer] of files) {
          const old = path.slice('/git/blobs/'.length);
          tree.tree.find((file) => file.sha === old).sha = `${sha.slice(0, 38)}${old.slice(38)}`;
          fresh[`/git/blobs/${sha.slice(0, 38)}${old.slice(38)}`] = answer;
        }
        office.state.answers = {
          ...answers,
          ...fresh,
          '/git/ref/heads/office/mailbox': { body: { object: { sha } } },
          [`/git/trees/${sha}?recursive=1`]: { body: tree },
        };
        if (i === 0) await page.selectOption('#fixture-select', 'live');
        else await page.locator('#refresh-button').click();
        await page.locator('#fixture-description', { hasText: `Mailbox at ${sha.slice(0, 7)}` }).waitFor({ timeout: 5000 });

        await page.locator('#station-bar button', { hasText: 'Builder' }).first().click();
        const queues = await page.locator('#queues-summary').innerText();
        assert.match(queues, new RegExp(`Ready to inspect \\(Boss\\) \\(${ready}\\)`));
        const text = `${await page.locator('#detail-panel').innerText()}\n${await page.locator('#text-view-body').innerText()}\n${queues}`;
        assert.ok(text.includes(line), `says "${line}", not:\n${text}`);
        const row = await page.locator('#text-view-body tr').first().innerText();
        assert.ok(row.includes(next), `${next} acts: ${row}`);
        assert.ok(text.includes('7aa31c2'), 'the approval stays visible');
        assert.ok(text.includes(`Required in this repository: ${rules}.`), 'the rules are shown');
        const shown = (await page.locator('#detail-panel .check-row').allInnerTexts()).map((row) => row.replace(/\s+/g, ' '));
        for (const row of rows) assert.ok(shown.some((text) => text.includes(row)), `a row says "${row}", not:\n${shown.join('\n')}`);
        const ignored = page.locator('#detail-panel .checks-ignored');
        assert.equal(await ignored.count(), ['optional-failure', 'wrong-app'].includes(name) ? 1 : 0, 'other results are apart');
        const overflow = await page.evaluate(() => document.documentElement.scrollWidth - innerWidth);
        // At 390px the page is already 26px too wide without any of this. It must not get wider
        widest ??= overflow;
        assert.ok(overflow <= widest, `the text makes the page wider: ${overflow}px, not ${widest}px`);
        if (out) {
          await pause(900);
          await page.screenshot({ path: join(out, `${width}-${name}.png`), fullPage: true });
        }
        console.log(`ok    ${width}px ${name}`);
      } catch (error) {
        failed++;
        console.log(`FAIL  ${width}px ${name}\n      ${error.message}`);
      }
    }
    assert.deepEqual(problems, []);
    await context.close();
  }
  try {
    await buildWith({ repositories: OWN_LIST }, other);
    offices.push(await serveOffice(), await serveOffice(other));
    const [actions, last] = ['Unit tests from GitHub Actions', 'Acceptance tests from GitHub Actions'];
    for (const width of [1360, 390]) {
      await drive(width, offices[0], STEPS, `${actions}, ${last}`);
      await drive(width, offices[1], OWN_STEPS, `${actions}, Unit tests from app 77, ${last}`);
    }
  } finally {
    await browser.close();
    for (const { server } of offices) server.close();
    rmSync(other, { recursive: true, force: true });
  }
  process.exit(failed ? 1 : 0);
})();
