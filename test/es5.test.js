// Oldest-platform gate: the app must run on Chromium 38 (webOS 3.x) and 47 (Tizen 2017), so js/
// is ES5 with no newer syntax or APIs. This guard is dependency-free and always runs as part of
// `npm test` / `node test/run.js`: nothing here is skipped when an optional tool is missing.
// (It used to parse with acorn only when acorn happened to be installed and silently skip the
// parse otherwise, so ES6+ syntax could pass unnoticed. Acorn is still used as an extra full
// ES5 parse when present, but the built-in scan below is the mandatory gate.)
var assert = require('assert'), fs = require('fs'), path = require('path');
var test = require('node:test');

function walkJs(dir) {
  return fs.readdirSync(dir).reduce(function (a, f) {
    var p = path.join(dir, f);
    return a.concat(fs.statSync(p).isDirectory() ? walkJs(p) : /\.js$/.test(f) ? [p] : []);
  }, []);
}
function appFiles() {
  var root = path.join(__dirname, '..', 'js');
  var sw = path.join(__dirname, '..', 'sw.js');
  return walkJs(root).concat(fs.existsSync(sw) ? [sw] : []);
}

var REGEX_AFTER_WORD = { 'return': 1, 'typeof': 1, 'case': 1, 'delete': 1, 'void': 1, 'in': 1, 'instanceof': 1, 'new': 1, 'do': 1, 'else': 1, 'throw': 1 };
function regexAllowed(prevSig, prevWord) {
  if (!prevSig) return true;
  if (prevWord && REGEX_AFTER_WORD[prevWord]) return true;
  return '(,=:[!&|?{};+-*%<>^~'.indexOf(prevSig) >= 0;
}

// Blank comments, strings, template literals and regex literals (keeping line breaks and the
// quote/backtick markers) so the syntax rules below only see code.
function stripCode(src) {
  var out = [], i = 0, prevSig = '', prevWord = '', word = '';
  function blank(from, to) {
    for (var k = from; k < to; k++) out.push(src[k] === '\n' ? '\n' : ' ');
  }
  while (i < src.length) {
    var c = src[i], next = src[i + 1] || '';
    if (c === '/' && next === '/') { var e1 = src.indexOf('\n', i); if (e1 < 0) e1 = src.length; blank(i, e1); i = e1; continue; }
    if (c === '/' && next === '*') { var e2 = src.indexOf('*/', i + 2); e2 = e2 < 0 ? src.length : e2 + 2; blank(i, e2); i = e2; continue; }
    if (c === "'" || c === '"') {
      var j = i + 1;
      while (j < src.length && src[j] !== c && src[j] !== '\n') { if (src[j] === '\\') j++; j++; }
      j = Math.min(j + 1, src.length);
      out.push(c + c); blank(i + 2, j); i = j; prevSig = c; prevWord = ''; word = ''; continue;
    }
    if (c === '`') {
      var t = i + 1;
      while (t < src.length && src[t] !== '`') { if (src[t] === '\\') t++; t++; }
      t = Math.min(t + 1, src.length);
      out.push('`'); blank(i + 1, t); i = t; prevSig = '`'; prevWord = ''; word = ''; continue;
    }
    if (c === '/' && regexAllowed(prevSig, prevWord)) {
      var r = i + 1, inClass = false;
      while (r < src.length && src[r] !== '\n') {
        if (src[r] === '\\') { r += 2; continue; }
        if (src[r] === '[') inClass = true;
        else if (src[r] === ']') inClass = false;
        else if (src[r] === '/' && !inClass) break;
        r++;
      }
      r = Math.min(r + 1, src.length);
      while (r < src.length && /[a-z]/i.test(src[r])) r++; // flags
      out.push('/x/'); blank(i + 3, r); i = r; prevSig = '/'; prevWord = ''; word = ''; continue;
    }
    out.push(c);
    if (/[A-Za-z_$]/.test(c) || (word && /[0-9]/.test(c))) { word += c; prevWord = word; }
    else if (!/\s/.test(c)) { prevSig = c; if (!/[0-9.]/.test(c)) { prevWord = ''; word = ''; } }
    else if (word) { prevWord = word; word = ''; }
    i++;
  }
  return out.join('');
}

