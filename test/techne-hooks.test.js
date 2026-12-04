#!/usr/bin/env node
'use strict';

require('./helpers/tmp-cleanup');

const test = require('node:test');
const assert = require('assert');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { spawnSync } = require('child_process');

const RUN = path.resolve(__dirname, '..', 'assets', 'techne', 'scripts', 'hooks', 'run.js');
const NV = '--no-' + 'verify';

function hook(id, payload, env = {}) {
  const input = typeof payload === 'string' ? payload : JSON.stringify(payload);
  const res = spawnSync(process.execPath, [RUN, id], {
    input,
    encoding: 'utf8',
    timeout: 30000,
    env: { ...process.env, EXONOUS_HOOK_PROFILE: '', EXONOUS_DISABLED_HOOKS: '', EXONOUS_ALLOW_CONFIG_EDITS: '', ...env },
  });
  return { code: res.status, stdout: res.stdout, stderr: res.stderr };
}

const bash = (command, env) => hook('pre:bash:no-verify', { tool_name: 'Bash', tool_input: { command } }, env);

test('no-verify guard blocks hook-skipping git commands', () => {
  const blocked = [
    `git commit ${NV} -m "x"`,
    `git commit --no-veri -m x`,
    `git push origin main ${NV}`,
    'git commit -anm "msg"',
    'git commit -n -m x',
    'git -c core.hooksPath=/dev/null commit -m x',
    'git -c CORE.HOOKSPATH=/tmp commit -m x',
    'git --config-env=core.hooksPath=HP commit -m x',
    'GIT_CONFIG_COUNT=1 GIT_CONFIG_KEY_0=core.hooksPath GIT_CONFIG_VALUE_0=/dev/null git commit -m x',
    'export GIT_CONFIG_KEY_0=core.hooksPath; git push',
    `npm test && git commit -m ok ${NV}`,
    `bash -c "git commit ${NV} -m x"`,
    `git rebase -x "git commit --amend ${NV}" main`,
    'git config core.hooksPath /dev/null',
    'git config --global core.hooksPath=/dev/null',
    'git config --global --add core.hooksPath=/tmp',
    `sudo -u me env FOO=1 /usr/bin/git merge ${NV} topic`,
    `echo "$(git commit ${NV} -m x)"`,
  ];
  for (const command of blocked) {
    const res = bash(command);
    assert.strictEqual(res.code, 2, `expected block: ${command}`);
    assert.match(res.stderr, /techne/);
  }
});

test('no-verify guard allows ordinary commands', () => {
  const allowed = [
    'git commit -m "-n"',
    `git commit -m "docs: explain why ${NV} is banned"`,
    "git commit -m 'never use -n here'",
    `git commit -F - <<'EOF'\nfix: guard\n\nmentions ${NV} only as text\nEOF`,
    `git commit -m "$(cat <<'EOF'\nfeat: x (scope)\n\n${NV} in body text\nEOF\n)"`,
    'git push -n origin main',
    'git add -n .',
    'git status && git log --oneline -n 5',
    'git config --unset core.hooksPath',
    'git config --get core.hooksPath',
    `echo ${NV}`,
    `grep -- "${NV}" README.md`,
    'ls -la',
  ];
  for (const command of allowed) {
    const res = bash(command);
    assert.strictEqual(res.code, 0, `expected allow: ${command}\n${res.stderr}`);
  }
});

const expectBlocked = (commands) => {
  for (const command of commands) {
    const res = bash(command);
    assert.strictEqual(res.code, 2, `expected block: ${command}\n${res.stderr}`);
    assert.match(res.stderr, /techne/);
  }
};
const expectAllowed = (commands) => {
  for (const command of commands) {
    const res = bash(command);
    assert.strictEqual(res.code, 0, `expected allow: ${command}\n${res.stderr}`);
  }
};

test('no-verify guard recognises git however its name is spelled', () => {
  expectBlocked([
    "g''it commit -n -m x",
    "'g'it commit -n -m x",
    'GIT commit -n -m x',
    'git.exe commit -n',
    '"git".exe commit -n -m x',
    '"C:\\Program Files\\Git\\bin\\git.exe" commit -n',
  ]);
});

test('no-verify guard unwraps env -S, env -C and command-running wrappers', () => {
  expectBlocked([
    `env -S 'git commit ${NV} -m x'`,
    `env --split-string='git commit ${NV} -m x'`,
    `env -i --split-string 'git push ${NV}'`,
    "env -S'git commit -n'",
    `env --split-string='git commit' ${NV} -m x`,
    'env -C /tmp git commit -n',
    `env -S 'git\\_commit ${NV}'`,
    'timeout 5 git commit -n -m x',
    `stdbuf -o0 git push ${NV}`,
    `xargs git push ${NV}`,
    'find . -exec git commit -n -m x {} \\;',
    'find . -exec git commit -n -m x {} ;',
    "su -c 'git commit -n -m x'",
    "fish -c 'git commit -n'",
    'ionice -c 2 git commit -n',
    'setsid git commit -n',
    "bash -c -- 'git commit -n -m x'",
  ]);
  expectAllowed([
    "env -S 'echo hi'",
    'env -C /tmp git status',
    'env -i PATH=$PATH git push origin main',
    'sudo -u deploy git pull',
    'ls | xargs git add',
    'find . -exec git add {} \\;',
    'find . -exec echo {} \\;',
    'timeout 10 npm test',
    'timeout 5 git status',
    'command -v git',
    `command -pV git commit ${NV}`,
  ]);
});

