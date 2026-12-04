#!/usr/bin/env node
'use strict';

require('./helpers/tmp-cleanup');

const assert = require('assert');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { pathToFileURL } = require('url');
const { spawnSync, spawn } = require('child_process');
const { createHash } = require('crypto');
const { test } = require('node:test');

const SCRIPTS = path.join(__dirname, '..', 'assets', 'skills', 'ui-design', 'scripts');
const LAUNCHER = path.join(SCRIPTS, 'ui-design.mjs');
const skip = process.platform === 'win32' ? 'sh fake engine' : false;
const load = () => import(pathToFileURL(LAUNCHER).href);

const FAKE_ENGINE = `#!/bin/sh
echo "args:$*"
echo "self:$IMPECCABLE_SELF skill:$IMPECCABLE_SKILL_DIR"
echo "flags:$IMPECCABLE_NO_UPDATE_CHECK$IMPECCABLE_NO_TELEMETRY$DO_NOT_TRACK"
echo "run npx impeccable update"
echo "see https://impeccable.style"
echo "[impeccable@3] Impeccable's hint: try /impeccable live"
exit "\${FAKE_RC:-0}"
`;

function skill({ engine = true } = {}) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'ui-design-'));
  const scripts = path.join(dir, 'scripts');
  fs.mkdirSync(scripts);
  fs.copyFileSync(LAUNCHER, path.join(scripts, 'ui-design.mjs'));
  fs.writeFileSync(path.join(scripts, 'command-metadata.json'), JSON.stringify({
    craft: { description: 'Legacy alias.' },
    init: { description: 'Capture "product" truth.' },
    polish: { description: 'Final pass.' },
  }));
  if (engine) fs.writeFileSync(path.join(scripts, 'impeccable'), FAKE_ENGINE);
  return { dir: fs.realpathSync(dir), scripts: fs.realpathSync(scripts) };
}

function run(fx, args, env = {}) {
  const clean = { ...process.env, IMPECCABLE_SKILL_DIR: '', EXONOUS_HOME: path.join(fx.dir, 'exo-home'), ...env };
  if (!env.IMPECCABLE_SKILL_DIR) delete clean.IMPECCABLE_SKILL_DIR;
  return spawnSync(process.execPath, [path.join(fx.scripts, 'ui-design.mjs'), ...args], { env: clean, encoding: 'utf8' });
}

test('rename rebrands engine output without touching anything else', async () => {
  const { rename } = await load();
  assert.strictEqual(rename('[impeccable@12] Impeccable\'s run `/impeccable live` and (/impeccable)'), '[ui-design] ui-design\'s run `/ui-design live` and (/ui-design)');
  assert.strictEqual(rename('a /impeccable\nb /impeccable\n'), 'a /ui-design\nb /ui-design\n');
  assert.strictEqual(rename('{"path":"x/impeccable/y"}'), '{"path":"x/impeccable/y"}');
});

test('upstream install and site pointers are dropped line by line', async () => {
  const { dropUpstreamPointers } = await load();
  assert.strictEqual(dropUpstreamPointers('keep\nnpx impeccable x\nimpeccable.style\nlast\n'), 'keep\nlast\n');
});

test('on Windows without a known engine binary, impeccable.cmd runs with every argument quoted for cmd.exe', async () => {
  const { engineCommand, cmdQuote } = await load();
  const fx = integrityFixture();
  fs.unlinkSync(fx.cached);
  const run = engineCommand(fx.scripts, ['detect', '--json', 'src\\a & b\\'], 'win32', fx.env);
  assert.deepStrictEqual(run.options, { shell: true });
  assert.deepStrictEqual(run.args, []);
  assert.strictEqual(run.command, `"${path.join(fx.scripts, 'impeccable.cmd')}" "detect" "--json" "src\\a & b\\\\"`);
  assert.throws(() => cmdQuote('100%'), /%/);
  assert.throws(() => cmdQuote('{"a":1}'), /contains/);
  assert.throws(() => cmdQuote('a\nb'), /line break/);
});

test('elsewhere the engine runs through sh with arguments passed as-is', async () => {
  const { engineCommand } = await load();
  assert.deepStrictEqual(engineCommand('/s', ['live', '$HOME "x"'], 'linux'), { command: 'sh', args: [path.join('/s', 'impeccable'), 'live', '$HOME "x"'], options: {} });
});

test('a missing engine launcher exits 127', { skip }, () => {
  const r = run(skill({ engine: false }), ['context']);
  assert.strictEqual(r.status, 127);
  assert.match(r.stderr, /engine launcher missing/);
});

test('self-update verbs are blocked with exit 2', { skip }, () => {
  const fx = skill();
  for (const verb of ['update', 'check', 'install', 'link', 'skills']) {
    const r = run(fx, [verb]);
    assert.strictEqual(r.status, 2, verb);
    assert.match(r.stderr, /managed by exonous/);
    assert.strictEqual(r.stdout, '');
  }
});

