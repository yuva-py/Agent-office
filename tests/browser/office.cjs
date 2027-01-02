// What the browser checks share: the built office with a stand-in for the Worker.
const { existsSync, readFileSync } = require('node:fs');
const { createServer } = require('node:http');
const { extname, join } = require('node:path');

const root = join(__dirname, '../..');
const github = JSON.parse(readFileSync(join(root, 'src/source/__fixtures__/base.json'), 'utf8'));
const pause = (ms) => new Promise((done) => setTimeout(done, ms));

/** The built office. Answers to paths that `hold` matches wait for release(). */
function serveOffice(dist = join(root, 'dist')) {
  const waiting = [];
  const state = {
    hold: null,
    /** Instead of the recorded answers, by path. */
    answers: {},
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
      const path = pathname.replace('/auth/repos/mira/office', '') + search;
      const hit = state.answers[path] ?? github[path];
      if (!hit) { response.statusCode = 404; return response.end(); }
      return typeof hit.body === 'string' ? response.end(hit.body) : json(hit.body);
    }
    const file = join(dist, pathname === '/' ? 'index.html' : pathname);
    if (!existsSync(file)) { response.statusCode = 404; return response.end(); }
    response.setHeader('content-type', { '.js': 'text/javascript', '.css': 'text/css', '.html': 'text/html' }[extname(file)]);
    response.end(readFileSync(file));
  });
  return new Promise((done) => server.listen(0, '127.0.0.1', () => done({ server, state, url: `http://127.0.0.1:${server.address().port}/` })));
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

module.exports = { github, open, pause, root, serveOffice };