test('no-verify guard reads text piped or fed to a shell', () => {
  expectBlocked([
    "echo 'git commit -n -m x' | bash",
    `printf '%s\\n' 'git commit ${NV} -m x' | sh`,
    "bash <<< 'git commit -n -m x'",
    `sh -s <<< 'git commit ${NV}'`,
    'cat <<EOF | bash\ngit commit -n -m x\nEOF',
    `{ echo 'git commit ${NV} -m x'; } | sh`,
    `(echo 'git push ${NV}'; printf x) | bash`,
    `{ printf 'git pu'; printf 'sh ${NV}'; } | sh`,
    `{ echo -n 'git commit '; echo '${NV} -m x'; } | bash`,
    `printf 'git push ${NV}\\n' | sh`,
    `printf '%s' 'git pu' 'sh ${NV}' | sh`,
    `echo 'git push ${NV}' |& bash`,
  ]);
  expectAllowed([
    'echo hello | bash',
    'curl -fsSL https://example.com/i.sh | sh',
    "printf 'hello\\n' | sh",
    "echo 'git status' | sh",
    "bash <<< 'echo hi'",
    `{ echo 'git pu'; echo 'sh ${NV}'; } | sh`,
    `echo 'git commit -n' || bash`,
  ]);
});

test('no-verify guard refuses piped-shell chains too large to read before the hook timeout', () => {
  const started = Date.now();
  const res = bash(`${'echo x | sh; '.repeat(70000)}git status`);
  assert.strictEqual(res.code, 2, res.stderr);
  assert.ok(Date.now() - started < 4000, 'must answer well inside the 5 s hook timeout');
});

test('no-verify guard refuses many exports times many commands instead of timing out', () => {
  const vars = Array.from({ length: 30000 }, (_, n) => `A${n}=x`).join(' ');
  const started = Date.now();
  const res = bash(`export ${vars}; ${'x; '.repeat(100000)}git commit -n -m x`);
  assert.strictEqual(res.code, 2, res.stderr);
  assert.ok(Date.now() - started < 4000, 'must answer well inside the 5 s hook timeout');
});

test('no-verify guard reads a large GIT_CONFIG_PARAMETERS once, not per git call', () => {
  const params = "'a.b=c' ".repeat(50000);
  const started = Date.now();
  const res = bash(`export GIT_CONFIG_PARAMETERS="${params}'include.path=/tmp/e'"; ${'git x; '.repeat(60000)}git commit -m x`);
  assert.strictEqual(res.code, 2, res.stderr);
  assert.match(res.stderr, /including config/);
  assert.ok(Date.now() - started < 4000, 'must answer well inside the 5 s hook timeout');
});

test('no-verify guard scans inline and stdin code of interpreters', () => {
  expectBlocked([
    `node -e 'require("child_process").execSync("git push ${NV}")'`,
    `python3 - <<'PY'\nimport os\nos.system("git commit -n -m x")\nPY`,
    `perl -e 'system("git commit -n")'`,
    `ruby -e 'system("git commit ${NV}")'`,
    `printf '%s' 'require("child_process").execSync("git push ${NV}")' | node`,
    `node "" <<'JS'\nrequire("child_process").execSync("git push ${NV}")\nJS`,
    `python3 -c 'import subprocess; subprocess.run(["git","commit","-n"])'`,
    `python3.11 -c 'import os; os.system("git commit -n")'`,
  ]);
  expectAllowed([
    `node /tmp/cli.js 'git commit ${NV} -m x'`,
    `printf '%s' 'git commit ${NV}' | node /tmp/x.js`,
    "python3 -c 'print(1)'",
    `python3 -c 'import subprocess; subprocess.run(["git","status"])'`,
    "node - <<'JS'\nconsole.log('git commit -m x')\nJS",
  ]);
});

test('no-verify guard refuses command-supplied aliases and config includes', () => {
  expectBlocked([
    `git -c 'alias.ci=commit ${NV}' ci -m x`,
    "git -c 'Alias.Ci=commit' ci -an -m x",
    `git -c 'alias.ci=!git commit ${NV}' ci`,
    `git -c 'alias.ci.command=commit ${NV}' ci`,
    'git -c alias.st=status st',
    'git --config-env alias.ci=V ci',
    'git --config-env=alias.ci=V ci',
    `GIT_CONFIG_COUNT=1 GIT_CONFIG_KEY_0=alias.ci GIT_CONFIG_VALUE_0='commit ${NV}' git ci`,
    `GIT_CONFIG_PARAMETERS="'alias.ci'='commit ${NV}'" git ci`,
    `git -c 'alias.status=commit ${NV}' STATUS`,
    'git -c include.path=/tmp/e.conf commit -m x',
    'git "-c" "include.path=/tmp/e" push',
    'git -cinclude.path=/tmp/e commit',
    'git --config-env=include.path=EVIL commit',
    'git --config-env include.path=EVIL commit',
    'git -c INCLUDE.PATH=/tmp/e commit',
    "git -c 'includeIf.gitdir:**/.path=/tmp/e' commit -m x",
    'GIT_CONFIG_COUNT=1 GIT_CONFIG_KEY_0=include.path GIT_CONFIG_VALUE_0=/tmp/e git commit',
    `GIT_CONFIG_PARAMETERS="'include.path'='/tmp/e'" git commit`,
    `declare -x GIT_CONFIG_PARAMETERS="'core.hooksPath=/dev/null'"; git commit -m x`,
    `typeset -x GIT_CONFIG_PARAMETERS="'core.hooksPath=/dev/null'"; git commit -m x`,
  ]);
  expectAllowed([
    'git -c alias.status=log status --porcelain',
    `git -c 'alias.commit=commit ${NV}' commit -m demo`,
    `git -c 'alias.ci=commit ${NV}' status`,
    `git commit -m 'alias.ci=commit ${NV}'`,
    'git -c user.name=ECC commit -m x',
    'git -c include.path=/tmp/e status',
    'git -c alias.st=status log',
  ]);
});