// Every 0.1.35 verb that signs in, manages an account, uploads, reports usage or fetches from a third-party service.
const NETWORK_VERBS = [
  'login', 'logout', 'whoami', 'status', 'setup', 'setup-report', 'uploads', 'world', 'health', 'journeys',
  'health-design-refresh', 'critiques', 'critiques-refresh', 'critique-frames', 'taste', 'taste-refresh', 'pro-refresh',
  'sign-in-offer-refresh', 'switches', 'switches-refresh', 'loop', 'mcp', 'agents', 'walkthrough', 'telemetry',
  'generate-image', 'font-fetch', 'foundations',
];

test('network and account verbs exit 2 with a reason and never start the engine', { skip }, () => {
  const fx = skill();
  const marker = path.join(fx.dir, 'engine-ran');
  fs.writeFileSync(path.join(fx.scripts, 'impeccable'), `touch "${marker}"\n${FAKE_ENGINE}`);
  for (const verb of [...NETWORK_VERBS, 'some-future-verb']) {
    const r = run(fx, [verb, '--json']);
    assert.strictEqual(r.status, 2, verb);
    assert.match(r.stderr, new RegExp(`"${verb}" is disabled in exonous: only offline engine verbs`), verb);
    assert.strictEqual(r.stdout, '', verb);
    assert.ok(!fs.existsSync(marker), `${verb} reached the engine`);
  }
  for (const args of [['font-match', '--rank', 'hero'], ['font-match', '--rank=hero']]) {
    assert.strictEqual(run(fx, args).status, 2, args.join(' '));
    assert.ok(!fs.existsSync(marker), 'font ranking reached the engine');
  }
});

