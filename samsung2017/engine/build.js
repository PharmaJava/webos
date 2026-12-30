/* Makes app/service.js (one file, for the TV's Node 4.4.3) and the licences of what it holds.  npm ci && npm run build */
'use strict';
const fs = require('fs'), path = require('path'), browserify = require('browserify'), { Transform } = require('stream');
/* the certificates Mozilla trusts, as LG's app carries them: the TV's own list is of 2017 */
fs.writeFileSync(path.join(__dirname, 'cacert.js'), 'module.exports = ' + JSON.stringify(fs.readFileSync(path.join(__dirname, '../../assets/cacert.pem'), 'utf8').match(/-----BEGIN CERTIFICATE-----[^]*?-----END CERTIFICATE-----/g)) + ';\n');
const out = path.join(__dirname, '../app/service.js'), used = {};
function edit(s, a, b) { if (s.split(a).length !== 2) throw new Error('torrent-stream changed: ' + a); return s.replace(a, () => b); }
const b = browserify(path.join(__dirname, 'engine.js'), { node: true, bare: true, standalone: undefined, ignoreMissing: true, browserField: false });
b.exclude('bufferutil'); b.exclude('utf-8-validate'); b.exclude('wrtc'); b.exclude('electron-webrtc');
b.transform(f => { let s = ''; return new Transform({ transform(c, e, cb) { s += c; cb(); }, flush(cb) {
  const m = /(.*node_modules\/(?:@[^/]+\/)?[^/]+)\//.exec(f); if (m) used[m[1]] = 1;
  if (/torrent-stream\/index\.js$/.test(f)) {
    s = edit(s, 'var MAX_REQUESTS = 5', 'var MAX_REQUESTS = 16'); /* (5 blocks in flight hold a distant peer to under 1 MB/s) */
    s = edit(s, 'engine.files = torrent.files.map(', 'engine.forget = function (i) { if (pieces[i] || !engine.bitfield.get(i)) return; pieces[i] = piece(i === torrent.pieces.length - 1 ? pieceRemainder : pieceLength); reservations[i] = []; engine.bitfield.set(i, false) }\n\n    engine.files = torrent.files.map('); /* (a piece let go from memory can be asked for again) */
    s = edit(s, 'fs.readFile(torrentPath, function (_, buf) {', 'process.nextTick(function (_, buf) {'); /* (nothing on the TV\'s flash: no list of files kept) */
    s = edit(s, 'mkdirp(path.dirname(torrentPath), function (err) {', 'if (0) mkdirp(path.dirname(torrentPath), function (err) {');
  }
  this.push(s); cb(); } }); }, { global: true });
b.bundle((e, buf) => {
  if (e) throw e;
  const old = require('@babel/core').transformSync(buf.toString(), { configFile: false, babelrc: false, sourceType: 'script', compact: false, presets: [[require.resolve('@babel/preset-env'), { targets: { node: '4' }, modules: false }]] }).code;
  /* a bundle has no exports of its own: the entry's are handed to the TV's */
  fs.writeFileSync(out, '/* Built by engine/build.js from engine/engine.js: not edited by hand. Licences: engine-licenses.txt */\nvar SBX = {};\n' +
    '/* Node 4.4 has no Buffer.from of its own (it is the typed arrays\', which fails) */\nif (!Buffer.alloc) { Object.defineProperty(Buffer, "from", { configurable: true, writable: true, value: function (v, e, l) { return new Buffer(v, e, l); } }); Buffer.alloc = function (n, f, e) { var b = new Buffer(n); b.fill(f === undefined ? 0 : f, 0, n); return b; }; Buffer.allocUnsafe = Buffer.allocUnsafeSlow = function (n) { return new Buffer(n); }; }\n' + edit(old, "module.exports.onStart = start;", "SBX.onStart = start; module.exports.onStart = start;").replace('module.exports.onRequest = start; module.exports.onStop = module.exports.onExit = ', 'SBX.onRequest = start; SBX.onStop = SBX.onExit = ') + '\nmodule.exports.onStart = SBX.onStart; module.exports.onRequest = SBX.onRequest; module.exports.onStop = SBX.onStop; module.exports.onExit = SBX.onExit;\n');
  const l = Object.keys(used).sort().map(d => { const p = JSON.parse(fs.readFileSync(d + '/package.json')), f = fs.readdirSync(d).find(x => /^licen[sc]e/i.test(x)); return `${p.name} ${p.version} (${p.license || (p.licenses || []).map(x => x.type).join(', ') || 'see its page'})\n` + (f ? fs.readFileSync(path.join(d, f), 'utf8').trim() : (p.author && (p.author.name || p.author) || '')); });
  fs.writeFileSync(path.join(__dirname, '../app/engine-licenses.txt'), l.join('\n\n----\n\n') + '\n'); console.log(l.length + ' packages, ' + fs.statSync(out).size + ' bytes');
});