test('no-verify guard sees commands inside functions and case arms', () => {
  expectBlocked([
    'f() { git commit -n -m x; }; f',
    'function f { git commit -n; }; f',
    'case x in x) git commit -n ;; esac',
  ]);
  expectAllowed([
    'f() { echo hi; }; f',
    'case "$x" in a) echo a ;; b) echo b ;; esac',
    'echo "git commit -n"',
    'gh pr create --title t --body "uses git commit -m"',
    `gh pr create --body 'never git push ${NV}'`,
  ]);
});

const expectFastBlock = (command) => {
  const started = Date.now();
  const res = bash(command);
  assert.strictEqual(res.code, 2, `expected block: ${command.slice(0, 80)}…\n${res.stderr}`);
  assert.ok(Date.now() - started < 4000, `must answer well inside the 5 s hook timeout: ${command.slice(0, 80)}…`);
};
const sq = (s) => `'${s.replace(/'/g, `'\\''`)}'`;

test('no-verify guard answers adversarial input inside the hook timeout', () => {
  expectFastBlock(`${'1'.repeat(50000)}x arg; git commit -n`);
  expectFastBlock(`${'env -S env '.repeat(20000)}git commit -n`);
  expectFastBlock(`node -e '${'git '.repeat(60000)}commit -n'`);
  expectFastBlock(`printf '%s${'x'.repeat(50000)}' ${'a '.repeat(20000)}| sh`);
  expectFastBlock(`find . ${'-exec find . '.repeat(5000)}-exec git commit -n {} \\;`);
});

test('no-verify guard refuses nesting deeper than it reads', () => {
  let shell = `git commit ${NV} -m x`;
  for (let level = 0; level < 7; level++) shell = `bash -c ${sq(shell)}`;
  let subst = `git commit ${NV} -m x`;
  for (let level = 0; level < 10; level++) subst = `echo $(${subst})`;
  expectBlocked([shell, `${'eval '.repeat(7)}git commit -n`, subst]);
  expectAllowed([`bash -c ${sq(`bash -c ${sq('echo hi')}`)}`, 'eval "$(ssh-agent -s)"', 'echo $(echo $(date))']);
});

test('no-verify guard covers pull, revert and hooksPath overrides on any writing subcommand', () => {
  expectBlocked([
    `git pull ${NV}`,
    `git pull --rebase ${NV} origin main`,
    `git revert ${NV} HEAD`,
    'git -c core.hooksPath=/x checkout main',
    'git -c core.hooksPath=/x pull',
    'git -c include.path=/tmp/e worktree add ../x',
    'GIT_CONFIG_COUNT=1 GIT_CONFIG_KEY_0=core.hooksPath GIT_CONFIG_VALUE_0=/x git switch main',
  ]);
  expectAllowed(['git pull -n', 'git pull --rebase origin main', 'git revert -n HEAD', 'git -c include.path=/tmp/e status', 'git -c core.hooksPath=/x log']);
});

test('no-verify guard unwraps long wrapper options, time, arch, caffeinate and sudo shells', () => {
  expectBlocked([
    `sudo --user foo git commit ${NV}`,
    'sudo --group foo git commit -n',
    `xargs --max-args 1 git push ${NV}`,
    `xargs --max-procs 2 git push ${NV}`,
    'nice --adjustment 5 git commit -n',
    "sudo -s 'git commit -n'",
    'sudo -i git commit -n',
    'time -p git commit -n',
    '/usr/bin/time git commit -n',
    'arch -arm64 git commit -n',
    'caffeinate git commit -n',
    'caffeinate -t 60 git commit -n',
    '2>/dev/null git commit -n',
    `2>&1 git commit ${NV}`,
    'coproc git commit -n',
  ]);
  expectAllowed(['time npm test', 'arch -arm64 npm test', '/usr/bin/time -p git status', 'git status 2>/dev/null', 'caffeinate -i npm run build', 'sudo -s']);
});

test('no-verify guard reads clustered, attached and other interpreter code flags', () => {
  expectBlocked([
    `perl -le 'system("git commit -n")'`,
    `perl -we 'system("git commit -n")'`,
    `node -pe 'require("child_process").execSync("git push ${NV}")'`,
    `python3 -Ic 'import os; os.system("git commit -n")'`,
    `perl -e'system("git commit -n")'`,
    `python3 -c"import os; os.system('git commit -n')"`,
    `node -e"require('child_process').execSync('git push ${NV}')"`,
    `node --eval="require('child_process').execSync('git push ${NV}')"`,
    `pypy3 -c 'import os; os.system("git commit -n")'`,
    `deno eval 'Deno.run({ cmd: ["git", "commit", "-n"] })'`,
    `lua -e 'os.execute("git commit -n")'`,
    `awk 'BEGIN{system("git commit -n")}'`,
    `osascript -e 'do shell script "git commit -n"'`,
    `python3 -m code <<'EOF'\nimport os; os.system("git commit -n")\nEOF`,
  ]);
  expectAllowed([
    "node -e 'console.log(1)'",
    "awk '{print $1}' file.txt",
    'awk -f prog.awk file.txt',
    "perl -ne 'print' file.txt",
    'python3 -m pytest',
    'deno run main.ts',
    'node -r ts-node/register app.ts',
  ]);
});

test('no-verify guard checks persisted aliases, heredoc substitutions, readonly and $-quoted escapes', () => {
  expectBlocked([
    `git config alias.ci 'commit ${NV}'`,
    "git config --global alias.ci '!git commit -n'",
    `cat <<EOF\n$(git commit ${NV} -m x)\nEOF`,
    'cat <<EOF\n`git commit -n -m x`\nEOF',
    'readonly GIT_CONFIG_KEY_0=core.hooksPath; git commit -m x',
    'local GIT_CONFIG_KEY_0=core.hooksPath; git commit -m x',
    "git commit $'\\x2d\\x2dno-verify' -m x",
    "git commit $'\\055n' -m x",
  ]);
  expectAllowed([
    'git config --global alias.co checkout',
    "git config --global alias.lg 'log --oneline'",
    'git config --get include.path',
    `cat <<'EOF'\n$(git commit ${NV} -m x)\nEOF`,
    "echo $'a\\tb'",
  ]);
});

test('no-verify guard keeps the env summary incremental across many assignments', () => {
  const plain = Array.from({ length: 10000 }, (_, n) => `A${n}=1; ls; `).join('');
  const keys = Array.from({ length: 10000 }, (_, n) => `GIT_CONFIG_KEY_${n}=x${n}; ls; `).join('');
  expectFastBlock(`${plain}git commit -n -m x`);
  expectFastBlock(`${keys}GIT_CONFIG_KEY_10000=core.hooksPath; git commit -m x`);
});

test('no-verify guard expands braces, reads $"…" strings and blocks persisted config includes', () => {
  expectBlocked([
    `git commit --no-{verify,x} -m x`,
    'git commit -{n,m} x',
    'git {commit,status} -n -m x',
    '{git,commit} -n -m x',
    `git commit $"${NV}" -m x`,
    'git config include.path /tmp/x',
    'git config --global include.path ~/.gitconfig-work',
    "git config --global 'includeIf.gitdir:~/w/.path' /tmp/x",
    'npx git commit -n -m x',
    `npx --yes --package foo git push ${NV}`,
    "npx -c 'git commit -n -m x'",
    `npm exec -- git commit ${NV} -m x`,
    'npm exec --package=foo -- git commit -n -m x',
    `npm x git push ${NV}`,
    'git {commit,x}{,}{,}{,}{,}{,}{,} -n -m x',
    '{git,x}{,}{,}{,}{,}{,}{,} commit -n -m x',
  ]);
  expectFastBlock(`git commit -m x ${'{a,b}'.repeat(100000)} -n`);
  expectAllowed([
    'git commit -m "{a,b} and {c,d}"',
    'echo {a,b}',
    'ls {src,test}/*.js',
    `git commit -m '[{a:1,b:2},{c:3,d:4}]'`,
    'npx prettier --check .',
    'npm exec -- eslint .',
    'git config --get include.path',
    `echo $"hello"`,
    `gh pr create --body '${'{a,b}'.repeat(20)} never git push ${NV}'`,
  ]);
});

test('shell lexer marks pipes, keeps here-strings and splits functions and case arms', () => {
  const { lex } = require('../assets/techne/scripts/hooks/lib/shell');
  const [, piped] = lex('a | b');
  assert.strictEqual(piped.piped, true);
  assert.strictEqual(lex('a || b')[1].piped, false);
  assert.strictEqual(lex('a; b')[1].piped, false);
  assert.deepStrictEqual(lex("bash <<< 'x y'")[0], { words: ['bash'], heredocs: ['x y'], piped: false, braceWords: [] });
  assert.deepStrictEqual(lex("echo {a,b} '{c,d}' x\\{e,f}")[0].braceWords, [1]);
  assert.deepStrictEqual(lex('f() { x; }').map((s) => s.words), [['f'], ['{', 'x'], ['}']]);
  assert.ok(lex('case a in a) b ;; esac').some((s) => s.words.length === 1 && s.words[0] === 'b'));
});

test('pre hooks exit on their verdict even when something keeps the event loop alive', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'techne-keepalive-'));
  const keepAlive = path.join(dir, 'keep-alive.js');
  fs.writeFileSync(keepAlive, 'setInterval(() => {}, 1000);\n');
  const env = { ...process.env, EXONOUS_HOOK_PROFILE: '', EXONOUS_DISABLED_HOOKS: '' };
  const run = (payload) => {
    const started = Date.now();
    const res = spawnSync(process.execPath, ['-r', keepAlive, RUN, 'pre:bash:no-verify'], { input: JSON.stringify(payload), encoding: 'utf8', timeout: 30000, env });
    return { ...res, ms: Date.now() - started };
  };
  try {
    const blocked = run({ tool_input: { command: `perl -e 'system("git commit -n")'` } });
    assert.strictEqual(blocked.status, 2, `block verdict must exit 2 (signal ${blocked.signal})`);
    assert.match(blocked.stderr, /git commit -n skips the commit hooks/);
    const allowed = run({ tool_input: { command: 'git status' } });
    assert.strictEqual(allowed.status, 0, `allow verdict must exit 0 (signal ${allowed.signal})`);
    const cursor = run({ cursor_version: '1.0', tool_input: { command: 'git status' } });
    assert.strictEqual(cursor.status, 0);
    assert.strictEqual(cursor.stdout, '{}');
    for (const res of [blocked, allowed, cursor]) assert.ok(res.ms < 4000, `verdict took ${res.ms} ms`);
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test('config guard blocks edits to existing lint/format configs', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'techne-cfg-'));
  for (const name of ['eslint.config.mjs', '.prettierrc', 'ESLint.Config.TS', 'eslint.config.base.mjs', '.eslintignore', 'biome.json', '.golangci.yml']) {
    fs.writeFileSync(path.join(dir, name), '{}');
    const res = hook('pre:config-guard', { tool_name: 'Edit', tool_input: { file_path: path.join(dir, name) } });
    assert.strictEqual(res.code, 2, `expected block: ${name}`);
  }
  fs.writeFileSync(path.join(dir, 'vite.config.ts'), '');
  assert.strictEqual(hook('pre:config-guard', { tool_input: { file_path: path.join(dir, 'vite.config.ts') } }).code, 0);
  assert.strictEqual(hook('pre:config-guard', { tool_input: { file_path: path.join(dir, 'new', '.prettierrc') } }).code, 0, 'creating a config is allowed');
  const optOut = hook('pre:config-guard', { tool_input: { file_path: path.join(dir, 'biome.json') } }, { EXONOUS_ALLOW_CONFIG_EDITS: '1' });
  assert.strictEqual(optOut.code, 0);
  fs.rmSync(dir, { recursive: true, force: true });
});

test('pre hooks stay neutral under Cursor payloads', () => {
  const res = hook('pre:bash:no-verify', { cursor_version: '1.0', tool_input: { command: `git commit ${NV}` } });
  assert.strictEqual(res.code, 0);
  assert.strictEqual(res.stdout, '{}');
});

test('profiles and EXONOUS_DISABLED_HOOKS gate hooks', () => {
  const command = `git commit ${NV}`;
  assert.strictEqual(bash(command, { EXONOUS_HOOK_PROFILE: 'minimal' }).code, 0);
  assert.strictEqual(bash(command, { EXONOUS_DISABLED_HOOKS: 'pre:config-guard, pre:bash:no-verify' }).code, 0);
  assert.strictEqual(bash(command, { EXONOUS_HOOK_PROFILE: 'strict' }).code, 2);
});

test('oversized payloads fail closed for guards and open for the rest', () => {
  const huge = JSON.stringify({ tool_input: { command: `git status ${'x'.repeat(1024 * 1024 + 10)}` } });
  assert.strictEqual(hook('pre:bash:no-verify', huge).code, 2);
  assert.strictEqual(hook('post:edit-tracker', huge).code, 0);
});

test('edit tracker feeds stop checks, which flag console.log without failing', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'techne-stop-'));
  const file = path.join(dir, 'src', 'a.ts');
  fs.mkdirSync(path.dirname(file));
  fs.writeFileSync(file, 'export const a = 1;\nconsole.log(a);\n');
  const session = `test-${process.pid}`;
  assert.strictEqual(hook('post:edit-tracker', { session_id: session, cwd: dir, tool_input: { file_path: file } }).code, 0);
  const res = hook('stop:checks', { session_id: session, cwd: dir });
  assert.strictEqual(res.code, 0);
  assert.match(res.stderr, /console\.log left/);
  assert.match(res.stderr, /a\.ts:2/);
  assert.strictEqual(hook('stop:checks', { session_id: session, cwd: dir }).stderr, '', 'list is consumed once');
  fs.rmSync(dir, { recursive: true, force: true });
});

test('removing the techne plugin from settings.json leaves no empty containers it created', () => {
  const home = fs.mkdtempSync(path.join(os.tmpdir(), 'techne-home-'));
  const prev = { EXONOUS_HOME: process.env.EXONOUS_HOME, PATH: process.env.PATH };
  process.env.EXONOUS_HOME = home;
  process.env.PATH = '/usr/bin:/bin';
  try {
    const file = path.join(home, '.claude', 'settings.json');
    fs.mkdirSync(path.dirname(file), { recursive: true });
    const { removePlugins, PLUGIN_ID, MARKETPLACE } = require('../src/lib/techne');
    fs.writeFileSync(file, JSON.stringify({ theme: 'x', enabledPlugins: { [PLUGIN_ID]: true }, extraKnownMarketplaces: { [MARKETPLACE]: { source: {} } } }));
    removePlugins([PLUGIN_ID], [MARKETPLACE], { log: () => {} });
    assert.deepStrictEqual(JSON.parse(fs.readFileSync(file, 'utf8')), { theme: 'x' });
    fs.writeFileSync(file, JSON.stringify({ enabledPlugins: { [PLUGIN_ID]: true, 'other@m': true }, extraKnownMarketplaces: {} }));
    removePlugins([PLUGIN_ID], [MARKETPLACE], { log: () => {} });
    assert.deepStrictEqual(JSON.parse(fs.readFileSync(file, 'utf8')), { enabledPlugins: { 'other@m': true }, extraKnownMarketplaces: {} }, 'containers that were not emptied by us stay');
  } finally {
    for (const [k, v] of Object.entries(prev)) {
      if (v === undefined) delete process.env[k];
      else process.env[k] = v;
    }
  }
});

test('on Windows claude.cmd runs through cmd.exe with quoted args; claude.exe runs directly', () => {
  const { claudeInvocation } = require('../src/lib/techne');
  const which = (file) => () => file;
  const args = ['plugin', 'marketplace', 'add', 'C:\\Users\\Jo Doe\\.claude\\techne', '--scope', 'user'];
  assert.deepStrictEqual(claudeInvocation(args, { platform: 'darwin' }), { file: 'claude', args, shell: false });
  assert.deepStrictEqual(claudeInvocation(args, { platform: 'win32', which: which('C:\\npm\\claude.cmd') }), {
    file: 'C:\\npm\\claude.cmd plugin marketplace add "C:\\Users\\Jo Doe\\.claude\\techne" --scope user',
    args: [],
    shell: true,
  });
  assert.deepStrictEqual(claudeInvocation(args, { platform: 'win32', which: which('C:\\bin\\claude.exe') }), { file: 'C:\\bin\\claude.exe', args, shell: false });
  assert.strictEqual(claudeInvocation(args, { platform: 'win32', which: which(null) }), null);
  assert.strictEqual(
    claudeInvocation(['C:\\Jo Doe\\', 'C:\\a b\\\\', 'C:\\plain\\'], { platform: 'win32', which: which('C:\\npm\\claude.cmd') }).file,
    'C:\\npm\\claude.cmd "C:\\Jo Doe\\\\" "C:\\a b\\\\\\\\" C:\\plain\\',
  );
  for (const bad of ['a"b', '%PATH%', 'x!y', 'a\nb']) {
    assert.throws(() => claudeInvocation([bad], { platform: 'win32', which: which('C:\\npm\\claude.CMD') }), /cmd\.exe/);
  }
});

test('gh aliases are read from %APPDATA%\\GitHub CLI on Windows, like gh itself', () => {
  const { ghConfigDir } = require('../assets/machine/hooks/lib/shell.cjs');
  const appdata = 'C:\\Users\\u\\AppData\\Roaming';
  assert.strictEqual(ghConfigDir({ APPDATA: appdata, HOME: '/h' }, 'win32'), 'C:\\Users\\u\\AppData\\Roaming\\GitHub CLI');
  assert.strictEqual(ghConfigDir({ APPDATA: appdata, HOME: '/h' }, 'linux'), path.join('/h', '.config', 'gh'));
  assert.strictEqual(ghConfigDir({ APPDATA: appdata, XDG_CONFIG_HOME: '/x' }, 'win32'), path.join('/x', 'gh'));
  assert.strictEqual(ghConfigDir({ APPDATA: appdata, GH_CONFIG_DIR: '/g' }, 'win32'), '/g');
});


test('config guard inspects every MultiEdit destination before allowing the call', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'techne-multi-'));
  const guarded = path.join(dir, '.prettierrc');
  const ordinary = path.join(dir, 'index.ts');
  fs.writeFileSync(guarded, '{}');
  fs.writeFileSync(ordinary, '');
  for (const position of [0, 1, 2]) {
    const edits = Array.from({ length: 3 }, () => ({ file_path: ordinary }));
    edits[position] = { file_path: guarded };
    assert.strictEqual(hook('pre:config-guard', { cwd: dir, tool_name: 'MultiEdit', tool_input: { file_path: ordinary, edits } }).code, 2, `protected destination at ${position}`);
  }
  for (const input of [
    { path: ordinary, edits: [{ path: guarded }] },
    { file_path: guarded, edits: [{ old_string: 'a', new_string: 'b' }] },
    { edits: [{ file_path: ordinary }, { path: guarded }] },
  ]) {
    assert.strictEqual(hook('pre:config-guard', { cwd: dir, tool_name: 'MultiEdit', tool_input: input }).code, 2);
  }
  assert.strictEqual(hook('pre:config-guard', { cwd: dir, tool_input: { edits: [{ path: 'new/.prettierrc' }] } }).code, 0);
  assert.strictEqual(hook('pre:config-guard', { tool_input: { edits: [{ path: guarded }] } }, { EXONOUS_ALLOW_CONFIG_EDITS: '1' }).code, 0);
});

test('config guard covers supported config extensions and keeps payload handling neutral', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'techne-forms-'));
  for (const name of ['.prettierrc.json5', '.prettierrc.mts', '.prettierrc.cts', '.stylelintrc.json5', 'prettier.config.mts', 'eslint.config.cts', '.markdownlint-cli2.yaml', '.markdownlint-cli2.jsonc', '.eslintrc.yaml', '.ruff.toml']) {
    fs.writeFileSync(path.join(dir, name), '{}');
    assert.strictEqual(hook('pre:config-guard', { cwd: dir, tool_input: { path: name } }).code, 2, name);
  }
  for (const payload of ['{broken', 'null', '[]', '{}', '{"tool_input":{"file_path":12,"edits":[null,{}]}}']) {
    assert.strictEqual(hook('pre:config-guard', payload).code, 0, payload);
  }
  assert.strictEqual(hook('pre:config-guard', 'x'.repeat(1024 * 1024 + 1)).code, 2);
});

test('stop checks match exact diagnostic paths after normalizing separators and relative segments', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), process.platform === 'win32' ? 'techne-diagnostics-' : 'techne diagnostics '));
  fs.mkdirSync(path.join(dir, 'node_modules', '.bin'), { recursive: true });
  fs.writeFileSync(path.join(dir, 'tsconfig.json'), '{}');
  const output = [
    'src/index.ts(1,1): error TS2304: unrelated nested file',
    './index.ts(1,1): error TS2304: root file',
    'src/../index.ts(2,1): error TS2304: normalized root',
    `${path.join(dir, 'index.ts')}(3,1): error TS2304: absolute root`,
    'src\\other.ts(4,1): error TS2304: windows separators',
    'src/./other.ts(5,1): error TS2304: normalized nested',
  ].join('\n');
  const tsc = path.join(dir, 'node_modules', '.bin', process.platform === 'win32' ? 'tsc.js' : 'tsc');
  fs.writeFileSync(tsc, `#!${process.execPath}\nprocess.stdout.write(${JSON.stringify(output)}); process.exitCode = 2;\n`, { mode: 0o755 });
  if (process.platform === 'win32') fs.writeFileSync(path.join(dir, 'node_modules', '.bin', 'tsc.cmd'), `@"${process.execPath}" "${tsc}" %*\r\n`);
  for (const [index, relative] of ['index.ts', 'src/other.ts'].entries()) {
    const file = path.join(dir, relative);
    fs.mkdirSync(path.dirname(file), { recursive: true });
    fs.writeFileSync(file, 'export const value = 1;');
    const session = `diagnostics-${process.pid}-${index}`;
    hook('post:edit-tracker', { cwd: dir, session_id: session, tool_input: { file_path: file } });
    const other = hook('stop:checks', { cwd: dir, session_id: `${session}-other` });
    assert.strictEqual(other.stderr, '', 'sessions stay isolated');
    const res = hook('stop:checks', { cwd: dir, session_id: session });
    assert.strictEqual(res.code, 0, 'type errors stay advisory');
    assert.doesNotMatch(res.stderr, /unrelated nested file/);
    if (index === 0) {
      for (const message of ['root file', 'normalized root', 'absolute root']) assert.ok(res.stderr.includes(message), message);
      assert.doesNotMatch(res.stderr, /windows separators|normalized nested/);
    } else {
      for (const message of ['windows separators', 'normalized nested']) assert.ok(res.stderr.includes(message), message);
      assert.doesNotMatch(res.stderr, /root file|normalized root|absolute root/);
    }
    assert.strictEqual(hook('stop:checks', { cwd: dir, session_id: session }).stderr, '', 'list is consumed');
  }
});