var RULES = [
  [/=>/, 'arrow function'], [/(^|[^\w.])(let|const)\s/, 'let/const'], [/`/, 'template literal'],
  [/(^|\W)class\s+\w+/, 'class'], [/^\s*(import|export)\b/, 'import/export'],
  [/\bfunction\s*\*/, 'generator function'], [/\byield\b/, 'yield'], [/\basync\s+function|\bawait\s/, 'async/await'],
  [/\bfor\s*\([^;]*\bof\b[^;]*\)/, 'for-of'], [/\bvar\s*[\{\[]/, 'destructuring declaration'],
  [/function\s*\w*\s*\(\s*[\{\[]/, 'destructuring parameter'],
  [/function\s*\w*\s*\([^)]*=[^)]*\)/, 'default parameter'], [/\.\.\./, 'spread/rest'],
  [/\*\*/, 'exponent operator **'], [/\?\.(?!\d)/, 'optional chaining ?.'], [/\?\?/, 'nullish coalescing ??'],
  [/(\|\||&&)=/, 'logical assignment'], [/\bnew\.target\b/, 'new.target'], [/#[A-Za-z_$]/, 'private field #x'],
  [/\b0[bBoO][0-9a-fA-F]/, 'binary/octal literal 0b/0o'], [/\d_\d/, 'numeric separator'],
  [/(^|[^\w$.])0[0-9]+\b/, 'octal literal (SyntaxError in strict ES5)'],
  [/(^|[{,])\s*(?!(?:get|set|if|for|while|switch|catch|function|return|typeof|new|delete|void|in|instanceof|do|else)\b)[A-Za-z_$][\w$]*\s*\((?![^()]*\bfunction\b)[^()]*\)\s*\{/, 'shorthand method'],
  [/(^|[{,])\s*\[[^\]]+\]\s*:/, 'computed property key'],
  [/\{\s*[A-Za-z_$][\w$]*\s*[,}]/, 'shorthand property'], [/,\s*[A-Za-z_$][\w$]*\s*\}/, 'shorthand property'],
  [/\.includes\(/, 'Array/String.includes (Chr 47)'], [/\.find(Index)?\(/, 'Array.find (Chr 45)'],
  [/Object\.(assign|values|entries|is|setPrototypeOf|getOwnPropertySymbols)\(/, 'newer Object.* API'],
  [/\.closest\(/, 'Element.closest (Chr 41)'], [/\.padStart\(|\.padEnd\(/, 'padStart/End'],
  [/\.(startsWith|endsWith|repeat|codePointAt|copyWithin|flat|flatMap|replaceAll|matchAll)\(/, 'newer String/Array API'],
  [/\bArray\.(from|of)\(/, 'Array.from/of'], [/\bNumber\.(isInteger|isNaN|isFinite|isSafeInteger|parseInt|parseFloat)\(/, 'Number.* ES6 API'],
  [/\bMath\.(trunc|sign|cbrt|hypot|log2|log10)\(/, 'Math.* ES6 API'], [/\bString\.(fromCodePoint|raw)\(/, 'String.* ES6 API'],
  [/new\s+(Map|Set|WeakMap|WeakSet|Promise)\b/, 'Map/Set/Promise'], [/\b(Symbol|Reflect|Proxy|globalThis|BigInt|queueMicrotask|structuredClone)\b/, 'newer global'],
  [/\bfetch\(/, 'fetch (Chr 42)']
];

// Returns one string per violation: "line N rule: <source line>".
function scanSource(src) {
  var bad = [], lines = stripCode(src).split('\n'), raw = src.split('\n');
  lines.forEach(function (code, i) {
    RULES.forEach(function (r) {
      if (r[0].test(code)) bad.push('line ' + (i + 1) + ' ' + r[1] + ': ' + raw[i].trim().slice(0, 80));
    });
    // \u{...} escapes live inside strings, which stripCode blanks: check the raw line instead.
    if (/(^|[^\\])\\u\{/.test(raw[i]) && !/^\s*(\/\/|\*)/.test(raw[i])) {
      bad.push('line ' + (i + 1) + ' unicode code-point escape \\u{...}: ' + raw[i].trim().slice(0, 80));
    }
  });
  return bad;
}

/* Duplicate keys: ES5 strict mode makes a duplicate key in an object literal an early
 * SyntaxError, and V8 kept that check until about Chromium 42, so on webOS 3 (Chromium 38)
 * one duplicate stops a whole file from loading (TV-1: a duplicated string-table key).
 * This dependency-free scan tokenizes the source and tracks object-literal frames, so it
 * covers every file, not only the string tables. */
var NAME_RE = /[A-Za-z_$][\w$]*/y, NUMBER_RE = /(0[xX][0-9a-fA-F]+|[0-9][\w.]*)/y;
function tokenize(src) {
  var tokens = [], i = 0, line = 1;
  var PUNCT = ['>>>=', '===', '!==', '>>>', '...', '**=', '&&=', '||=', '??=', '=>', '?.', '??', '**',
    '++', '--', '+=', '-=', '*=', '/=', '%=', '==', '!=', '<=', '>=', '&&', '||', '<<', '>>', '&=', '|=', '^='];
  function prev() { return tokens[tokens.length - 1]; }
  while (i < src.length) {
    var c = src[i];
    if (c === '\n') { line++; i++; continue; }
    if (/\s/.test(c)) { i++; continue; }
    if (c === '/' && src[i + 1] === '/') { while (i < src.length && src[i] !== '\n') i++; continue; }
    if (c === '/' && src[i + 1] === '*') {
      var end = src.indexOf('*/', i + 2); end = end < 0 ? src.length : end + 2;
      line += src.slice(i, end).split('\n').length - 1; i = end; continue;
    }
    if (c === "'" || c === '"') {
      var j = i + 1, val = '';
      while (j < src.length && src[j] !== c && src[j] !== '\n') {
        if (src[j] === '\\' && j + 1 < src.length) {
          var esc = src.slice(j + 1, j + 6), m = /^u([0-9a-fA-F]{4})/.exec(esc);
          if (m) { val += String.fromCharCode(parseInt(m[1], 16)); j += 6; }
          else { val += src[j + 1]; j += 2; }
        } else { val += src[j]; j++; }
      }
      tokens.push({ type: 'string', value: val, line: line }); i = Math.min(j + 1, src.length); continue;
    }
    if (c === '`') {
      var t = i + 1;
      while (t < src.length && src[t] !== '`') { if (src[t] === '\\') t++; if (src[t] === '\n') line++; t++; }
      tokens.push({ type: 'string', value: '`', line: line }); i = Math.min(t + 1, src.length); continue;
    }
    var p = prev();
    var regexOk = !p || (p.type === 'punct' && '(,=:[!&|?{};+-*%<>^~'.indexOf(p.value) >= 0) ||
      (p.type === 'name' && REGEX_AFTER_WORD[p.value]);
    if (c === '/' && regexOk) {
      var r = i + 1, inClass = false;
      while (r < src.length && src[r] !== '\n') {
        if (src[r] === '\\') { r += 2; continue; }
        if (src[r] === '[') inClass = true;
        else if (src[r] === ']') inClass = false;
        else if (src[r] === '/' && !inClass) break;
        r++;
      }
      r = Math.min(r + 1, src.length);
      while (r < src.length && /[a-z]/i.test(src[r])) r++;
      tokens.push({ type: 'regex', value: '/x/', line: line }); i = r; continue;
    }
    var mm;
    NAME_RE.lastIndex = i;
    if ((mm = NAME_RE.exec(src))) { tokens.push({ type: 'name', value: mm[0], line: line }); i += mm[0].length; continue; }
    NUMBER_RE.lastIndex = i;
    if ((mm = NUMBER_RE.exec(src))) { tokens.push({ type: 'number', value: mm[0], line: line }); i += mm[0].length; continue; }
    var matched = null, head = src.slice(i, i + 4);
    for (var k = 0; k < PUNCT.length; k++) {
      if (head.indexOf(PUNCT[k]) === 0 && !(PUNCT[k] === '?.' && /[0-9]/.test(head[2] || ''))) { matched = PUNCT[k]; break; }
    }
    tokens.push({ type: 'punct', value: matched || c, line: line });
    i += (matched || c).length;
  }
  return tokens;
}

