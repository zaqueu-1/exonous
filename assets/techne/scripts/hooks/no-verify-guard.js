// PreToolUse(Bash): refuse git invocations that would skip the repository's git hooks.
// Reads literal text only: commands built at runtime (variables, $(...) output, base64, scripts written to disk) are out of scope.
'use strict';

const { lex } = require('./lib/shell');

const HOOK_RUNNING = new Set(['commit', 'push', 'merge', 'pull', 'cherry-pick', 'revert', 'rebase', 'am']);
// Subcommands that never run hooks, so a command-supplied hooksPath or include is harmless there.
const READ_ONLY = new Set(['status', 'log', 'diff', 'show', 'rev-parse', 'ls-files', 'grep', 'blame', 'describe', 'version', 'help', 'config']);
const IGNORES_ALIAS = new Set(['diff', 'log', 'status']);
const SHELLS = new Set(['sh', 'bash', 'dash', 'zsh', 'ksh', 'fish', 'csh', 'tcsh', 'su']);
const KEYWORDS = new Set(['if', 'then', 'else', 'elif', 'do', 'while', 'until', '!', '{', '}', 'coproc']);
const EXPORTERS = new Set(['export', 'declare', 'typeset', 'readonly', 'local']);
const AWKS = new Set(['awk', 'gawk', 'mawk', 'nawk']);
const GIT_GLOBALS_WITH_VALUE = new Set(['-C', '--work-tree', '--git-dir', '--namespace', '--super-prefix', '--exec-path']);
const ENV_WITH_VALUE = new Set(['-u', '-C', '-P', '-a', '--unset', '--chdir', '--argv0']);
const ASSIGNMENT = /^([A-Za-z_][A-Za-z0-9_]*)=(.*)$/s;
const NO_VERIFY = '--no-verify';
const MAX_DEPTH = 4;
const MAX_SPLIT_STRINGS = 8;
const MAX_BRACE_WORDS = 64;
// Work units (about one per byte read); past this the guard refuses rather than outlive the 5 s hook timeout.
const WORK_BUDGET = 1024 * 1024;
// Re-inspecting nested text costs several times a plain byte, so it is charged at this weight.
const NESTED_WEIGHT = 8;

// Commands that run their operand as a command, with the options that take the next word as value.
const WRAPPERS = {
  sudo: ['-u', '-g', '-h', '-p', '-C', '-D', '-r', '-t', '-U', '-R', '--user', '--group', '--host', '--prompt', '--close-from', '--chdir', '--role', '--type', '--other-user', '--chroot'],
  doas: ['-u', '-C'],
  nice: ['-n', '--adjustment'],
  nohup: [],
  command: [],
  exec: ['-a'],
  builtin: [],
  time: ['-o', '-f', '--output', '--format'],
  timeout: ['-s', '-k', '--signal', '--kill-after'],
  stdbuf: ['-i', '-o', '-e', '--input', '--output', '--error'],
  setsid: [],
  ionice: ['-c', '-n', '-p', '-P', '-u', '--class', '--classdata', '--pid', '--pgid', '--uid'],
  xargs: ['-I', '-n', '-P', '-L', '-s', '-d', '-E', '-a', '--max-args', '--max-procs', '--max-lines', '--max-chars', '--delimiter', '--eof', '--arg-file', '--process-slot-var'],
  caffeinate: ['-t', '-w'],
  arch: ['-arch'],
};
// Interpreters: short-flag letters and long flags that carry inline code.
const INTERPRETERS = {
  node: { letters: 'ep', long: ['--eval', '--print'] },
  nodejs: { letters: 'ep', long: ['--eval', '--print'] },
  bun: { letters: 'ep', long: ['--eval', '--print'] },
  python: { letters: 'c', long: [], modules: true },
  pypy: { letters: 'c', long: [], modules: true },
  perl: { letters: 'eE', long: [] },
  ruby: { letters: 'e', long: [] },
  php: { letters: 'r', long: [] },
  lua: { letters: 'e', long: [] },
  luajit: { letters: 'e', long: [] },
  osascript: { letters: 'e', long: [] },
};

