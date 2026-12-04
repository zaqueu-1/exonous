// Minimal POSIX-shell lexer for hook guards. It does not evaluate anything; it answers
// "which simple commands would run, with which words" well enough to spot flags.
// Output: flat list of { words: string[], heredocs: string[], piped: boolean, braceWords: number[] } — one per
// simple command, including commands inside $(...), backticks and ( ... ) subshells; piped = stdin is a pipe;
// braceWords = indexes of words holding an unquoted `{` (the only ones bash brace-expands).
// Nesting past maxDepth throws (code ETOODEEP) so callers can refuse instead of skipping unread text.
'use strict';

const SEPARATORS = new Set([';', '&', '|']);
const WORD_BREAK = /[\s;&|<>()]/;

function lex(src, maxDepth = 8) {
  const out = [];
  scan(src, 0, null, out, maxDepth);
  return out;
}

function scan(src, start, closer, out, depth) {
  const newSegment = () => ({ words: [], heredocs: [], piped: false, braceWords: [] });
  let segment = newSegment();
  let word = null;
  let bareBrace = false;
  let skipNext = false;
  let hereString = false;
  let pending = [];
  let i = start;

  const endWord = () => {
    if (word === null) return;
    if (hereString) {
      hereString = false;
      segment.heredocs.push(word);
    } else if (skipNext) skipNext = false;
    else {
      if (bareBrace) segment.braceWords.push(segment.words.length);
      segment.words.push(word);
    }
    word = null;
    bareBrace = false;
  };
  const endSegment = () => {
    endWord();
    if (segment.words.length || segment.heredocs.length) out.push(segment);
    segment = newSegment();
  };
  const descend = (text, from, close) => {
    if (depth <= 0) throw Object.assign(new Error('shell nesting is deeper than the lexer reads'), { code: 'ETOODEEP' });
    return scan(text, from, close, out, depth - 1);
  };
  const nested = (from, close) => descend(src, from, close);
  // An unquoted heredoc delimiter means $(...) and backticks in the body still run.
  const substitutions = (text) => {
    for (let k = 0; k < text.length; ) {
      if (text[k] === '\\') k += 2;
      else if (text[k] === '$' && text[k + 1] === '(' && text[k + 2] !== '(') k = descend(text, k + 2, ')');
      else if (text[k] === '`') k = descend(text, k + 1, '`');
      else k++;
    }
  };
  const readBodies = (from) => {
    let pos = from;
    for (const doc of pending) {
      const lines = [];
      while (pos < src.length) {
        const nl = src.indexOf('\n', pos);
        const line = src.slice(pos, nl === -1 ? src.length : nl);
        pos = nl === -1 ? src.length : nl + 1;
        if ((doc.strip ? line.replace(/^\t+/, '') : line) === doc.delim) break;
        lines.push(line);
      }
      const body = lines.join('\n');
      if (!doc.quoted) substitutions(body);
      doc.segment.heredocs.push(body);
    }
    pending = [];
    return pos;
  };

  while (i < src.length) {
    const c = src[i];

    if (closer && c === closer && closer !== '`') {
      endSegment();
      return i + 1;
    }
    if (closer === '`' && c === '`') {
      endSegment();
      return i + 1;
    }
    if (c === '\n') {
      endSegment();
      i = pending.length ? readBodies(i + 1) : i + 1;
      continue;
    }
    if (c === ' ' || c === '\t' || c === '\r') {
      endWord();
      i++;
      continue;
    }
    if (SEPARATORS.has(c)) {
      endSegment();
      const pipe = c === '|' && src[i + 1] !== '|' && src[i - 1] !== '|';
      segment.piped = pipe;
      i += pipe && src[i + 1] === '&' ? 2 : 1;
      continue;
    }
    if (c === ')' && closer !== ')') {
      endSegment();
      i++;
      continue;
    }
    if (c === '(' && word !== null && src[i + 1] === ')') {
      endSegment();
      i += 2;
      continue;
    }
    if (c === '#' && word === null) {
      while (i < src.length && src[i] !== '\n') i++;
      continue;
    }
    if (c === '(' && word === null) {
      endSegment();
      i = nested(i + 1, ')');
      continue;
    }
    if (c === '<' || c === '>') {
      if (word !== null && /^\d+$/.test(word)) {
        word = null;
        bareBrace = false;
      }
      else endWord();
      if (src.startsWith('<<<', i)) {
        hereString = true;
        i += 3;
        continue;
      }
      if (c === '<' && src[i + 1] === '<') {
        i += 2;
        const strip = src[i] === '-';
        if (strip) i++;
        while (src[i] === ' ' || src[i] === '\t') i++;
        const delim = readDelimiter(src, i);
        i = delim.end;
        pending.push({ delim: delim.text, quoted: delim.quoted, strip, segment });
        continue;
      }
      i++;
      while (src[i] === '>' || src[i] === '&' || src[i] === '|') i++;
      if (/\d/.test(src[i] || '')) {
        while (/\d/.test(src[i] || '')) i++;
        if (src[i] === '-') i++;
        continue;
      }
      skipNext = true;
      continue;
    }
    if (c === '\\') {
      if (src[i + 1] !== '\n') word = (word ?? '') + (src[i + 1] ?? '');
      i += 2;
      continue;
    }
    if (c === "'") {
      const end = src.indexOf("'", i + 1);
      const stop = end === -1 ? src.length : end;
      word = (word ?? '') + src.slice(i + 1, stop);
      i = stop + 1;
      continue;
    }
    if (c === '$' && src[i + 1] === "'") {
      let j = i + 2;
      while (j < src.length && src[j] !== "'") j += src[j] === '\\' ? 2 : 1;
      word = (word ?? '') + decodeAnsiC(src.slice(i + 2, Math.min(j, src.length)));
      i = j + 1;
      continue;
    }
    if (c === '$' && src[i + 1] === '"') {
      i++;
      continue;
    }
    if (c === '"') {
      word = word ?? '';
      i++;
      while (i < src.length && src[i] !== '"') {
        if (src[i] === '\\' && '"\\$`\n'.includes(src[i + 1])) {
          if (src[i + 1] !== '\n') word += src[i + 1];
          i += 2;
        } else if (src[i] === '$' && src[i + 1] === '(' && src[i + 2] !== '(') {
          i = nested(i + 2, ')');
        } else if (src[i] === '`') {
          i = nested(i + 1, '`');
        } else {
          word += src[i++];
        }
      }
      i++;
      continue;
    }
    if (c === '$' && src[i + 1] === '(') {
      if (src[i + 2] === '(') {
        i = skipTo(src, i + 3, '))');
      } else {
        word = word ?? '';
        i = nested(i + 2, ')');
      }
      continue;
    }
    if (c === '`') {
      word = word ?? '';
      i = nested(i + 1, '`');
      continue;
    }
    if (c === '{') bareBrace = true;
    word = (word ?? '') + c;
    i++;
  }
  endSegment();
  return src.length;
}

