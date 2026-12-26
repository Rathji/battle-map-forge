// A reader for the YAML that js-yaml writes: block maps and lists, plain and quoted scalars, folded and literal blocks, empty flow collections.
// It is a build tool for tools/build-srd.mjs, and no general YAML parser.
export function parseYaml(text) {
  const lines = text.replace(/\r\n/g, '\n').split('\n');
  let i = 0;
  const indentOf = s => s.length - s.trimStart().length;
  const blank = s => s.trim() === '' || s.trimStart().startsWith('#') && !s.trimStart().startsWith('#x');
  const skip = () => { while (i < lines.length && lines[i].trim() === '') i++; };

  function scalar(s) {
    if (s === '' || s === '~' || s === 'null') return null;
    if (s === 'true') return true;
    if (s === 'false') return false;
    if (s === '{}') return {};
    if (s === '[]') return [];
    if (/^-?(0|[1-9]\d*)(\.\d+)?([eE][-+]?\d+)?$/.test(s)) return Number(s);
    if (s[0] === '[' && s[s.length - 1] === ']') return s.slice(1, -1).split(',').map(x => scalar(x.trim()));
    return s;
  }
  /* A quoted scalar may run over several lines. A line break inside it reads as one space, and an empty line as a line break. */
  function quoted(first, baseIndent) {
    const q = first[0];
    let buf = first.slice(1), out = '';
    for (;;) {
      let k = 0, closed = false;
      while (k < buf.length) {
        const c = buf[k];
        if (q === "'") {
          if (c === "'") { if (buf[k + 1] === "'") { out += "'"; k += 2; continue; } closed = true; k++; break; }
          out += c; k++;
        } else {
          if (c === '\\') {
            const n = buf[k + 1];
            if (n === undefined) { k++; break; } // a backslash at the end of the line joins the next line with no space
            if (n === 'n') out += '\n'; else if (n === 't') out += '\t'; else if (n === 'r') out += '\r'; else if (n === '"') out += '"'; else if (n === '\\') out += '\\'; else if (n === '/') out += '/';
            else if (n === ' ') out += ' '; else if (n === '_') out += '\u00a0'; else if (n === 'N') out += '\u0085'; else if (n === 'e') out += '\u001b'; else if (n === '0') out += '\0';
            else if (n === 'x') { out += String.fromCharCode(parseInt(buf.slice(k + 2, k + 4), 16)); k += 2; }
            else if (n === 'u') { out += String.fromCharCode(parseInt(buf.slice(k + 2, k + 6), 16)); k += 4; }
            else if (n === 'U') { out += String.fromCodePoint(parseInt(buf.slice(k + 2, k + 10), 16)); k += 8; }
            else out += n;
            k += 2; continue;
          }
          if (c === '"') { closed = true; k++; break; }
          out += c; k++;
        }
      }
      if (closed) return out;
      const joined = q === '"' && buf.endsWith('\\') && !buf.endsWith('\\\\');
      let empties = 0;
      i++;
      while (i < lines.length && lines[i].trim() === '') { empties++; i++; }
      if (i >= lines.length) throw new Error('unclosed quote');
      if (!joined) out = out.replace(/[ \t]+$/, '') + (empties ? '\n'.repeat(empties) : ' ');
      buf = lines[i].trimStart();
    }
  }
  function block(style, parentIndent) {
    const fold = style[0] === '>', chomp = style.includes('-') ? 'strip' : style.includes('+') ? 'keep' : 'clip';
    const rows = []; let ind = -1;
    i++;
    while (i < lines.length) {
      const L = lines[i];
      if (L.trim() === '') { rows.push(''); i++; continue; }
      const n = indentOf(L);
      if (ind < 0) { if (n <= parentIndent) break; ind = n; }
      if (n < ind) break;
      rows.push(L.slice(ind)); i++;
    }
    while (rows.length && rows[rows.length - 1] === '') rows.pop();
    let out = '';
    if (!fold) out = rows.join('\n');
    else for (let k = 0; k < rows.length; k++) {
      if (k === 0) { out = rows[0]; continue; }
      const prev = rows[k - 1], cur = rows[k];
      if (cur === '') { out += '\n'; continue; }
      if (prev === '') { out += cur; continue; }
      out += (/^\s/.test(cur) || /^\s/.test(prev) ? '\n' : ' ') + cur;
    }
    return chomp === 'strip' ? out : out + '\n';
  }
  /* The value that follows a key or a list dash on the same line, or the nested block below it. */
  function value(rest, indent) {
    rest = rest.trim();
    if (rest === '') {
      i++; skip();
      if (i >= lines.length) return null;
      const n = indentOf(lines[i]);
      if (n > indent) return node(n);
      if (n === indent && lines[i].trimStart().startsWith('- ')) return node(n); // a list may sit at its key's own indent
      return null;
    }
    if (/^[|>][-+]?\d?$/.test(rest)) return block(rest, indent);
    if (rest[0] === '"' || rest[0] === "'") { const v = quoted(rest, indent); i++; return v; }
    /* A plain scalar may continue on deeper lines. */
    let s = rest; i++;
    while (i < lines.length && lines[i].trim() !== '' && indentOf(lines[i]) > indent && !/^\s*- /.test(lines[i]) && !/^\s*[^\s:#][^:]*:(\s|$)/.test(lines[i])) { s += ' ' + lines[i].trim(); i++; }
    return scalar(s);
  }
  const KEY = /^((?:"(?:[^"\\]|\\.)*"|'(?:[^']|'')*'|[^\s:#][^:]*?))\s*:(?:\s+(.*)|\s*)$/;
  function node(indent) {
    skip();
    const first = lines[i].trimStart();
    if (first === '-' || first.startsWith('- ')) {
      const arr = [];
      while (i < lines.length) {
        skip(); if (i >= lines.length) break;
        const L = lines[i]; if (indentOf(L) !== indent || !(L.trimStart() === '-' || L.trimStart().startsWith('- '))) break;
        const rest = L.trimStart().slice(1);
        const inner = rest.trim();
        if (inner !== '' && KEY.test(inner) && inner[0] !== '"' && inner[0] !== "'" || /^("[^"]*"|'[^']*')\s*:/.test(inner)) {
          /* "- key: value" starts a map whose keys sit two columns in. */
          const pad = indent + (rest.length - rest.trimStart().length) + 1;
          lines[i] = ' '.repeat(pad) + inner;
          arr.push(node(pad));
        } else arr.push(value(rest, indent));
      }
      return arr;
    }
    const map = {};
    while (i < lines.length) {
      skip(); if (i >= lines.length) break;
      const L = lines[i]; if (indentOf(L) !== indent) { if (indentOf(L) > indent) throw new Error('bad indent at line ' + (i + 1)); break; }
      const m = KEY.exec(L.trim());
      if (!m) throw new Error('not a key at line ' + (i + 1) + ': ' + L.slice(0, 60));
      let k = m[1];
      if (k[0] === '"') k = JSON.parse(k); else if (k[0] === "'") k = k.slice(1, -1).replace(/''/g, "'");
      map[k] = value(m[2] || '', indent);
    }
    return map;
  }
  skip();
  if (i < lines.length && lines[i].trim() === '---') i++;
  return i >= lines.length ? null : node(indentOf(lines[i]));
}