// Long options that consume the next word, per subcommand (values are data, not flags).
const LONG_WITH_VALUE = {
  commit: ['--message', '--file', '--reuse-message', '--reedit-message', '--template', '--author', '--date', '--cleanup', '--fixup', '--squash', '--trailer', '--pathspec-from-file'],
  merge: ['--message', '--file', '--strategy', '--strategy-option', '--into-name'],
  pull: ['--strategy', '--strategy-option', '--depth', '--deepen', '--shallow-since', '--shallow-exclude', '--upload-pack', '--server-option', '--negotiation-tip', '--jobs'],
  push: ['--push-option', '--repo', '--receive-pack', '--exec'],
  rebase: ['--exec', '--strategy', '--strategy-option', '--onto'],
  'cherry-pick': ['--mainline', '--strategy', '--strategy-option'],
  revert: ['--mainline', '--strategy', '--strategy-option', '--cleanup'],
  am: ['--patch-format', '--directory', '--exclude', '--include', '--resolvemsg'],
};
// Short options whose value is the rest of the cluster or the next word.
const SHORT_WITH_VALUE = {
  commit: 'mFCct',
  merge: 'mFsX',
  pull: 'sXoj',
  push: 'o',
  rebase: 'xsX',
  'cherry-pick': 'msX',
  revert: 'mX',
  am: 'pC',
};
const SHORT_OPTIONAL_VALUE = { commit: 'uS', merge: 'S', pull: 'S', rebase: 'S', 'cherry-pick': 'S', revert: 'S', am: 'S' };

class Refusal extends Error {}

const isNoVerify = (word) => word.length >= 9 && NO_VERIFY.startsWith(word);
// core.hooksPath directly, or a config include that could set it.
const isRedirectKey = (key) => /^(core\.hookspath|include\.path|includeif\..*\.path)$/.test(key.trim().toLowerCase());
const baseName = (word) => (word || '').replace(/\\/g, '/').split('/').pop().toLowerCase();
const isGit = (word) => {
  const name = baseName(word);
  return name === 'git' || name === 'git.exe';
};
const keyOf = (setting) => setting.split('=')[0].trim().toLowerCase();
const stripVersion = (name) => {
  let end = name.length;
  while (end > 0 && /[0-9.]/.test(name[end - 1])) end--;
  return name.slice(0, end);
};

function makeBudget() {
  let left = WORK_BUDGET;
  return (units) => {
    left -= units;
    if (left < 0) throw new Refusal('Command too large or repetitive to inspect within the hook time limit; split it.');
  };
}

const parsedParameters = new Map();
function parameterKeys(value, spend) {
  if (!parsedParameters.has(value)) {
    spend(value.length);
    const keys = new Set(lex(value).flatMap((segment) => segment.words.map(keyOf)));
    parsedParameters.set(value, { keys, redirect: [...keys].some(isRedirectKey) });
  }
  return parsedParameters.get(value);
}

// Config keys an env map hands git: GIT_CONFIG_KEY_n and GIT_CONFIG_PARAMETERS.
function summarize(vars, spend) {
  const keys = new Set();
  let params = { keys: new Set(), redirect: false };
  for (const [name, value] of vars) {
    if (/^GIT_CONFIG_KEY_\d+$/.test(name)) keys.add(keyOf(value));
    else if (name === 'GIT_CONFIG_PARAMETERS') params = parameterKeys(value, spend);
  }
  return { redirect: params.redirect || [...keys].some(isRedirectKey), has: (key) => params.keys.has(key) || keys.has(key) };
}

// Git config keys from shell variables, updated per assignment so a long command stays linear.
function makeScope(spend) {
  const keyByName = new Map();
  const keyCount = new Map();
  let redirects = 0;
  let params = { keys: new Set(), redirect: false };
  const count = (key, delta) => {
    keyCount.set(key, (keyCount.get(key) || 0) + delta);
    if (isRedirectKey(key)) redirects += delta;
  };
  const shared = { redirect: false, has: (key) => params.keys.has(key) || keyCount.get(key) > 0 };
  const refresh = () => {
    shared.redirect = params.redirect || redirects > 0;
  };
  return {
    set(name, value) {
      if (/^GIT_CONFIG_KEY_\d+$/.test(name)) {
        if (keyByName.has(name)) count(keyByName.get(name), -1);
        const key = keyOf(value);
        keyByName.set(name, key);
        count(key, 1);
      } else if (name === 'GIT_CONFIG_PARAMETERS') {
        params = parameterKeys(value, spend);
      } else return;
      refresh();
    },
    view(assigned) {
      if (!assigned.size) return shared;
      const own = summarize(assigned, spend);
      return { redirect: shared.redirect || own.redirect, has: (key) => shared.has(key) || own.has(key) };
    },
  };
}

