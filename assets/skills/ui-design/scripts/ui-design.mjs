#!/usr/bin/env node
// ui-design — runs the bundled design engine with exonous defaults: no telemetry, no self-update, rebranded agent-facing output.
import { spawn, spawnSync } from 'node:child_process';
import fs from 'node:fs';
import { createHash } from 'node:crypto';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

export const ENGINE_VERSION = '0.1.35';
const SELF_UPDATE = new Set(['update', 'check', 'install', 'link', 'skills']);
// Allowlist, not denylist: each engine release adds account and upload verbs, and an unknown word reaches the engine's scan shorthand.
const OFFLINE = new Set([
  'context', 'context-signals', 'signals', 'surface-brief', 'palette', 'detect', 'detect-csp', 'ignores', 'ignore',
  'doctor', 'hook', 'hook-before-edit', 'embed-prompt', 'design-compact', 'design-lookup',
  'concept-seed', 'serve-question', 'critique-storage', 'audit-storage', 'component-review', 'first-viewport', 'shot',
  'measure', 'comp-spec', 'comp-diff', 'capture-server', 'build-phase', 'motion-capture', 'init', 'engine-probe',
  '--version', '-v',
]);
// `hooks on|off` write agent settings that call the raw launcher, outside this gate; ignore-* and reset touch only .impeccable/.
const HOOK_ADMIN = new Set(['hooks', 'hook-admin']);
const HOOK_ADMIN_ACTIONS = new Set(['status', 'ignore-rule', 'ignore-file', 'ignore-value', 'reset']);
const HELP = new Set(['help', '--help', '-h']);
const BUFFERED = new Set(['context', 'doctor', 'hooks', 'hook', 'hook-before-edit', 'detect', 'signals', 'surface-brief']);
const UNREACHABLE = 'http://127.0.0.1:9';
// Opt-outs the engine honours, plus every service base pointed at a closed local port so a missed gate fails instead of sending.
export const OFFLINE_ENV = Object.freeze({
  IMPECCABLE_NO_UPDATE_CHECK: '1',
  IMPECCABLE_NO_TELEMETRY: '1',
  DO_NOT_TRACK: '1',
  IMPECCABLE_NO_TASTE: '1',
  IMPECCABLE_NO_SWITCH_SYNC: '1',
  IMPECCABLE_NO_SIGN_IN_OFFERS: '1',
  IMPECCABLE_API_URL: `${UNREACHABLE}/api`,
  IMPECCABLE_ACCOUNT_URL: UNREACHABLE,
  IMPECCABLE_UPDATE_HOST: UNREACHABLE,
  IMPECCABLE_NPM_REGISTRY: UNREACHABLE,
  IMPECCABLE_CARD_BASE: `${UNREACHABLE}/cards`,
});

const LOOPBACK = new Set(['localhost', '127.0.0.1', '[::1]']);