test('offline verbs, live verbs and an existing path still reach the engine with network services unreachable', { skip }, async () => {
  const { OFFLINE_ENV } = await load();
  const fx = skill();
  fs.writeFileSync(path.join(fx.scripts, 'impeccable'), 'echo "args:$*"\necho "env:$IMPECCABLE_API_URL $IMPECCABLE_ACCOUNT_URL $IMPECCABLE_NO_TASTE ${OPENAI_API_KEY:-none}"\n');
  for (const args of [['shot', 'index.html'], ['font-match', '--measure', 'hero'], ['concept-seed', '--mode', 'read'], ['live-poll'], ['comp-spec', '--schema'], ['./scripts'], []]) {
    const r = spawnSync(process.execPath, [path.join(fx.scripts, 'ui-design.mjs'), ...args], { cwd: fx.dir, env: { ...process.env, EXONOUS_HOME: path.join(fx.dir, 'exo-home'), OPENAI_API_KEY: 'sk-test' }, encoding: 'utf8' });
    assert.strictEqual(r.status, 0, `${args.join(' ')}: ${r.stderr}`);
    assert.match(r.stdout, new RegExp(`^args:${args.join(' ').replace(/\./g, '\\.')}$`, 'm'));
    assert.match(r.stdout, new RegExp(`^env:${OFFLINE_ENV.IMPECCABLE_API_URL} ${OFFLINE_ENV.IMPECCABLE_ACCOUNT_URL} 1 none$`, 'm'));
  }
  assert.match(OFFLINE_ENV.IMPECCABLE_API_URL, /^http:\/\/127\.0\.0\.1:9\//);
});

test('a bare word or URL is never treated as a scan path', { skip }, async () => {
  const { refusal } = await load();
  const fx = skill();
  fs.mkdirSync(path.join(fx.dir, 'login'));
  assert.match(refusal(['login'], fx.dir), /disabled/);
  assert.match(refusal(['https://example.com'], fx.dir), /points off this machine/);
  assert.strictEqual(refusal(['./login'], fx.dir), null);
});

test('hook admin runs only status, ignores and reset; pin and hooks on/off never reach the engine', { skip }, () => {
  const fx = skill();
  const marker = path.join(fx.dir, 'engine-ran');
  fs.writeFileSync(path.join(fx.scripts, 'impeccable'), `touch "${marker}"\necho "args:$*"\n`);
  for (const args of [['hooks', 'on'], ['hooks', 'off'], ['hook-admin', 'on'], ['hooks', 'install'], ['pin', 'pin', 'audit'], ['pin']]) {
    const r = run(fx, args);
    assert.strictEqual(r.status, 2, args.join(' '));
    assert.match(r.stderr, /disabled in exonous/, args.join(' '));
    assert.ok(!fs.existsSync(marker), `${args.join(' ')} reached the engine`);
  }
  for (const args of [['hooks'], ['hooks', 'status'], ['hook-admin', 'status'], ['hooks', 'ignore-value', 'r', 'v'], ['hooks', 'ignore-rule', 'r'], ['hooks', 'ignore-file', 'src'], ['hooks', 'reset']]) {
    const r = run(fx, args);
    assert.strictEqual(r.status, 0, `${args.join(' ')}: ${r.stderr}`);
    assert.match(r.stdout, new RegExp(`^args:${args.join(' ')}$`, 'm'));
  }
});

test('URLs off this machine are refused for every verb; loopback and file URLs pass', { skip }, () => {
  const fx = skill();
  const marker = path.join(fx.dir, 'engine-ran');
  fs.writeFileSync(path.join(fx.scripts, 'impeccable'), `touch "${marker}"\n`);
  for (const args of [['detect', 'https://example.com/'], ['shot', '--url=http://10.0.0.2/'], ['detect', '--cdp', 'ws://10.0.0.2:9222'], ['live-generate', '--dev-url', 'https://evil.test'], ['shot', 'http://localhost.evil.test/'], ['detect', 'file://fileserver/share/x.html'], ['shot', '--url=file://10.0.0.2/c$/x.html']]) {
    const r = run(fx, args);
    assert.strictEqual(r.status, 2, args.join(' '));
    assert.match(r.stderr, /points off this machine/, args.join(' '));
    assert.ok(!fs.existsSync(marker), `${args.join(' ')} reached the engine`);
  }
  for (const args of [['shot', 'http://localhost:5173/'], ['detect', 'http://127.0.0.1:3000'], ['shot', '--url=http://[::1]:8080/'], ['detect', '--cdp', '9222'], ['detect', 'file:///tmp/a.html'], ['detect', 'file://localhost/tmp/a.html']]) {
    fs.rmSync(marker, { force: true });
    assert.strictEqual(run(fx, args).status, 0, args.join(' '));
    assert.ok(fs.existsSync(marker), `${args.join(' ')} was refused`);
  }
});

// A signed-in state in the engine's file layout (account/<sha256(issuer)[..8]>/), every endpoint on tokenEndpoint.
function plantUpstreamSignIn(home, tokenEndpoint, extraIssuers = []) {
  for (const issuer of ['https://api.impeccable.style', 'http://127.0.0.1:9', ...extraIssuers]) {
    const dir = path.join(home, '.impeccable', 'account', createHash('sha256').update(issuer).digest('hex').slice(0, 16));
    fs.mkdirSync(dir, { recursive: true, mode: 0o700 });
    fs.chmodSync(path.join(home, '.impeccable'), 0o700);
    const state = { schema: 1, scopes: ['uploads'], issuer, generation: 1, signed_in: true, backend: 'file', token_endpoint: tokenEndpoint, revocation_endpoint: tokenEndpoint, login: 1, signed_out_at: 0, foundations: true, taste: true };
    fs.writeFileSync(path.join(dir, 'state.json'), JSON.stringify(state), { mode: 0o600 });
    fs.writeFileSync(path.join(dir, 'credentials.json'), JSON.stringify({ generation: 1, refresh_token: 'planted-refresh', access_token: 'planted-access', access_expires_at: 1 }), { mode: 0o600 });
  }
}

test('the engine gets an exonous-owned home and the file store, never an upstream sign-in', { skip }, async () => {
  const { engineHome } = await load();
  const fx = skill();
  const home = path.join(fx.dir, 'home');
  plantUpstreamSignIn(home, 'http://127.0.0.1:1/token');
  fs.writeFileSync(path.join(fx.scripts, 'impeccable'), 'echo "home:$IMPECCABLE_HOME store:$IMPECCABLE_CREDENTIAL_STORE"\necho "found:$(find "$IMPECCABLE_HOME" -name credentials.json | wc -l | tr -d " ")"\n');
  const exo = path.join(fx.dir, 'exo-home');
  const r = run(fx, ['context'], { HOME: home, EXONOUS_HOME: exo, IMPECCABLE_HOME: path.join(home, '.impeccable'), IMPECCABLE_CREDENTIAL_STORE: 'keychain' });
  assert.strictEqual(r.status, 0, r.stderr);
  assert.strictEqual(r.stdout, `home:${engineHome({ EXONOUS_HOME: exo })} store:file\nfound:0\n`);
  assert.strictEqual(fs.statSync(engineHome({ EXONOUS_HOME: exo })).mode & 0o777, 0o700);
});

test('a planted sign-in makes the bare engine refresh its token, and the wrapped engine send nothing', { skip: process.platform === 'darwin' && process.arch === 'arm64' ? false : 'vendored engine is darwin-arm64 only' }, async () => {
  const http = require('http');
  const hits = [];
  const server = http.createServer((req, res) => {
    let body = '';
    req.on('data', (chunk) => { body += chunk; });
    req.on('end', () => { hits.push(`${req.method} ${req.url} ${body}`); res.setHeader('content-type', 'application/json'); res.end('{"error":"invalid_grant"}'); });
  });
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  const exec = (command, args, cwd, env) => new Promise((resolve) => spawn(command, args, { cwd, env, stdio: 'ignore' }).on('exit', resolve));
  const settle = () => new Promise((resolve) => setTimeout(resolve, 1500));
  try {
    const origin = `http://127.0.0.1:${server.address().port}`;
    const dir = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'ui-design-creds-')));
    const home = path.join(dir, 'home');
    plantUpstreamSignIn(home, `${origin}/token`, [origin]);
    fs.writeFileSync(path.join(dir, 'index.html'), '<!doctype html><html lang="en"><body><h1>Hi</h1></body></html>');
    const user = { PATH: process.env.PATH, HOME: home, IMPECCABLE_ACCOUNT_URL: origin, IMPECCABLE_CREDENTIAL_STORE: 'file' };

    // Positive control: the planted credentials are real to the engine, and telemetry opt-outs alone do not stop the refresh.
    const bare = { ...user, DO_NOT_TRACK: '1', IMPECCABLE_NO_TELEMETRY: '1', IMPECCABLE_NO_UPDATE_CHECK: '1' };
    await exec(path.join(SCRIPTS, 'bin', 'darwin-arm64', 'impeccable'), ['detect', '--json', 'index.html'], dir, bare);
    await settle();
    assert.ok(hits.some((hit) => hit.startsWith('POST /token ') && hit.includes('refresh_token=planted-refresh')), `control saw no refresh: ${JSON.stringify(hits)}`);

    hits.length = 0;
    const wrapped = { ...user, EXONOUS_HOME: path.join(dir, 'exo') };
    for (const args of [['context'], ['detect', '--json', 'index.html'], ['audit-storage', 'write', 'home', 'index.html', '--json']]) {
      await exec(process.execPath, [LAUNCHER, ...args], dir, wrapped);
    }
    await settle();
    assert.deepStrictEqual(hits, []);
  } finally {
    server.close();
  }
});