function splitEnvPayload(payload) {
  const segments = payload.includes('\\') ? [] : lex(payload);
  if (segments.length !== 1) throw new Refusal('env -S payload uses escapes the guard cannot read; run the command directly.');
  return segments[0].words;
}

// Strips wrappers (env, sudo, timeout, …) and prefix assignments into `assigned`; returns the real command words.
function unwrap(input, assigned, spend) {
  let words = input;
  let splits = 0;
  let i = 0;
  const take = () => {
    while (i < words.length) {
      const m = words[i].match(ASSIGNMENT);
      if (m) assigned.set(m[1], m[2]);
      else if (words[i] === 'function') i++;
      else if (!KEYWORDS.has(words[i])) break;
      i++;
    }
  };
  take();
  for (;;) {
    const cmd = baseName(words[i]);
    if (cmd === 'env') {
      i++;
      while (i < words.length && (words[i].startsWith('-') || ASSIGNMENT.test(words[i]))) {
        const word = words[i];
        const split = word.match(/^(?:-S(.*)|--split-string(?:=(.*))?)$/s);
        if (split) {
          if (++splits > MAX_SPLIT_STRINGS) throw new Refusal('Too many env -S payloads to inspect; run the command directly.');
          spend(words.length);
          const separate = word === '-S' || word === '--split-string';
          const payload = separate ? words[i + 1] || '' : split[1] ?? split[2];
          words = [...words.slice(0, i), ...splitEnvPayload(payload), ...words.slice(i + (separate ? 2 : 1))];
          continue;
        }
        if (ENV_WITH_VALUE.has(word)) i++;
        else if (!word.startsWith('-')) {
          const m = word.match(ASSIGNMENT);
          assigned.set(m[1], m[2]);
        }
        i++;
      }
    } else if (cmd === 'npx' || (cmd === 'npm' && (words[i + 1] === 'exec' || words[i + 1] === 'x'))) {
      i += cmd === 'npx' ? 1 : 2;
      while (i < words.length && words[i].startsWith('-')) {
        const word = words[i];
        if (word === '--') {
          i++;
          break;
        }
        if (word === '-c' || word === '--call') return i + 1 < words.length ? ['sh', '-c', words[i + 1]] : [];
        if (word.startsWith('--call=')) return ['sh', '-c', word.slice('--call='.length)];
        if (word === '-p' || word === '--package') i++;
        i++;
      }
    } else if (Object.hasOwn(WRAPPERS, cmd)) {
      const withValue = WRAPPERS[cmd];
      let loginShell = false;
      i++;
      while (i < words.length && words[i].startsWith('-')) {
        const word = words[i];
        if (word === '--') {
          i++;
          break;
        }
        if (cmd === 'command' && /^-p?[vV][pvV]*$/.test(word)) return [];
        if (cmd === 'sudo' && !withValue.includes(word) && /^(-[A-Za-z]*[si][A-Za-z]*|--shell|--login)$/.test(word)) loginShell = true;
        if (withValue.includes(word)) i++;
        i++;
      }
      if (cmd === 'timeout') i++;
      if (loginShell) return i < words.length ? ['sh', '-c', words.slice(i).join(' ')] : [];
    } else break;
    take();
  }
  return words.slice(i);
}

// Returns { key, value } when `git config` would write a key, else null.
function configWrite(rest) {
  const positional = [];
  for (const word of rest) {
    if (word === '--unset' || word === '--unset-all' || word === '--get' || word === '--get-all' || word === 'unset' || word === 'get') return null;
    if (!word.startsWith('-')) positional.push(word);
  }
  if (positional[0] === 'set') positional.shift();
  if (!positional.length) return null;
  const [key, inline] = positional[0].split(/=(.*)/s);
  const value = inline ?? positional[1];
  return value === undefined ? null : { key, value };
}

function checkConfig(rest, config, scanNested) {
  const write = configWrite(rest);
  if (!write) return null;
  if (isRedirectKey(write.key)) return 'Setting core.hooksPath or a config include is not allowed: it can disable the repository git hooks.';
  if (!/^alias\./i.test(write.key.trim())) return null;
  if (write.value.startsWith('!')) {
    scanNested(write.value.slice(1));
    return null;
  }
  const [segment] = lex(write.value);
  return segment ? checkGit(['git', ...segment.words], config, scanNested) : null;
}