var OBJECT_AFTER_PUNCT = { '=': 1, '(': 1, ',': 1, ':': 1, '[': 1, '?': 1, '&&': 1, '||': 1, '!': 1, '~': 1,
  '+': 1, '-': 1, '*': 1, '/': 1, '%': 1, '<': 1, '>': 1, '<=': 1, '>=': 1, '==': 1, '===': 1, '!=': 1,
  '!==': 1, '&': 1, '|': 1, '^': 1 };
var OBJECT_AFTER_WORD = { 'return': 1, 'typeof': 1, 'case': 1, 'delete': 1, 'void': 1, 'in': 1, 'instanceof': 1, 'new': 1, 'throw': 1 };

function duplicateKeys(src) {
  var tokens = tokenize(src), stack = [], dups = [];
  function top() { return stack[stack.length - 1]; }
  function afterParen(idx) { // token after the ')' matching tokens[idx] === '('
    var depth = 0;
    for (var k = idx; k < tokens.length; k++) {
      if (tokens[k].value === '(') depth++;
      else if (tokens[k].value === ')' && --depth === 0) return tokens[k + 1];
    }
    return null;
  }
  function record(frame, key, line, kind) {
    // A get/set pair for one key is legal ES5; data+anything, get+get and set+set are not.
    var seen = Object.prototype.hasOwnProperty.call(frame.keys, key) ? frame.keys[key] : null;
    if (seen && (kind === 'data' || seen.kinds.data || seen.kinds[kind])) {
      dups.push('line ' + line + ' duplicate key ' + JSON.stringify(key) +
        ' (first at line ' + seen.line + ', SyntaxError on Chromium 38)');
    } else if (seen) seen.kinds[kind] = 1;
    else frame.keys[key] = { line: line, kinds: {} }, frame.keys[key].kinds[kind] = 1;
    frame.expectKey = false;
  }
  function keyName(tok) { return tok.type === 'number' ? String(Number(tok.value)) : tok.value; }
  tokens.forEach(function (tok, idx) {
    var prev = tokens[idx - 1], next = tokens[idx + 1], frame = top();
    if (tok.value === '{') {
      var isObject = prev && ((prev.type === 'punct' && OBJECT_AFTER_PUNCT[prev.value]) ||
        (prev.type === 'name' && OBJECT_AFTER_WORD[prev.value]));
      stack.push({ kind: isObject ? 'object' : 'block', keys: {}, expectKey: !!isObject });
      return;
    }
    if (tok.value === '(' || tok.value === '[') { stack.push({ kind: tok.value }); return; }
    if (tok.value === '}' || tok.value === ')' || tok.value === ']') { stack.pop(); return; }
    if (!frame || frame.kind !== 'object') return;
    if (tok.value === ',') { frame.expectKey = true; return; }
    if (!frame.expectKey || !next) return;
    var isKeyTok = tok.type === 'name' || tok.type === 'string' || tok.type === 'number';
    if (!isKeyTok) return;
    if ((tok.value === 'get' || tok.value === 'set') && tok.type === 'name' &&
        (next.type === 'name' || next.type === 'string' || next.type === 'number') &&
        tokens[idx + 2] && tokens[idx + 2].value === '(') {
      var afterGet = afterParen(idx + 2);
      if (afterGet && afterGet.value === '{') record(frame, keyName(next), tok.line, tok.value);
    } else if (next.value === ':') {
      record(frame, keyName(tok), tok.line, 'data');
    } else if (next.value === '(') {
      var after = afterParen(idx + 1);
      if (after && after.value === '{') record(frame, keyName(tok), tok.line, 'data'); // shorthand method
    } else if (tok.type === 'name' && (next.value === ',' || next.value === '}')) {
      record(frame, tok.value, tok.line, 'data'); // shorthand property
    }
  });
  return dups;
}