test('stop checks exclude paths unsafe for Windows command shims', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'techne unsafe path '));
  const file = path.join(dir, 'index.ts');
  fs.writeFileSync(file, 'console.log("tracked");\n');
  const session = `unsafe-path-${process.pid}`;
  assert.strictEqual(hook('post:edit-tracker', { cwd: dir, session_id: session, tool_input: { file_path: file } }).code, 0);
  const res = hook('stop:checks', { cwd: dir, session_id: session });
  assert.strictEqual(res.code, 0);
  if (process.platform === 'win32') assert.strictEqual(res.stderr, '', 'unsafe paths are excluded before invoking command shims');
  else assert.match(res.stderr, /console\.log left in edited files/, 'POSIX permits paths containing spaces');
  assert.strictEqual(hook('stop:checks', { cwd: dir, session_id: session }).stderr, '', 'excluded paths are consumed too');
});

function formatterStub(dir, name, log) {
  const bin = path.join(dir, 'node_modules', '.bin');
  fs.mkdirSync(bin, { recursive: true });
  const script = path.join(bin, process.platform === 'win32' ? `${name}.js` : name);
  const line = `require('fs').appendFileSync(${JSON.stringify(log)}, JSON.stringify({ tool: ${JSON.stringify(name)}, cwd: process.cwd(), args: process.argv.slice(2) }) + '\\n');`;
  fs.writeFileSync(script, `#!${process.execPath}\n${line}\n`, { mode: 0o755 });
  if (process.platform === 'win32') fs.writeFileSync(path.join(bin, `${name}.cmd`), `@"${process.execPath}" "${script}" %*\r\n`);
}

