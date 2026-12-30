/* The torrent engine of the Samsung 2017 app: runs in the TV's own Node.js (4.4.3) as the package's service and serves
   a torrent's film to Samsung's player on 127.0.0.1. Pieces are kept in memory only, a window around what is played:
   the TV's flash is small and is not worn. No let/const outside strict mode, no newer syntax: Node 4. */
'use strict';
var http = require('http'), urlm = require('url'), torrentStream = require('torrent-stream'), warp = require('./warp.js');
var PORT = 11499, VERSION = '0.3.0', AHEAD = 48e6, CAP = 96e6, IDLE = 180000;
var TRACKERS = ['udp://tracker.opentrackr.org:1337/announce', 'udp://open.demonii.com:1337/announce', 'udp://open.stealth.si:80/announce', 'udp://tracker.torrent.eu.org:451/announce', 'udp://exodus.desync.com:6969/announce', 'http://tracker.opentrackr.org:1337/announce'];
var VIDEO = /\.(mkv|mp4|avi|m4v|mov|ts|m2ts|webm|wmv|mpg|mpeg|flv|divx)$/i;
var TYPES = { mkv: 'video/x-matroska', mp4: 'video/mp4', m4v: 'video/mp4', avi: 'video/x-msvideo', ts: 'video/mp2t', m2ts: 'video/mp2t', webm: 'video/webm', mov: 'video/quicktime' };
var T = null, known = {}, seen = Date.now();

/* the pieces in memory, the least used let go first */
function Store(t) { this.p = {}; this.bytes = 0; this.t = t; }
Store.prototype.put = function (i, b, cb) { if (!this.p[i]) this.bytes += b.length; this.p[i] = { b: b, at: Date.now() }; if (this.t.trim) this.t.trim(); if (this.t.got) this.t.got(); if (cb) cb(null); };
Store.prototype.get = function (i, o, cb) { if (typeof o === 'function') { cb = o; o = null; } var x = this.p[i]; if (!x) return cb(new Error('gone')); x.at = Date.now(); cb(null, o ? x.b.slice(o.offset || 0, (o.offset || 0) + (o.length || x.b.length)) : x.b); };
Store.prototype.close = Store.prototype.destroy = function (cb) { this.p = {}; this.bytes = 0; if (cb) cb(null); };

function open(ih, idx, hint) {
  var k = known[ih] || (known[ih] = { tr: [] });
  if (T && T.ih === ih) { if (idx !== T.idx || hint) { T.idx = idx; T.hint = hint || T.hint; if (T.e.torrent) choose(T); } return T; }
  close();
  var t = T = { ih: ih, idx: idx, hint: hint, readers: [], file: null, at: Date.now(), wait: [] };
  t.store = new Store(t);
  t.e = torrentStream('magnet:?xt=urn:btih:' + ih, { connections: 45, uploads: 3, verify: false, dht: true, trackers: k.tr.concat(TRACKERS).filter(function (u, i, l) { return l.indexOf(u) === i; }).slice(0, 25), storage: function () { return t.store; } });
  t.e.on('error', function (e) { console.log('[engine] ' + e.message); });
  /* told by the store, once it has the piece ('verify' comes before) */
  t.got = function () { if (T === t) setImmediate(function () { retarget(t); t.readers.slice().forEach(function (r) { r.pump(); }); }); };
  t.e.on('ready', function () { if (T !== t) return; t.plen = t.e.torrent.pieceLength; t.trim = function () { trim(t); }; choose(t); });
  return t;
}
function close() { if (!T) return; var t = T; T = null; t.readers.slice().forEach(function (r) { r.end(); }); t.wait = []; try { t.e.destroy(); } catch (e) {} t.store.close(); }
function choose(t) {
  var f = t.e.files, i = t.idx, h = t.hint && t.hint.toLowerCase(), best = null;
  if (h) f.forEach(function (x) { if (x.name.toLowerCase() === h) best = x; });
  if (!best && i >= 0 && f[i]) best = f[i];
  if (!best) f.forEach(function (x) { if (VIDEO.test(x.name) && (!best || x.length > best.length)) best = x; });
  if (!best) f.forEach(function (x) { if (!best || x.length > best.length) best = x; });
  t.file = best; t.first = Math.floor(best.offset / t.plen); t.last = Math.floor((best.offset + best.length - 1) / t.plen);
  retarget(t); t.wait.splice(0).forEach(function (w) { w(); });
}
function has(t, i) { return !!t.store.p[i]; }
/* what is asked of the swarm: the start and the end of the file (a player reads both to open it), then the window of the
   connection in use; the others, one piece each */