function checkGit(args, config, scanNested) {
  let i = 1;
  const keys = [];
  while (i < args.length && args[i].startsWith('-')) {
    const arg = args[i];
    if (arg === '-c' || arg === '--config-env') {
      keys.push(keyOf(args[i + 1] || ''));
      i += 2;
    } else if (arg.startsWith('-c')) {
      keys.push(keyOf(arg.slice(2)));
      i++;
    } else if (arg.startsWith('--config-env=')) {
      keys.push(keyOf(arg.slice('--config-env='.length)));
      i++;
    } else if (GIT_GLOBALS_WITH_VALUE.has(arg)) {
      i += 2;
    } else {
      i++;
    }
  }
  const sub = args[i];
  const rest = args.slice(i + 1);
  if (sub === undefined) return null;

  if (sub === 'config') return checkConfig(rest, config, scanNested);
  if (!READ_ONLY.has(sub) && (config.redirect || keys.some(isRedirectKey))) {
    return `Overriding core.hooksPath or including config on git ${sub} is not allowed: git hooks must run.`;
  }
  if (!HOOK_RUNNING.has(sub)) {
    const alias = `alias.${sub.toLowerCase()}`;
    const isAlias = (key) => key === alias || key === `${alias}.command`;
    const aliased = !IGNORES_ALIAS.has(sub) && (keys.some(isAlias) || config.has(alias) || config.has(`${alias}.command`));
    return aliased ? `git ${sub} is a command-supplied alias: run the underlying git command so its flags can be checked.` : null;
  }

  const longValue = new Set(LONG_WITH_VALUE[sub]);
  const shortValue = SHORT_WITH_VALUE[sub] || '';
  const shortOptional = SHORT_OPTIONAL_VALUE[sub] || '';
  for (let j = 0; j < rest.length; j++) {
    const word = rest[j];
    if (word === '--') break;
    if (word.startsWith('--')) {
      const [name, inline] = word.split(/=(.*)/s);
      if (isNoVerify(name)) return `git ${sub} ${NO_VERIFY} is not allowed: fix what the hook reports instead of skipping it.`;
      if (longValue.has(name) && inline === undefined) {
        if (sub === 'rebase' && name === '--exec' && rest[j + 1]) scanNested(rest[j + 1]);
        j++;
      } else if (sub === 'rebase' && name === '--exec' && inline) {
        scanNested(inline);
      }
      continue;
    }
    if (!/^-[A-Za-z]/.test(word)) continue;
    for (let k = 1; k < word.length; k++) {
      const flag = word[k];
      if (flag === 'n' && sub === 'commit') return 'git commit -n skips the commit hooks and is not allowed.';
      if (shortOptional.includes(flag)) break;
      if (shortValue.includes(flag)) {
        const value = k + 1 < word.length ? word.slice(k + 1) : rest[++j];
        if (sub === 'rebase' && flag === 'x' && value) scanNested(value);
        break;
      }
    }
  }
  return null;
}

const unescapePrintf = (text) => text.replace(/\\([nt\\])/g, (_, c) => (c === 'n' ? '\n' : c === 't' ? '\t' : '\\'));

function printfOutput(args, spend) {
  while (args[0] && args[0].startsWith('-') && args[0] !== '-') args.shift();
  const format = args.shift() ?? '';
  let out = '';
  for (;;) {
    let consumed = false;
    const chunk = format.replace(/%(%|[^%a-zA-Z]*[a-zA-Z])/g, (_, spec) => {
      if (spec === '%') return '%';
      consumed = true;
      return args.shift() ?? '';
    });
    spend(chunk.length);
    out += chunk;
    if (!consumed || !args.length) break;
  }
  return unescapePrintf(out);
}

// What echo, printf or cat-with-heredoc would write: the input a later `| sh` reads.
function printed(segment, spend) {
  const words = [...segment.words];
  while (KEYWORDS.has(words[0])) words.shift();
  const cmd = baseName(words.shift());
  if (cmd === 'cat') return segment.heredocs.join('\n');
  if (cmd === 'printf') return printfOutput(words, spend);
  if (cmd !== 'echo') return '';
  let newline = true;
  while (words[0] && /^-[neE]+$/.test(words[0])) {
    if (words.shift().includes('n')) newline = false;
  }
  return words.join(' ') + (newline ? '\n' : '');
}