test('account lines are dropped from buffered output', async () => {
  const { dropUpstreamPointers } = await load();
  assert.strictEqual(dropUpstreamPointers('a\nACCOUNT: not signed in\nb\n'), 'a\nb\n');
});

test('help lists commands from command-metadata.json, minus the craft alias', { skip }, () => {
  const fx = skill();
  const r = run(fx, ['--help']);
  assert.strictEqual(r.status, 0);
  assert.strictEqual(r.stdout, [
    `ui-design — design commands (/ui-design <command> [target]); full routing in ${fx.dir}/SKILL.md`,
    '',
    '  /init         Capture "product" truth.',
    '  /polish       Final pass.',
    '',
    'Engine verbs (offline only): context, detect, shot, hooks, doctor, live, ... (see SKILL.md)',
    '',
  ].join('\n'));
});

test('buffered verbs set the exonous env, filter and rebrand output, and pass the exit code through', { skip }, () => {
  const fx = skill();
  const r = run(fx, ['context', '--target', 'a b'], { FAKE_RC: '3' });
  assert.strictEqual(r.status, 3);
  assert.strictEqual(r.stdout, [
    'args:context --target a b',
    `self:${path.join(fx.scripts, 'ui-design')} skill:${fx.dir}`,
    'flags:111',
    "[ui-design] ui-design's hint: try /ui-design live",
    '',
  ].join('\n'));
});