function windows(t) {
  var l = t.readers.slice().sort(function (a, b) { return b.at - a.at; }), n = Math.max(3, Math.ceil(AHEAD / t.plen)), w = [];
  l.forEach(function (r, k) { w.push([r.i, Math.min(t.last, r.i + (k ? 0 : n)), 9 - Math.min(k, 5)]); });
  if (!l.length) w.push([t.first, Math.min(t.last, t.first + 1), 9]); w.push([t.first, t.first, 3], [t.last, t.last, 3]);
  return w;
}
function retarget(t) {
  if (!t.file || t.busy) return; t.busy = 1; var e = t.e, key = windows(t).join('|');
  if (key !== t.key) { t.key = key; e.selection.length = 0; windows(t).forEach(function (w) { e.select(w[0], w[1], w[2]); e.critical(w[0], 1); }); }
  t.busy = 0;
}
function trim(t) {
  var s = t.store, cap = Math.max(CAP, 7 * t.plen); if (s.bytes <= cap || !t.file) return; var w = windows(t);
  Object.keys(s.p).map(Number).filter(function (i) { return !w.some(function (x) { return i >= x[0] - 1 && i <= x[1]; }); }).sort(function (a, b) { return s.p[a].at - s.p[b].at; })
    .some(function (i) { s.bytes -= s.p[i].b.length; delete s.p[i]; t.e.forget(i); return s.bytes <= cap; });
}
function Reader(t, from, to, res) {
  var r = this, pos = t.file.offset + from, end = t.file.offset + to, blocked = false; r.i = Math.floor(pos / t.plen); r.at = Date.now(); t.readers.push(r);
  r.end = function () { var k = t.readers.indexOf(r); if (k < 0) return; t.readers.splice(k, 1); res.end(); if (T === t) retarget(t); };
  r.pump = function () {
    while (!blocked && t.readers.indexOf(r) >= 0) {
      if (pos > end) { r.end(); return; }
      var i = Math.floor(pos / t.plen), x = t.store.p[i]; if (i !== r.i) { r.i = i; r.at = Date.now(); retarget(t); } if (!x) return;
      x.at = Date.now(); var o = pos - i * t.plen, b = x.b.slice(o, Math.min(x.b.length, o + 262144, o + end - pos + 1)); pos += b.length; r.at = x.at;
      if (!res.write(b)) { blocked = true; res.once('drain', function () { blocked = false; r.at = Date.now(); r.pump(); }); }
    }
  };
  res.on('close', r.end); res.on('error', r.end); retarget(t); r.pump();
}
function status() {
  if (!T) return { version: VERSION, node: process.version, open: false, warp: warp.state() };
  var s = T.e.swarm, f = T.file; return { version: VERSION, node: process.version, warp: warp.state(), open: true, ih: T.ih, meta: !!f, name: f && f.name, size: f && f.length, peers: s.wires.length, active: s.wires.filter(function (w) { return !w.peerChoking; }).length,
    speed: Math.round(s.downloadSpeed()), down: s.downloaded, memory: T.store.bytes, ready: !!f && has(T, T.first) && has(T, T.last) };
}
function reply(res, code, o) { res.writeHead(code, { 'Content-Type': 'application/json', 'Access-Control-Allow-Origin': '*' }); res.end(JSON.stringify(o)); }
function body(req, cb) { var l = [], n = 0; req.on('data', function (d) { n += d.length; if (n > 8e6) req.destroy(); else l.push(d); }); req.on('end', function () { cb(Buffer.concat(l)); }); }
function serve(req, res) {
  var u = urlm.parse(req.url, true), m; seen = Date.now();
  if (u.pathname === '/status') return reply(res, 200, status());
  if (req.method === 'OPTIONS') { res.writeHead(204, { 'Access-Control-Allow-Origin': '*', 'Access-Control-Allow-Headers': 'Content-Type, Range', 'Access-Control-Allow-Methods': 'GET, HEAD, POST' }); res.end(); return; }
  if (u.pathname === '/warp/start' && req.method === 'POST') return body(req, function (b) { var a = null; try { a = JSON.parse(b.toString()); } catch (e) {} warp.start(a, function (e, fresh) { var s = warp.state(); if (fresh) s.account = fresh; reply(res, 200, s); }); });
  if (u.pathname === '/warp/stop') { warp.stop(); return reply(res, 200, warp.state()); }
  if (u.pathname === '/get') return body(req, function (b) { warp.proxy(req, res, String(u.query.u || ''), b); });
  if (u.pathname === '/stop') { close(); return reply(res, 200, status()); }
  if ((m = /^\/open\/([0-9a-f]{40})\/(-?\d+)$/i.exec(u.pathname))) {
    var ih = m[1].toLowerCase(), tr = [].concat(u.query.tr || []).filter(function (x) { return /^(udp|https?):\/\//i.test(x); }); known[ih] = { tr: tr.length || !known[ih] ? tr.slice(0, 20) : known[ih].tr, hint: u.query.f }; open(ih, +m[2], u.query.f); return reply(res, 200, status()); }
  if (!(m = /^\/play\/([0-9a-f]{40})\/(-?\d+)/i.exec(u.pathname))) return reply(res, 404, { error: 'not found' });
  var id = m[1].toLowerCase(), t = open(id, +m[2], (known[id] || {}).hint), gone = false; res.on('close', function () { gone = true; });
  function go() {
    if (gone || T !== t) return; var f = t.file, a = 0, b = f.length - 1, h = { 'Accept-Ranges': 'bytes', 'Content-Type': TYPES[(f.name.split('.').pop() || '').toLowerCase()] || 'application/octet-stream', 'Access-Control-Allow-Origin': '*' }, r = /^bytes=(\d*)-(\d*)$/.exec(req.headers.range || ''), code = 200;
    if (r && (r[1] || r[2])) { if (r[1]) { a = +r[1]; if (r[2]) b = Math.min(b, +r[2]); } else a = Math.max(0, f.length - r[2]); if (a > b) { res.writeHead(416, { 'Content-Range': 'bytes */' + f.length }); res.end(); return; } code = 206; h['Content-Range'] = 'bytes ' + a + '-' + b + '/' + f.length; }
    h['Content-Length'] = b - a + 1; res.writeHead(code, h); if (req.method === 'HEAD') { res.end(); return; } new Reader(t, a, b, res);
  }
  if (t.file) go(); else t.wait.push(go);
}
var srv = null, idle;
function start() {
  if (srv) return; srv = http.createServer(function (q, r) { try { serve(q, r); } catch (e) { console.log('[engine] ' + e.stack); try { reply(r, 500, { error: String(e.message) }); } catch (x) {} } });
  srv.timeout = 0; srv.on('error', function (e) { console.log('[engine] ' + e.message); srv = null; }); srv.listen(+process.env.SB_PORT || PORT, '127.0.0.1');
  /* nobody watching for a while (the app closed): the swarm is left */
  idle = setInterval(function () { if (Date.now() - seen > IDLE * 4 && !warp.busy()) warp.stop(); if (T && !T.readers.length && Date.now() - seen > IDLE) close(); else if (T && T.readers.length && Date.now() - seen > IDLE * 5) close(); }, 10000);
}
process.on('uncaughtException', function (e) { console.log('[engine] uncaught ' + (e && e.stack)); });
module.exports.onStart = start; module.exports.onRequest = start; module.exports.onStop = module.exports.onExit = function () { close(); warp.stop(); clearInterval(idle); if (srv) srv.close(); srv = null; };
if (process.env.SB_PORT) start();