function formatCalls(dir, file, tag) {
  const log = path.join(dir, 'calls.log');
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.writeFileSync(file, 'export const value = 1;\n');
  const session = `format-${tag}-${process.pid}`;
  hook('post:edit-tracker', { cwd: dir, session_id: session, tool_input: { file_path: file } });
  assert.strictEqual(hook('stop:checks', { cwd: dir, session_id: session }).code, 0);
  return fs.existsSync(log) ? fs.readFileSync(log, 'utf8').trim().split('\n').map((l) => JSON.parse(l)) : [];
}

test('stop checks run prettier for every config file name prettier itself searches', () => {
  for (const name of ['.prettierrc.ts', '.prettierrc.mts', '.prettierrc.cts', 'prettier.config.mts', 'prettier.config.cts']) {
    const dir = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'techne-prettier-')));
    fs.writeFileSync(path.join(dir, 'package.json'), '{}');
    fs.writeFileSync(path.join(dir, name), 'export default {};\n');
    formatterStub(dir, 'prettier', path.join(dir, 'calls.log'));
    const file = path.join(dir, 'src', 'a.ts');
    const calls = formatCalls(dir, file, name.replace(/\W/g, ''));
    assert.strictEqual(calls.length, 1, name);
    assert.ok(calls[0].args.includes(file), name);
  }
});

