// Regenerates src/assets/textures from the create* functions in src/three/utils.
// Needs Chrome or Chromium; set CHROME_PATH if it is not found.
import { spawn } from 'node:child_process';
import { mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { createServer } from 'vite';

const root = fileURLToPath(new URL('..', import.meta.url));
const outDir = path.join(root, 'src/assets/textures');
const chrome = process.env.CHROME_PATH ?? 'google-chrome';
const TIMEOUT_MS = 120_000;

const PAGE = `<!doctype html><script type="module">
  import { bakeTextures } from '/src/three/bake/bakeTextures.ts';
  bakeTextures()
    .then(() => fetch('/__bake/done', { method: 'POST' }))
    .catch((error) => fetch('/__bake/failed', { method: 'POST', body: String(error) }));
</script>`;

async function readBody(request) {
  const chunks = [];
  for await (const chunk of request) chunks.push(chunk);
  return Buffer.concat(chunks);
}

let finish;
let fail;
const finished = new Promise((resolve, reject) => {
  finish = resolve;
  fail = reject;
});

const server = await createServer({
  root,
  logLevel: 'error',
  server: { host: '127.0.0.1', port: 5190, hmr: false, watch: null },
  plugins: [
    {
      name: 'bake-textures',
      configureServer(vite) {
        vite.middlewares.use('/__bake', async (request, response) => {
          const name = path.basename(request.url ?? '');
          if (request.method !== 'POST') {
            response.setHeader('Content-Type', 'text/html');
            response.end(PAGE);
            return;
          }
          const body = await readBody(request);
          if (name === 'done') finish();
          else if (name === 'failed') fail(new Error(body.toString()));
          else {
            await writeFile(path.join(outDir, name), body);
            console.log(`${name.padEnd(32)} ${(body.length / 1024).toFixed(0)} kB`);
          }
          response.end();
        });
      },
    },
  ],
});

const profile = await mkdtemp(path.join(tmpdir(), 'bake-textures-'));
let browser;
const timeout = setTimeout(() => fail(new Error('Timed out')), TIMEOUT_MS);
try {
  await server.listen();
  const { port } = server.httpServer.address();
  browser = spawn(
    chrome,
    [
      '--headless=new',
      '--no-first-run',
      '--remote-debugging-port=0',
      `--user-data-dir=${profile}`,
      `http://127.0.0.1:${port}/__bake/`,
    ],
    { stdio: 'ignore' },
  );
  browser.on('error', fail);
  await finished;
} finally {
  clearTimeout(timeout);
  if (browser?.pid) {
    const exited = new Promise((resolve) => browser.once('exit', resolve));
    browser.kill();
    await exited;
  }
  await server.close();
  await rm(profile, { recursive: true, force: true, maxRetries: 5 });
}