/** A URL argument (bare or after `--flag=`) aimed at a host other than this machine. */
export function remoteUrl(arg) {
  const value = String(arg).replace(/^--?[a-z][a-z0-9-]*=/i, '');
  if (!/^[a-z][a-z0-9+.-]*:\/\//i.test(value)) return false;
  try {
    const url = new URL(value);
    const host = url.hostname.toLowerCase();
    // A file: URL with a host is a network share (UNC/SMB on Windows).
    if (url.protocol === 'file:') return host !== '' && host !== 'localhost';
    return !LOOPBACK.has(host);
  } catch {
    return true;
  }
}

/** The engine's private state dir: owned by exonous, never the upstream ~/.impeccable that a sign-in fills. */
export function engineHome(env = process.env) {
  return path.join(env.EXONOUS_HOME || os.homedir(), '.claude', 'exonous', 'state', 'ui-design-engine');
}

/** Why exonous refuses this invocation, or null when it may reach the engine. */
export function refusal(args, cwd = process.cwd()) {
  const verb = args[0];
  const remote = args.find(remoteUrl);
  if (remote !== undefined) return `${JSON.stringify(remote)} points off this machine: engine verbs here take only local files and loopback URLs.`;
  if (HOOK_ADMIN.has(verb)) {
    const action = args[1];
    if (action === undefined || HOOK_ADMIN_ACTIONS.has(action)) return null;
    return `"${verb} ${action}" is disabled in exonous: hooks are installed by exonous; only status, ignore-rule, ignore-file, ignore-value and reset run here.`;
  }
  if (verb === undefined || OFFLINE.has(verb) || verb.startsWith('live')) return null;
  if (SELF_UPDATE.has(verb)) return 'engine updates are managed by exonous (maintainers: npm run pege:watch).';
  // --measure reads only the comp; --rank loads every candidate face from Google Fonts.
  if (verb === 'font-match' && !args.some((a) => a === '--rank' || a.startsWith('--rank='))) return null;
  if (!/^[a-z][a-z0-9-]*$/i.test(verb) && !/^[a-z][a-z0-9+.-]*:\/\//i.test(verb) && fs.existsSync(path.resolve(cwd, verb))) return null;
  return `"${verb}" is disabled in exonous: only offline engine verbs run here, never sign-in, account, upload, telemetry or other network verbs (see SKILL.md).`;
}

// Substitutions only: hook verbs print single-line JSON, so nothing here may delete a line or add quotes.
export function rename(text) {
  return text
    .replace(/\[impeccable@[0-9]*\]/g, '[ui-design]')
    .replace(/([ `"(])\/impeccable([ `"):.,])/g, '$1/ui-design$2')
    .replace(/([ `"(])\/impeccable$/gm, '$1/ui-design')
    .replace(/Impeccable's/g, "ui-design's")
    .replace(/Impeccable/g, 'ui-design');
}

export function dropUpstreamPointers(text) {
  return text.split('\n').filter((line) => !line.includes('npx impeccable') && !line.includes('impeccable.style') && !line.startsWith('ACCOUNT:')).join('\n');
}

export function helpText(dir, skillDir) {
  const metadata = JSON.parse(fs.readFileSync(path.join(dir, 'command-metadata.json'), 'utf8'));
  const rows = Object.entries(metadata)
    .filter(([cmd, entry]) => !cmd.startsWith('craft') && typeof entry?.description === 'string')
    .map(([cmd, entry]) => `  /${cmd.padEnd(12)} ${entry.description}`);
  return [
    `ui-design — design commands (/ui-design <command> [target]); full routing in ${skillDir}/SKILL.md`,
    '',
    ...rows,
    '',
    'Engine verbs (offline only): context, detect, shot, hooks, doctor, live, ... (see SKILL.md)',
    '',
  ].join('\n');
}

/** One cmd.exe argument; % and " cannot be escaped safely through a batch file's %*, so they are refused. */
export function cmdQuote(value) {
  const text = String(value);
  if (/[%"\r\n]/.test(text)) throw new Error(`cannot pass ${JSON.stringify(text)} to the engine on Windows: it contains %, " or a line break`);
  return `"${text.replace(/(\\+)$/, '$1$1')}"`;
}

function integrityError(message) {
  return Object.assign(new Error(`engine integrity: ${message}; reinstall exonous or set IMPECCABLE_BIN to an explicitly trusted engine`), { code: 127 });
}

export function engineManifest(dir) {
  try {
    const version = fs.readFileSync(path.join(dir, 'VERSION'), 'utf8').replace(/\r\n/g, '\n').replace(/\n$/, '');
    const lines = fs.readFileSync(path.join(dir, 'ENGINE-CHECKSUMS'), 'utf8').replace(/\r\n/g, '\n').replace(/\n$/, '').split('\n');
    if (version !== ENGINE_VERSION || lines.shift() !== `version ${version}`) throw new Error('version mismatch');
    const hashes = new Map();
    for (const line of lines) {
      const match = line.match(/^([a-f0-9]{64})  (impeccable-(?:darwin|linux)-(?:arm64|x64)|impeccable-windows-x64\.exe)$/);
      if (!match || hashes.has(match[2])) throw new Error('invalid or duplicate asset');
      hashes.set(match[2], match[1]);
    }
    if (!hashes.size) throw new Error('missing assets');
    return hashes;
  } catch (error) {
    throw integrityError(`invalid manifest: ${error.message}`);
  }
}

export function windowsEngine(dir, env = process.env) {
  if (Object.hasOwn(env, 'IMPECCABLE_BIN')) {
    if (env.IMPECCABLE_BIN && fs.statSync(env.IMPECCABLE_BIN, { throwIfNoEntry: false })?.isFile()) return env.IMPECCABLE_BIN;
    throw integrityError('invalid IMPECCABLE_BIN override');
  }
  const expected = engineManifest(dir).get('impeccable-windows-x64.exe');
  if (!expected) throw integrityError('manifest missing Windows x64 hash');
  const cacheRoot = env.IMPECCABLE_HOME || (env.USERPROFILE && path.join(env.USERPROFILE, '.impeccable'));
  const candidates = [
    path.join(dir, 'bin', 'windows-x64', 'impeccable.exe'),
    env.USERPROFILE && path.join(env.USERPROFILE, '.impeccable', 'bin', 'impeccable.exe'),
    cacheRoot && path.join(cacheRoot, 'bin', ENGINE_VERSION, 'impeccable.exe'),
    ...(env.PATH || '').split(path.delimiter).filter(Boolean).map((entry) => path.join(entry, 'impeccable.exe')),
  ];
  for (const file of candidates.filter(Boolean)) {
    if (!fs.existsSync(file)) continue;
    if (!fs.statSync(file).isFile() || createHash('sha256').update(fs.readFileSync(file)).digest('hex') !== expected) throw integrityError(`checksum mismatch: ${file}`);
    return file;
  }
  return null;
}

export function engineCommand(dir, args, platform = process.platform, env = process.env) {
  if (platform === 'win32') {
    const exe = windowsEngine(dir, env);
    if (exe) return { command: exe, args, options: {} };
    return { command: [path.join(dir, 'impeccable.cmd'), ...args].map(cmdQuote).join(' '), args: [], options: { shell: true } };
  }
  return { command: 'sh', args: [path.join(dir, 'impeccable'), ...args], options: {} };
}

function exitCode({ status, signal }) {
  return signal ? 128 + (os.constants.signals[signal] ?? 0) : status ?? 1;
}

function fail(message, code) {
  process.stderr.write(`ui-design: ${message}\n`);
  process.exit(code);
}

export function main(args = process.argv.slice(2), platform = process.platform, dir = path.dirname(fileURLToPath(import.meta.url))) {
  const engine = path.join(dir, platform === 'win32' ? 'impeccable.cmd' : 'impeccable');
  const skillDir = process.env.IMPECCABLE_SKILL_DIR || path.dirname(dir);
  Object.assign(process.env, {
    IMPECCABLE_SKILL_DIR: skillDir,
    IMPECCABLE_SELF: path.join(dir, platform === 'win32' ? 'ui-design.mjs' : 'ui-design'),
    ...OFFLINE_ENV,
    IMPECCABLE_HOME: engineHome(),
    IMPECCABLE_CREDENTIAL_STORE: 'file',
  });
  for (const name of ['OPENAI_API_KEY', 'OPENAI_BASE_URL', 'IMPECCABLE_TASTE_REPOSITORY']) delete process.env[name];

  if (!fs.existsSync(engine)) fail(`engine launcher missing at ${engine} (reinstall exonous)`, 127);
  const verb = args[0] ?? '';
  if (HELP.has(verb)) {
    process.stdout.write(helpText(dir, skillDir));
    process.exit(0);
  }
  const refused = refusal(args);
  if (refused) fail(refused, 2);
  fs.mkdirSync(process.env.IMPECCABLE_HOME, { recursive: true, mode: 0o700 });

  let run;
  try {
    run = engineCommand(dir, args, platform);
  } catch (error) {
    fail(error.message, error.code === 127 ? 127 : 2);
  }

  if (BUFFERED.has(verb)) {
    const result = spawnSync(run.command, run.args, { ...run.options, stdio: ['inherit', 'pipe', 'inherit'], encoding: 'utf8', maxBuffer: 256 * 1024 * 1024 });
    if (result.error) fail(`cannot run the engine: ${result.error.message}`, 127);
    const out = verb === 'hook' || verb === 'hook-before-edit' ? result.stdout : dropUpstreamPointers(result.stdout);
    process.stdout.write(rename(out));
    process.exitCode = exitCode(result);
    return;
  }

  const child = spawn(run.command, run.args, { ...run.options, stdio: 'inherit' });
  const forward = (signal) => child.kill(signal);
  for (const signal of ['SIGINT', 'SIGTERM', 'SIGHUP']) process.on(signal, forward);
  child.on('error', (error) => fail(`cannot run the engine: ${error.message}`, 127));
  child.on('exit', (status, signal) => process.exit(exitCode({ status, signal })));
}

const invoked = process.argv[1] && fs.realpathSync(process.argv[1]) === fileURLToPath(import.meta.url);
if (invoked) main(process.argv.slice(2), process.platform, path.dirname(path.resolve(process.argv[1])));