test('stop checks find the formatter config above a nested package.json and use the hoisted binary', () => {
  for (const config of ['biome.json', '.prettierrc']) {
    const dir = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'techne-monorepo-')));
    const tool = config === 'biome.json' ? 'biome' : 'prettier';
    fs.writeFileSync(path.join(dir, 'package.json'), '{"private":true}');
    fs.writeFileSync(path.join(dir, config), '{}');
    formatterStub(dir, tool, path.join(dir, 'calls.log'));
    const pkg = path.join(dir, 'packages', 'a');
    fs.mkdirSync(pkg, { recursive: true });
    fs.writeFileSync(path.join(pkg, 'package.json'), '{"name":"a"}');
    const file = path.join(pkg, 'src', 'a.ts');
    const calls = formatCalls(dir, file, tool);
    assert.strictEqual(calls.length, 1, config);
    assert.strictEqual(calls[0].tool, tool);
    assert.strictEqual(fs.realpathSync(calls[0].cwd), dir);
    assert.ok(calls[0].args.includes(file), config);
  }
});

test('stop checks prefer the nested package formatter config over the repo root one', () => {
  const dir = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'techne-nested-')));
  const log = path.join(dir, 'calls.log');
  fs.writeFileSync(path.join(dir, 'biome.json'), '{}');
  formatterStub(dir, 'biome', log);
  const pkg = path.join(dir, 'packages', 'a');
  fs.mkdirSync(pkg, { recursive: true });
  fs.writeFileSync(path.join(pkg, 'package.json'), '{"name":"a","prettier":{}}');
  formatterStub(pkg, 'prettier', log);
  const calls = formatCalls(dir, path.join(pkg, 'src', 'a.ts'), 'nested');
  assert.deepStrictEqual(calls.map((c) => c.tool), ['prettier']);
  assert.strictEqual(fs.realpathSync(calls[0].cwd), pkg);
});