const SIMPLE_ESCAPES = { n: '\n', t: '\t', r: '\r', a: '\x07', b: '\b', e: '\x1b', E: '\x1b', f: '\f', v: '\v' };

// Decodes the escapes bash expands inside $'...'.
function decodeAnsiC(raw) {
  return raw.replace(/\\(x[0-9A-Fa-f]{1,2}|u[0-9A-Fa-f]{1,4}|U[0-9A-Fa-f]{1,8}|[0-7]{1,3}|c.|.)/gs, (_, esc) => {
    const kind = esc[0];
    if (kind === 'x') return String.fromCharCode(parseInt(esc.slice(1), 16));
    if (kind === 'u' || kind === 'U') return String.fromCodePoint(Math.min(parseInt(esc.slice(1), 16), 0x10ffff));
    if (/[0-7]/.test(kind)) return String.fromCharCode(parseInt(esc, 8) & 0xff);
    if (kind === 'c' && esc.length > 1) return String.fromCharCode(esc.charCodeAt(1) & 0x1f);
    return SIMPLE_ESCAPES[esc] ?? esc;
  });
}

function readDelimiter(src, i) {
  let text = '';
  let quoted = false;
  while (i < src.length && !WORD_BREAK.test(src[i])) {
    const c = src[i];
    if (c === "'" || c === '"') {
      quoted = true;
      const end = src.indexOf(c, i + 1);
      const stop = end === -1 ? src.length : end;
      text += src.slice(i + 1, stop);
      i = stop + 1;
    } else if (c === '\\') {
      quoted = true;
      text += src[i + 1] ?? '';
      i += 2;
    } else {
      text += c;
      i++;
    }
  }
  return { text, quoted, end: i };
}

function skipTo(src, from, token) {
  const at = src.indexOf(token, from);
  return at === -1 ? src.length : at + token.length;
}

module.exports = { lex };