test('es5 guard: no post-ES5 syntax or APIs in js/ (always on, no dependencies)', function () {
  var root = path.join(__dirname, '..', 'js'), bad = [];
  appFiles().forEach(function (f) {
    scanSource(fs.readFileSync(f, 'utf8')).forEach(function (v) {
      bad.push(path.relative(root, f) + ':' + v);
    });
  });
  assert.deepStrictEqual(bad, [], '\n' + bad.join('\n'));
  console.log('es5 compatibility scan passed (' + appFiles().length + ' files)');
});

test('es5 guard: no duplicate object keys anywhere in js/ (strict-mode SyntaxError on Chromium 38)', function () {
  var root = path.join(__dirname, '..', 'js'), bad = [];
  appFiles().forEach(function (f) {
    duplicateKeys(fs.readFileSync(f, 'utf8')).forEach(function (v) {
      bad.push(path.relative(root, f) + ':' + v);
    });
  });
  assert.deepStrictEqual(bad, [], '\n' + bad.join('\n'));
  console.log('es5 duplicate-key scan passed');
});

test('es5 guard catches what it exists for (synthetic post-ES5 snippets)', function () {
  var badSnippets = [
    'var f = function (a) { return a * 2; }; var g = (a) => a * 2;',
    'let x = 1;', 'const x = 1;', 'var s = `hi ${name}`;', 'class Foo {}',
    'var {a, b} = obj;', 'var [a, b] = arr;', 'function f({a}) { return a; }',
    'function f(a = 1) { return a; }', 'function f(...rest) { return rest; }',
    'f(...args);', 'var o = {a: 1, ...other};', 'function* gen() { yield 1; }',
    'for (var x of list) { use(x); }', 'var y = a ** 2;', 'var y = a?.b;', 'var y = a ?? b;',
    'x ||= 1;', 'var o = { foo() { return 1; } };', 'var o = { [key]: 1 };', 'var o = { foo };',
    'var o = { a: 1, foo };', 'var n = 0b1010;', 'var n = 1_000;', 'var n = 0123;',
    "var s = '\\u{1F600}';", 'var m = new Map();', 'var p = new Promise(fn);',
    'fetch(url);', 'if (s.includes(x)) {}', 'var v = Object.assign({}, a);',
    'async function f() { await g(); }', 'import x from "y";', 'export var x = 1;',
    'if (s.startsWith(x)) {}', 'var a = Array.from(list);', 'var s = Symbol("x");',
    'class Foo { #secret = 1; }', 'function f() { return new.target; }'
  ];
  badSnippets.forEach(function (src) {
    assert(scanSource(src).length > 0, 'guard must reject: ' + src);
  });
  var goodSnippets = [
    "'use strict'; var o = {a: 1, 'b-c': 2, get x() { return 3; }, set x(v) {}};",
    'var r = /\\{a: 1, a: 2\\}/g; var q = a / b / c; var s = "let const => `class`";',
    'var y = cond ? .5 : .6; var z = a ? b : c;',
    'switch (x) { case 1: { foo(); foo(); break; } default: bar(); }',
    'outer: for (var i = 0; i < 3; i++) { if (i === 1) continue outer; }',
    'var o = {a: cond ? {x: 1} : {x: 2}, b: function () { return {x: 3}; }};',
    '/* let x = `tpl`; class Foo {} */ var x = 1; // const y = () => 2',
    'var n = 0x10; var m = 1000; var t = obj.class; el.className = "x";'
  ];
  goodSnippets.forEach(function (src) {
    assert.deepStrictEqual(scanSource(src), [], 'guard must accept ES5: ' + src);
    assert.deepStrictEqual(duplicateKeys(src), [], 'no duplicates in: ' + src);
  });
  assert.strictEqual(duplicateKeys('var o = {a: 1, b: 2, a: 3};').length, 1);
  assert.strictEqual(duplicateKeys("var o = {'live.x': 1, \"live.x\": 2};").length, 1);
  assert.strictEqual(duplicateKeys('var o = {1: "a", "1": "b"};').length, 1);
  assert.strictEqual(duplicateKeys('var o = {get x() { return 1; }, x: 2};').length, 1);
  assert.deepStrictEqual(duplicateKeys('var o = {a: {x: 1}, b: {x: 2}};'), []);
});

test('es5 parse with acorn when installed (extra check; the built-in guard above is the gate)', function () {
  var acorn = null;
  [function () { return require('acorn'); }, function () { return require('/opt/node-tools/node_modules/acorn'); }].some(function (f) {
    try { acorn = f(); return true; } catch (e) { return false; }
  });
  if (!acorn) {
    console.log('NOTE: acorn is not installed, so the optional full ES5 parse did not run. ' +
      'The built-in ES5 guard above ran in full and is the mandatory gate; no check was skipped silently.');
    return;
  }
  var root = path.join(__dirname, '..', 'js'), bad = [];
  appFiles().forEach(function (f) {
    try { acorn.parse(fs.readFileSync(f, 'utf8'), { ecmaVersion: 5, sourceType: 'script' }); }
    catch (e) { bad.push(path.relative(root, f) + ': ' + e.message); }
  });
  assert.deepStrictEqual(bad, [], '\n' + bad.join('\n'));
  console.log('es5 acorn parse check passed');
});