// Tokenises interpreter source and checks every git invocation found in it.
function scanCode(code, config, scanNested, spend) {
  spend(code.length);
  for (const line of code.split('\n')) {
    const tokens = line.split(/[\s'"`()[\],;{}]+/).filter(Boolean);
    for (let idx = 0; idx < tokens.length; idx++) {
      if (!isGit(tokens[idx])) continue;
      spend(tokens.length - idx);
      const reason = checkGit(tokens.slice(idx), config, scanNested);
      if (reason) return reason;
    }
  }
  return null;
}

// Inline code given to an interpreter through a code flag, clustered (-le) or attached (-e'…', --eval=…).
function inlineCode(words, spec) {
  const codes = [];
  for (let j = 1; j < words.length; j++) {
    const word = words[j];
    const long = spec.long.find((flag) => word === flag || word.startsWith(`${flag}=`));
    if (long) {
      codes.push(word === long ? words[++j] ?? '' : word.slice(long.length + 1));
      continue;
    }
    if (!/^-[A-Za-z]/.test(word)) continue;
    if (/^-[A-Za-z]+$/.test(word) && spec.letters.includes(word.at(-1))) {
      codes.push(words[++j] ?? '');
      continue;
    }
    for (let k = 1; k < word.length && /[A-Za-z]/.test(word[k]); k++) {
      if (!spec.letters.includes(word[k])) continue;
      codes.push(k + 1 < word.length ? word.slice(k + 1) : words[++j] ?? '');
      break;
    }
  }
  return codes;
}

function awkProgram(words) {
  for (let j = 1; j < words.length; j++) {
    const word = words[j];
    if (word === '-f' || word.startsWith('--file')) return null;
    if (word === '-v' || word === '-F') j++;
    else if (!word.startsWith('-')) return word;
  }
  return null;
}

function splitTopCommas(text) {
  const parts = [];
  let depth = 0;
  let start = 0;
  for (let k = 0; k < text.length; k++) {
    if (text[k] === '{') depth++;
    else if (text[k] === '}') depth--;
    else if (text[k] === ',' && depth === 0) {
      parts.push(text.slice(start, k));
      start = k + 1;
    }
  }
  parts.push(text.slice(start));
  return parts;
}

// Brace groups holding a comma: each one at least doubles the expansion.
function commaGroups(word) {
  const open = [];
  let groups = 0;
  for (let k = 0; k < word.length; k++) {
    if (word[k] === '{' && word[k - 1] !== '$') open.push(false);
    else if (word[k] === '}' && open.length) groups += open.pop() ? 1 : 0;
    else if (word[k] === ',' && open.length) open[open.length - 1] = true;
  }
  return groups;
}

// Bash brace expansion ({a,b}); null when it would produce more than MAX_BRACE_WORDS words.
function expandBraces(word, spend) {
  let depth = 0;
  let open = -1;
  for (let k = 0; k < word.length; k++) {
    if (word[k] === '{' && word[k - 1] !== '$') {
      if (depth++ === 0) open = k;
    } else if (word[k] === '}' && depth > 0 && --depth === 0) {
      const parts = splitTopCommas(word.slice(open + 1, k));
      if (parts.length < 2) continue;
      const out = [];
      for (const part of parts) {
        spend(word.length);
        const expanded = expandBraces(word.slice(0, open) + part + word.slice(k + 1), spend);
        if (!expanded || out.push(...expanded) > MAX_BRACE_WORDS) return null;
      }
      return out;
    }
  }
  return [word];
}

// Expands words whose `{` was unquoted; words too large to expand are kept as written and recorded in `unread`.
function expandWords(segment, spend, unread) {
  const bare = new Set(segment.braceWords);
  return segment.words.flatMap((word, index) => {
    if (!bare.has(index)) return [word];
    const groups = commaGroups(word);
    if (!groups) return [word];
    const expanded = 2 ** groups > MAX_BRACE_WORDS ? null : expandBraces(word, spend);
    if (expanded) return expanded;
    unread.add(word);
    return [word];
  });
}

function inspect(command, depth, spend) {
  if (depth > MAX_DEPTH) throw new Refusal('Command nests shells or eval deeper than the guard reads; run the inner command directly.');
  if (depth > 0) spend(command.length * NESTED_WEIGHT);
  const scope = makeScope(spend);
  const nestedReasons = [];
  const scanNested = (script) => {
    const reason = inspect(script, depth + 1, spend);
    if (reason) nestedReasons.push(reason);
  };
  const segments = lex(command);
  let written = '';
  let writtenUpTo = 0;
  const stdinOf = (index) => {
    if (!segments[index].piped) return '';
    for (; writtenUpTo < index; writtenUpTo++) written += printed(segments[writtenUpTo], spend);
    return written;
  };

  const checkCommand = (words, assigned, index, level = 0) => {
    const segment = segments[index];
    const config = scope.view(assigned);
    const cmd = baseName(words[0]);
    if (isGit(words[0])) return checkGit(words, config, scanNested);
    if (cmd === 'find') {
      if (level >= MAX_DEPTH) throw new Refusal('find -exec nests deeper than the guard reads; run the inner command directly.');
      for (let j = 1; j < words.length; j++) {
        if (!/^-(exec|execdir|ok|okdir)$/.test(words[j])) continue;
        let end = j + 1;
        while (end < words.length && words[end] !== ';' && words[end] !== '+') end++;
        spend(end - j);
        const inner = new Map(assigned);
        const innerWords = unwrap(words.slice(j + 1, end), inner, spend);
        const reason = innerWords.length ? checkCommand(innerWords, inner, index, level + 1) : null;
        if (reason) return reason;
        j = end;
      }
      return null;
    }
    if (SHELLS.has(cmd)) {
      const flagIndex = words.findIndex((w, idx) => idx > 0 && /^-[a-zA-Z]*c[a-zA-Z]*$/.test(w));
      const scriptIndex = words[flagIndex + 1] === '--' ? flagIndex + 2 : flagIndex + 1;
      if (flagIndex !== -1 && words[scriptIndex]) {
        scanNested(words[scriptIndex]);
        return null;
      }
      segment.heredocs.forEach(scanNested);
      const readsStdin = words.slice(1).some((w) => /^-[a-zA-Z]*s[a-zA-Z]*$/.test(w)) || !words.slice(1).some((w) => !w.startsWith('-'));
      if (readsStdin) scanNested(stdinOf(index));
      return null;
    }
    if (cmd === 'eval') {
      scanNested(words.slice(1).join(' '));
      return null;
    }
    if (AWKS.has(cmd)) {
      const program = awkProgram(words);
      return program ? scanCode(program, config, scanNested, spend) : null;
    }
    if (cmd === 'deno') {
      const code = words[1] === 'eval' ? words.slice(2).find((w) => !w.startsWith('-')) : null;
      return code ? scanCode(code, config, scanNested, spend) : null;
    }
    const spec = INTERPRETERS[stripVersion(cmd)];
    if (!spec) return null;
    const codes = inlineCode(words, spec);
    if (codes.length) {
      for (const code of codes) {
        const reason = scanCode(code, config, scanNested, spend);
        if (reason) return reason;
      }
      return null;
    }
    const hasScript = words.slice(1).some((w) => w !== '' && !w.startsWith('-'));
    const readsStdin = !hasScript || words.includes('-') || (spec.modules && words.includes('-m'));
    if (!readsStdin) return null;
    return scanCode(segment.heredocs.join('\n'), config, scanNested, spend) || scanCode(stdinOf(index), config, scanNested, spend);
  };

  for (let index = 0; index < segments.length; index++) {
    const assigned = new Map();
    const unread = new Set();
    const words = unwrap(expandWords(segments[index], spend, unread), assigned, spend);
    if (unread.size && (unread.has(words[0]) || (isGit(words[0]) && words.some((w) => unread.has(w))))) {
      throw new Refusal('Brace expansion in a git command is too large to inspect; write the words out.');
    }
    if (!words.length) {
      for (const [k, v] of assigned) scope.set(k, v);
      continue;
    }
    if (EXPORTERS.has(baseName(words[0]))) {
      for (const word of words.slice(1)) {
        const m = word.match(ASSIGNMENT);
        if (m) scope.set(m[1], m[2]);
      }
      continue;
    }
    const reason = checkCommand(words, assigned, index);
    if (reason) return reason;
    if (nestedReasons.length) return nestedReasons[0];
  }
  return nestedReasons[0] || null;
}

module.exports = function noVerifyGuard(payload, { truncated }) {
  if (truncated) return { block: 'Hook payload too large to inspect; refusing the command. Split it into smaller commands.' };
  const command = payload?.tool_input?.command;
  if (typeof command !== 'string') return null;
  try {
    const reason = inspect(command, 0, makeBudget());
    return reason ? { block: reason } : null;
  } catch (err) {
    if (err instanceof Refusal) return { block: err.message };
    if (err && err.code === 'ETOODEEP') return { block: 'Command nests $(...) or backticks deeper than the guard reads; flatten it.' };
    throw err;
  }
};

module.exports.inspect = (command) => inspect(command, 0, makeBudget());