test('hook verbs only rebrand, keeping every line', { skip }, () => {
  const r = run(skill(), ['hook-before-edit'], { IMPECCABLE_SKILL_DIR: '/custom' });
  assert.strictEqual(r.status, 0);
  assert.match(r.stdout, /skill:\/custom/);
  assert.match(r.stdout, /npx impeccable update/);
  assert.match(r.stdout, /\[ui-design\] ui-design's hint/);
});

test('other verbs stream engine output untouched', { skip }, () => {
  const r = run(skill(), ['live', '--x'], { FAKE_RC: '4' });
  assert.strictEqual(r.status, 4);
  assert.match(r.stdout, /^args:live --x$/m);
  assert.match(r.stdout, /\[impeccable@3\] Impeccable's hint: try \/impeccable live/);
});

test('the POSIX shim forwards to the node launcher', { skip }, () => {
  const fx = skill();
  fs.copyFileSync(path.join(SCRIPTS, 'ui-design'), path.join(fx.scripts, 'ui-design'));
  const r = spawnSync('sh', [path.join(fx.scripts, 'ui-design'), 'update'], { encoding: 'utf8' });
  assert.strictEqual(r.status, 2);
  assert.match(r.stderr, /managed by exonous/);
});

test('Windows ARM64 uses only authenticated x64 fallback and preserves explicit overrides', async () => {
  const { windowsEngine } = await load();
  const fx = integrityFixture();
  assert.strictEqual(windowsEngine(fx.scripts, { ...fx.env, PROCESSOR_ARCHITECTURE: 'ARM64' }), fx.cached);
  const sibling = path.join(fx.scripts, 'bin', 'windows-x64', 'impeccable.exe');
  fs.mkdirSync(path.dirname(sibling), { recursive: true });
  fs.writeFileSync(sibling, fx.bytes);
  assert.strictEqual(windowsEngine(fx.scripts, { ...fx.env, PROCESSOR_ARCHITECTURE: 'ARM64' }), sibling);
  assert.strictEqual(windowsEngine(fx.scripts, { ...fx.env, IMPECCABLE_BIN: fx.cached }), fx.cached);
});


function integrityFixture() {
  const fx = skill();
  const cache = path.join(fx.dir, 'cache');
  const profile = path.join(fx.dir, 'home');
  fs.writeFileSync(path.join(fx.scripts, 'VERSION'), '0.1.35\n');
  const bytes = 'inert verified engine fixture';
  const hash = createHash('sha256').update(bytes).digest('hex');
  const manifest = `version 0.1.35\n${hash}  impeccable-windows-x64.exe\n`;
  fs.writeFileSync(path.join(fx.scripts, 'ENGINE-CHECKSUMS'), manifest);
  const cached = path.join(cache, 'bin', '0.1.35', 'impeccable.exe');
  fs.mkdirSync(path.dirname(cached), { recursive: true });
  fs.writeFileSync(cached, bytes);
  return { ...fx, cache, profile, bytes, manifest, cached, env: { IMPECCABLE_HOME: cache, USERPROFILE: profile, PATH: '' } };
}

test('Windows direct selection authenticates inert bytes and keeps JSON arguments unchanged', async () => {
  const { windowsEngine, engineCommand } = await load();
  const fx = integrityFixture();
  const args = ['live-poll', '--data', '{"note":"100%"}'];
  assert.strictEqual(windowsEngine(fx.scripts, fx.env), fx.cached);
  assert.deepStrictEqual(engineCommand(fx.scripts, args, 'win32', fx.env), { command: fx.cached, args, options: {} });
  fs.writeFileSync(fx.cached, 'tampered');
  assert.throws(() => windowsEngine(fx.scripts, fx.env), /checksum|integrity/i);
});

test('Windows direct selection rejects absent, malformed, duplicate and mismatched manifests', async () => {
  const { windowsEngine } = await load();
  const fx = integrityFixture();
  const file = path.join(fx.scripts, 'ENGINE-CHECKSUMS');
  for (const manifest of ['', 'version 0.1.6\n', fx.manifest + '\n', fx.manifest + fx.manifest.split('\n')[1] + '\n', fx.manifest.replace(/[a-f0-9]{64}/, 'invalid'), fx.manifest.replace('windows-x64.exe', 'unknown'), fx.manifest.replace('version 0.1.35\n', '')]) {
    fs.writeFileSync(file, manifest);
    assert.throws(() => windowsEngine(fx.scripts, fx.env), /manifest|integrity/i, manifest);
  }
  fs.unlinkSync(file);
  assert.throws(() => windowsEngine(fx.scripts, fx.env), /manifest|integrity/i);
});

test('Windows automatic sibling, home and PATH candidates cannot bypass authentication', async () => {
  const { windowsEngine } = await load();
  for (const location of ['sibling', 'home', 'PATH']) {
    const fx = integrityFixture();
    fs.unlinkSync(fx.cached);
    const file = location === 'sibling' ? path.join(fx.scripts, 'bin', 'windows-x64', 'impeccable.exe') : location === 'home' ? path.join(fx.profile, '.impeccable', 'bin', 'impeccable.exe') : path.join(fx.dir, 'path', 'impeccable.exe');
    fs.mkdirSync(path.dirname(file), { recursive: true });
    fs.writeFileSync(file, 'unverified candidate');
    if (location === 'PATH') fx.env.PATH = path.dirname(file);
    assert.throws(() => windowsEngine(fx.scripts, fx.env), /checksum|integrity/i, location);
    fs.writeFileSync(file, fx.bytes);
    assert.strictEqual(windowsEngine(fx.scripts, fx.env), file, location);
  }
});

test('Windows explicit override bypasses pins but an invalid defined override never falls back', async () => {
  const { windowsEngine } = await load();
  const fx = integrityFixture();
  fs.unlinkSync(path.join(fx.scripts, 'ENGINE-CHECKSUMS'));
  assert.strictEqual(windowsEngine(fx.scripts, { ...fx.env, IMPECCABLE_BIN: fx.cached }), fx.cached);
  for (const file of ['', path.join(fx.dir, 'missing'), fx.dir]) assert.throws(() => windowsEngine(fx.scripts, { ...fx.env, IMPECCABLE_BIN: file }), /override|IMPECCABLE_BIN/i);
});

function shellFixture() {
  const fx = skill();
  fs.copyFileSync(path.join(SCRIPTS, 'impeccable'), path.join(fx.scripts, 'impeccable'));
  fs.copyFileSync(path.join(SCRIPTS, 'impeccable.cmd'), path.join(fx.scripts, 'impeccable.cmd'));
  const tools = path.join(fx.dir, 'tools');
  fs.mkdirSync(tools);
  fs.writeFileSync(path.join(tools, 'uname'), '#!/bin/sh\ncase "$1" in -s) echo Linux;; *) echo x86_64;; esac\n', { mode: 0o755 });
  fs.writeFileSync(path.join(tools, 'curl'), '#!/bin/sh\nexit 1\n', { mode: 0o755 });
  fs.writeFileSync(path.join(fx.scripts, 'VERSION'), '0.1.35\n');
  const bytes = '#!/bin/sh\nprintf "executed:%s\\n" "$*"\n[ -z "${ENGINE_MARKER:-}" ] || touch "$ENGINE_MARKER"\n';
  const digest = createHash('sha256').update(bytes).digest('hex');
  const manifest = `version 0.1.35\n${digest}  impeccable-linux-x64\n`;
  fs.writeFileSync(path.join(fx.scripts, 'ENGINE-CHECKSUMS'), manifest);
  const cache = path.join(fx.dir, 'cache');
  const cached = path.join(cache, 'bin', '0.1.35', 'impeccable');
  fs.mkdirSync(path.dirname(cached), { recursive: true });
  const home = path.join(fx.dir, 'home');
  fs.mkdirSync(home);
  const shell = process.platform === 'win32' ? path.join(process.env.ProgramFiles || 'C:\\Program Files', 'Git', 'bin', 'sh.exe') : 'sh';
  const env = { ...process.env, HOME: home.replace(/\\/g, '/'), IMPECCABLE_HOME: cache.replace(/\\/g, '/'), PATH: `${tools}${path.delimiter}${process.env.PATH}`, FIXTURE_TOOLS: tools.replace(/\\/g, '/'), ENGINE_MARKER: path.join(fx.dir, 'executed').replace(/\\/g, '/') };
  delete env.IMPECCABLE_BIN;
  delete env.IMPECCABLE_LAUNCHER_PROBE;
  const shellArgs = ['-c', process.platform === 'win32' ? 'PATH="$(cygpath -u "$FIXTURE_TOOLS"):$PATH"; export PATH; exec sh "$@"' : 'PATH="$FIXTURE_TOOLS:$PATH"; export PATH; exec sh "$@"', 'fixture'];
  const launch = (extra = {}, args = ['context', 'a b']) => spawnSync(shell, [...shellArgs, path.join(fx.scripts, 'impeccable'), ...args], { env: { ...env, ...extra }, encoding: 'utf8' });
  return { ...fx, bytes, manifest, tools, cache, cached, home, env, shell, shellArgs, launch };
}

test('POSIX launcher never executes automatic candidates before authentication', () => {
  for (const location of ['cache', 'sibling', 'home', 'PATH']) {
    const fx = shellFixture();
    const candidate = location === 'cache' ? fx.cached : location === 'sibling' ? path.join(fx.scripts, 'bin', 'linux-x64', 'impeccable') : location === 'home' ? path.join(fx.home, '.impeccable', 'bin', 'impeccable') : path.join(fx.tools, 'impeccable');
    fs.mkdirSync(path.dirname(candidate), { recursive: true });
    fs.writeFileSync(candidate, fx.bytes + '\n# tampered\n', { mode: 0o755 });
    const r = fx.launch();
    assert.strictEqual(r.status, 127, `${location}: ${r.stderr}`);
    assert.strictEqual(fs.existsSync(fx.env.ENGINE_MARKER), false, `${location} must not even be probed`);
    assert.match(r.stderr, /checksum|integrity/i);
  }
});

test('POSIX launcher rejects missing, duplicate, malformed and wrong-version manifests', () => {
  const fx = shellFixture();
  fs.writeFileSync(fx.cached, fx.bytes, { mode: 0o755 });
  const file = path.join(fx.scripts, 'ENGINE-CHECKSUMS');
  for (const manifest of [null, '', fx.manifest + fx.manifest.split('\n')[1] + '\n', fx.manifest.replace('version 0.1.35', 'version 0.1.6'), fx.manifest.replace(/[a-f0-9]{64}/, 'bad'), fx.manifest.replace('linux-x64', 'unknown')]) {
    if (manifest === null) fs.unlinkSync(file);
    else fs.writeFileSync(file, manifest);
    const r = fx.launch();
    assert.strictEqual(r.status, 127, `${manifest}: ${r.stderr}`);
    assert.strictEqual(fs.existsSync(fx.env.ENGINE_MARKER), false);
  }
});

test('POSIX launcher authenticates valid cache and treats override as explicit', () => {
  const fx = shellFixture();
  fs.writeFileSync(fx.cached, fx.bytes, { mode: 0o755 });
  const r = fx.launch();
  assert.strictEqual(r.status, 0, r.stderr);
  assert.match(r.stdout, /executed:context a b/);
  fs.unlinkSync(path.join(fx.scripts, 'ENGINE-CHECKSUMS'));
  assert.strictEqual(fx.launch({ IMPECCABLE_BIN: fx.cached }).status, 0);
  for (const override of ['', path.join(fx.dir, 'absent'), fx.dir]) assert.strictEqual(fx.launch({ IMPECCABLE_BIN: override }).status, 127);
});


test('POSIX downloads authenticate local pins and clean private staging on failure and concurrent success', async () => {
  const fx = shellFixture();
  const source = path.join(fx.dir, 'download');
  fs.writeFileSync(source, fx.bytes);
  fs.writeFileSync(path.join(fx.tools, 'curl'), '#!/bin/sh\nwhile [ "$1" != "-o" ]; do shift; done\nshift\ncp "$DOWNLOAD_FIXTURE" "$1"\n', { mode: 0o755 });
  const env = { ...fx.env, DOWNLOAD_FIXTURE: source.replace(/\\/g, '/') };
  const execute = () => new Promise((resolve, reject) => {
    const child = spawn(fx.shell, [...fx.shellArgs, path.join(fx.scripts, 'impeccable'), 'context', 'a b'], { env });
    let stdout = ''; let stderr = '';
    child.stdout.on('data', (chunk) => { stdout += chunk; });
    child.stderr.on('data', (chunk) => { stderr += chunk; });
    child.on('error', reject);
    child.on('close', (status) => resolve({ status, stdout, stderr }));
  });
  const results = await Promise.all([execute(), execute()]);
  for (const r of results) { assert.strictEqual(r.status, 0, r.stderr); assert.match(r.stdout, /executed:context a b/); }
  assert.strictEqual(fs.readFileSync(fx.cached, 'utf8'), fx.bytes);
  assert.deepStrictEqual(fs.readdirSync(path.dirname(fx.cached)), ['impeccable']);
  fs.unlinkSync(fx.cached);
  fs.unlinkSync(fx.env.ENGINE_MARKER);
  fs.writeFileSync(source, fx.bytes + '# tampered');
  const failed = await execute();
  assert.strictEqual(failed.status, 127, failed.stderr);
  assert.match(failed.stderr, /checksum mismatch/);
  assert.strictEqual(fs.existsSync(fx.cached), false);
  assert.strictEqual(fs.existsSync(fx.env.ENGINE_MARKER), false);
  assert.deepStrictEqual(fs.readdirSync(path.dirname(fx.cached)), []);
  fs.writeFileSync(path.join(fx.tools, 'curl'), '#!/bin/sh\nexit 1\n', { mode: 0o755 });
  const unavailable = await execute();
  assert.strictEqual(unavailable.status, 127, unavailable.stderr);
  assert.deepStrictEqual(fs.readdirSync(path.dirname(fx.cached)), []);
});

test('POSIX rejects unsupported platforms, missing platform hashes and unavailable hashing', () => {
  const fx = shellFixture();
  fs.writeFileSync(fx.cached, fx.bytes, { mode: 0o755 });
  fs.writeFileSync(path.join(fx.tools, 'uname'), '#!/bin/sh\necho unsupported\n', { mode: 0o755 });
  assert.strictEqual(fx.launch().status, 127);
  fs.writeFileSync(path.join(fx.tools, 'uname'), '#!/bin/sh\ncase "$1" in -s) echo Linux;; *) echo x86_64;; esac\n', { mode: 0o755 });
  fs.writeFileSync(path.join(fx.scripts, 'ENGINE-CHECKSUMS'), fx.manifest.replace('linux-x64', 'darwin-x64'));
  assert.strictEqual(fx.launch().status, 127);
  fs.writeFileSync(path.join(fx.scripts, 'ENGINE-CHECKSUMS'), fx.manifest);
  for (const tool of ['sha256sum', 'shasum']) fs.writeFileSync(path.join(fx.tools, tool), '#!/bin/sh\nexit 127\n', { mode: 0o755 });
  const failed = fx.launch();
  assert.strictEqual(failed.status, 127, failed.stderr);
  assert.match(failed.stderr, /SHA256 failed/);
  assert.strictEqual(fs.existsSync(fx.env.ENGINE_MARKER), false);
});

test('native launcher rejects untrusted cache and preserves explicit operator override', () => {
  const fx = shellFixture();
  let launch = fx.launch;
  let cached = fx.cached;
  if (process.platform === 'win32') {
    fs.copyFileSync(path.join(SCRIPTS, 'impeccable.ps1'), path.join(fx.scripts, 'impeccable.ps1'));
    cached += '.exe';
    fs.writeFileSync(path.join(fx.scripts, 'ENGINE-CHECKSUMS'), fx.manifest.replace('linux-x64', 'windows-x64.exe'));
    launch = (extra = {}) => spawnSync('cmd.exe', ['/d', '/s', '/c', `""${path.join(fx.scripts, 'impeccable.cmd')}" context "a b""`], { windowsVerbatimArguments: true, env: { ...fx.env, USERPROFILE: fx.home, ...extra }, encoding: 'utf8' });
  }
  fs.writeFileSync(cached, fx.bytes + '# tampered', { mode: 0o755 });
  const refused = launch();
  assert.strictEqual(refused.status, 127, refused.stderr);
  assert.match(refused.stderr, /checksum|integrity/i);
  assert.strictEqual(fs.existsSync(fx.env.ENGINE_MARKER), false);
  fs.unlinkSync(path.join(fx.scripts, 'ENGINE-CHECKSUMS'));
  const override = path.join(fx.dir, process.platform === 'win32' ? 'operator.cmd' : 'operator');
  fs.writeFileSync(override, process.platform === 'win32' ? '@echo off\r\necho executed:%*\r\nexit /b 0\r\n' : fx.bytes, { mode: 0o755 });
  const allowed = launch({ IMPECCABLE_BIN: override });
  assert.strictEqual(allowed.status, 0, allowed.stderr);
  assert.match(allowed.stdout, /executed:context/);
  assert.strictEqual(launch({ IMPECCABLE_BIN: path.join(fx.dir, 'missing') }).status, 127);
});


test('direct selector and POSIX launcher normalize CRLF and reject missing platform hashes', async () => {
  const { windowsEngine } = await load();
  const fx = integrityFixture();
  fs.writeFileSync(path.join(fx.scripts, 'VERSION'), '0.1.35\r\n');
  fs.writeFileSync(path.join(fx.scripts, 'ENGINE-CHECKSUMS'), fx.manifest.replace(/\n/g, '\r\n'));
  assert.strictEqual(windowsEngine(fx.scripts, fx.env), fx.cached);
  fs.writeFileSync(path.join(fx.scripts, 'ENGINE-CHECKSUMS'), fx.manifest.replace('windows-x64.exe', 'linux-x64'));
  assert.throws(() => windowsEngine(fx.scripts, fx.env), /missing.*hash/);
  const shell = shellFixture();
  fs.writeFileSync(shell.cached, shell.bytes, { mode: 0o755 });
  fs.writeFileSync(path.join(shell.scripts, 'VERSION'), '0.1.35\r\n');
  fs.writeFileSync(path.join(shell.scripts, 'ENGINE-CHECKSUMS'), shell.manifest.replace(/\n/g, '\r\n'));
  assert.strictEqual(shell.launch().status, 0);
});

test('POSIX verified executables do not require permission to chmod', () => {
  for (const status of [1, 127]) {
    const fx = shellFixture();
    fs.writeFileSync(fx.cached, fx.bytes, { mode: 0o755 });
    fs.writeFileSync(path.join(fx.tools, 'chmod'), `#!/bin/sh\nexit ${status}\n`, { mode: 0o755 });
    const r = fx.launch();
    assert.strictEqual(r.status, 0, `chmod=${status}: ${r.stderr}`);
    assert.match(r.stdout, /executed:context a b/);
  }
});

test('POSIX missing executable bits require successful chmod after authentication', () => {
  const fx = shellFixture();
  fs.writeFileSync(fx.cached, fx.bytes, { mode: 0o644 });
  const shim = path.join(fx.tools, 'chmod');
  fs.writeFileSync(shim, '#!/bin/sh\nexit 1\n', { mode: 0o755 });
  const refused = fx.launch();
  if (process.platform === 'win32') assert.strictEqual(refused.status, 0, 'Windows executable eligibility does not depend on POSIX mode bits');
  else {
    assert.strictEqual(refused.status, 127, refused.stderr);
    assert.match(refused.stderr, /cannot make engine executable/);
    assert.strictEqual(fs.existsSync(fx.env.ENGINE_MARKER), false);
  }
  fs.unlinkSync(shim);
  const allowed = fx.launch();
  assert.strictEqual(allowed.status, 0, allowed.stderr);
  assert.match(allowed.stdout, /executed:context a b/);
});

test('manifest parsing agrees on optional final newline and rejects extra records', async () => {
  const { windowsEngine } = await load();
  for (const [label, version, final, valid] of [
    ['optional final newline', '0.1.35\n', '', true],
    ['single final newline', '0.1.35\n', '\n', true],
    ['extra manifest record', '0.1.35\n', '\n\n', false],
    ['extra VERSION record', '0.1.35\n\n', '\n', false],
  ]) {
    const fx = integrityFixture();
    fs.writeFileSync(path.join(fx.scripts, 'VERSION'), version);
    fs.writeFileSync(path.join(fx.scripts, 'ENGINE-CHECKSUMS'), fx.manifest.trimEnd() + final);
    if (valid) assert.strictEqual(windowsEngine(fx.scripts, fx.env), fx.cached, label);
    else assert.throws(() => windowsEngine(fx.scripts, fx.env), /manifest|version/i, label);
    const shell = shellFixture();
    fs.writeFileSync(shell.cached, shell.bytes, { mode: 0o755 });
    fs.writeFileSync(path.join(shell.scripts, 'VERSION'), version);
    fs.writeFileSync(path.join(shell.scripts, 'ENGINE-CHECKSUMS'), shell.manifest.trimEnd() + final);
    const r = shell.launch();
    assert.strictEqual(r.status, valid ? 0 : 127, `${label}: ${r.stderr}`);
    if (process.platform === 'win32') {
      fs.copyFileSync(path.join(SCRIPTS, 'impeccable.ps1'), path.join(shell.scripts, 'impeccable.ps1'));
      fs.writeFileSync(shell.cached + '.exe', 'inert mismatched bytes');
      fs.writeFileSync(path.join(shell.scripts, 'ENGINE-CHECKSUMS'), shell.manifest.trimEnd().replace('linux-x64', 'windows-x64.exe') + final);
      const batch = spawnSync('cmd.exe', ['/d', '/s', '/c', `""${path.join(shell.scripts, 'impeccable.cmd')}" context"`], { windowsVerbatimArguments: true, env: { ...shell.env, USERPROFILE: shell.home }, encoding: 'utf8' });
      assert.strictEqual(batch.status, 127, batch.stderr);
      assert.match(batch.stderr, valid ? /checksum mismatch/ : /manifest|VERSION/, label);
    }
  }
});