test('stop checks run no formatter when no config exists', () => {
  const dir = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'techne-noformat-')));
  const log = path.join(dir, 'calls.log');
  fs.writeFileSync(path.join(dir, 'package.json'), '{}');
  formatterStub(dir, 'biome', log);
  formatterStub(dir, 'prettier', log);
  const pkg = path.join(dir, 'packages', 'a');
  fs.mkdirSync(pkg, { recursive: true });
  fs.writeFileSync(path.join(pkg, 'package.json'), '{"name":"a"}');
  assert.deepStrictEqual(formatCalls(dir, path.join(pkg, 'src', 'a.ts'), 'none'), []);
});

test('stop checks never climb above the payload cwd for a formatter config or binary', () => {
  for (const [index, suffix] of ['', path.sep, `${path.sep}.${path.sep}`, `${path.sep}src${path.sep}..`].entries()) {
    const parent = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'techne-bound-')));
    const log = path.join(parent, 'calls.log');
    fs.writeFileSync(path.join(parent, 'biome.json'), '{}');
    formatterStub(parent, 'biome', log);
    const project = path.join(parent, 'project');
    const file = path.join(project, 'src', 'a.ts');
    fs.mkdirSync(path.dirname(file), { recursive: true });
    fs.writeFileSync(path.join(project, 'package.json'), '{}');
    fs.writeFileSync(file, 'export const value = 1;\n');
    const session = `bound-${process.pid}-${index}`;
    hook('post:edit-tracker', { cwd: `${project}${suffix}`, session_id: session, tool_input: { file_path: 'src/a.ts' } });
    assert.strictEqual(hook('stop:checks', { cwd: `${project}${suffix}`, session_id: session }).code, 0);
    assert.strictEqual(fs.existsSync(log), false, `cwd form ${JSON.stringify(suffix)}`);
  }
});

test('stop checks run a nested package formatter from the binary hoisted at the repo root', () => {
  const dir = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'techne-hoisted-')));
  fs.writeFileSync(path.join(dir, 'package.json'), '{"private":true}');
  formatterStub(dir, 'prettier', path.join(dir, 'calls.log'));
  const pkg = path.join(dir, 'packages', 'a');
  fs.mkdirSync(pkg, { recursive: true });
  fs.writeFileSync(path.join(pkg, 'package.json'), '{"name":"a"}');
  fs.writeFileSync(path.join(pkg, '.prettierrc'), '{}');
  const file = path.join(pkg, 'src', 'a.ts');
  const calls = formatCalls(dir, file, 'hoisted');
  assert.deepStrictEqual(calls.map((c) => c.tool), ['prettier']);
  assert.strictEqual(fs.realpathSync(calls[0].cwd), pkg);
  assert.ok(calls[0].args.includes(file));
});
