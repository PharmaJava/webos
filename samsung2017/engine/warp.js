/* Cloudflare WARP inside this app alone, for addons and sources the internet provider blocks: the same as tools/warp (Go)
   does for LG, written for the TV's Node.js 4.4.3, where nothing native can be loaded. A WireGuard client, and over it
   the least of IPv4 that is needed: names (UDP to 1.1.1.1) and outgoing TCP. No setting of the TV is changed. */
'use strict';
var dgram = require('dgram'), crypto = require('crypto'), tls = require('tls'), http = require('http'), https = require('https'), urlm = require('url'), util = require('util'), Duplex = require('stream').Duplex, zlib = require('zlib');
var Aead = require('@stablelib/chacha20poly1305').ChaCha20Poly1305, x25519 = require('@stablelib/x25519'), BLAKE2s = require('@stablelib/blake2s').BLAKE2s;
var CA = require('./cacert.js');
var API = process.env.SB_WARP_API || 'https://api.cloudflareclient.com/v0a2158', DNS = '1.1.1.1', MTU = 1280, MSS = MTU - 40;

/* ---- WireGuard's sums ---- */
function buf(u) { return new Buffer(u); }
function hash() { var h = new BLAKE2s(32), i; for (i = 0; i < arguments.length; i++) h.update(arguments[i]); return buf(h.digest()); }
function mac16(key, d) { var h = new BLAKE2s(16, { key: key }); h.update(d); return buf(h.digest()); }
function hmac(key, d) { var a = new Buffer(64), b = new Buffer(64), i; a.fill(0); key.copy(a); a.copy(b); for (i = 0; i < 64; i++) { a[i] ^= 0x36; b[i] ^= 0x5c; } return hash(b, hash(a, d)); }
function kdf(ck, d, n) { var k = hmac(ck, d), out = [], last = new Buffer(0), i; for (i = 1; i <= n; i++) { last = hmac(k, Buffer.concat([last, new Buffer([i])])); out.push(last); } return out; }
function nonce(c) { var n = new Buffer(12); n.fill(0); n.writeUInt32LE(c % 4294967296, 4); n.writeUInt32LE(Math.floor(c / 4294967296), 8); return n; }
var ZERO = nonce(0), EMPTY = new Buffer(0), CK0 = hash(new Buffer('Noise_IKpsk2_25519_ChaChaPoly_BLAKE2s')), H0 = hash(CK0, new Buffer('WireGuard v1 zx2c4 Jason@zx2c4.com')), PSK = new Buffer(32); PSK.fill(0);
function seal(k, d, ad) { return buf(new Aead(k).seal(ZERO, d, ad)); }
function unseal(k, d, ad) { var r = new Aead(k).open(ZERO, d, ad); return r && buf(r); }
function keypair() { var p = crypto.randomBytes(32); return { priv: p, pub: buf(x25519.scalarMultBase(p)) }; }
function dh(a, b) { return buf(x25519.scalarMult(a, b)); }
function sum(b, from, to, s) { var i; for (i = from; i + 1 < to; i += 2) s += (b[i] << 8) | b[i + 1]; if (i < to) s += b[i] << 8; while (s > 65535) s = (s & 65535) + Math.floor(s / 65536); return s; }
function ip4(s) { return new Buffer(String(s).split('.').map(Number)); }

/* ---- the tunnel ---- */
function Tunnel(a) {
  var T = this; T.a = a; T.priv = new Buffer(a.priv, 'base64'); T.pub = buf(x25519.scalarMultBase(T.priv)); T.peer = new Buffer(a.peer, 'base64'); T.reserved = a.reserved ? new Buffer(a.reserved, 'base64') : null; T.ip = ip4(a.v4);
  var m = /^(.*):(\d+)$/.exec(a.endpoint); T.host = m[1]; T.port = +m[2]; T.k = null; T.old = null; T.hs = null; T.queue = []; T.flows = {}; T.dns = {}; T.names = {}; T.ipid = 1; T.lport = 20000 + Math.floor(Math.random() * 20000); T.rx = 0; T.up = false; T.waiters = [];
  T.s = dgram.createSocket('udp4'); T.s.on('error', function () {}); T.s.on('message', function (b) { try { T.recv(b); } catch (e) { console.log('[warp] ' + e.stack); } }); T.s.bind(0);
  T.tick = setInterval(function () { T.timer(); }, 1000); T.shake();
}
Tunnel.prototype.out = function (b) { if (this.reserved) this.reserved.copy(b, 1, 0, 3); this.s.send(b, 0, b.length, this.port, this.host, function () {}); };
Tunnel.prototype.shake = function () {
  var T = this, e = keypair(), id = crypto.randomBytes(4), ck, h, k, r, t = new Buffer(12), now = Date.now(), m = new Buffer(148);
  t.writeUInt32BE(0x40000000, 0); t.writeUInt32BE(Math.floor(now / 1000) + 10, 4); t.writeUInt32BE((now % 1000) * 1000000, 8);
  h = hash(H0, T.peer); ck = kdf(CK0, e.pub, 1)[0]; h = hash(h, e.pub); r = kdf(ck, dh(e.priv, T.peer), 2); ck = r[0]; k = r[1];
  var st = seal(k, T.pub, h); h = hash(h, st); r = kdf(ck, dh(T.priv, T.peer), 2); ck = r[0]; k = r[1]; var ts = seal(k, t, h); h = hash(h, ts);
  m.fill(0); m[0] = 1; id.copy(m, 4); e.pub.copy(m, 8); st.copy(m, 40); ts.copy(m, 88); mac16(hash(new Buffer('mac1----'), T.peer), m.slice(0, 116)).copy(m, 116);
  T.hs = { id: id, e: e, ck: ck, h: h, at: now }; T.out(m);
};
Tunnel.prototype.recv = function (b) {
  var T = this, type = b[0]; if (type === 2 && b.length === 92 && T.hs && b.slice(8, 12).equals(T.hs.id)) {
    var hs = T.hs, epub = b.slice(12, 44), h, ck, r; ck = kdf(hs.ck, epub, 1)[0]; h = hash(hs.h, epub); ck = kdf(ck, dh(hs.e.priv, epub), 1)[0]; ck = kdf(ck, dh(T.priv, epub), 1)[0]; r = kdf(ck, PSK, 3); ck = r[0]; h = hash(h, r[1]);
    if (!unseal(r[2], b.slice(44, 60), h)) return; r = kdf(ck, EMPTY, 2); T.old = T.k; T.k = { me: hs.id, them: b.slice(4, 8), tx: new Aead(r[0]), rx: new Aead(r[1]), n: 0, max: -1, seen: {}, at: Date.now() }; T.hs = null; T.up = true; T.rx = Date.now();
    T.send(EMPTY); T.queue.splice(0).forEach(function (p) { T.send(p); }); T.waiters.splice(0).forEach(function (w) { w(null); }); return;
  }
  if (type !== 4 || b.length < 32) return; var id = b.slice(4, 8), k = T.k && T.k.me.equals(id) ? T.k : T.old && T.old.me.equals(id) ? T.old : null; if (!k) return;
  var c = b.readUInt32LE(8) + b.readUInt32LE(12) * 4294967296; if (c <= k.max - 2048 || k.seen[c]) return;
  var p = k.rx.open(nonce(c), b.slice(16)); if (!p) return; k.seen[c] = 1; if (c > k.max) k.max = c; delete k.seen[c - 2048]; T.rx = Date.now();
  if (p.length) T.packet(new Buffer(p.buffer, p.byteOffset, p.length));
};
Tunnel.prototype.send = function (p) {
  var T = this, k = T.k; if (!k || Date.now() - k.at > 170000) { if (T.queue.length < 256) T.queue.push(p); if (!T.hs) T.shake(); return; }
  var n = Math.ceil(p.length / 16) * 16, d = new Buffer(n), m = new Buffer(32 + n); d.fill(0); p.copy(d); m[0] = 4; m[1] = m[2] = m[3] = 0; k.them.copy(m, 4); m.writeUInt32LE(k.n % 4294967296, 8); m.writeUInt32LE(Math.floor(k.n / 4294967296), 12);
  buf(k.tx.seal(nonce(k.n++), d)).copy(m, 16); T.sent = Date.now(); T.out(m);
};
Tunnel.prototype.timer = function () {
  var T = this, now = Date.now(), f; if (T.hs && now - T.hs.at > 5000) T.shake(); else if (!T.hs && T.k && now - T.k.at > 120000) T.shake();
  if (T.k && now - (T.sent || 0) > 25000) T.send(EMPTY); if (T.up && now - T.rx > 60000) T.up = false; for (f in T.flows) T.flows[f].timer(now);
};
Tunnel.prototype.ready = function (cb) { var T = this, d = 0, t = setTimeout(function () { if (!d) { d = 1; cb(new Error('Cloudflare no responde')); } }, 20000); function w(e) { if (!d) { d = 1; clearTimeout(t); cb(e); } } if (T.up) w(null); else T.waiters.push(w); };
Tunnel.prototype.close = function () { clearInterval(this.tick); for (var f in this.flows) this.flows[f].destroy(); try { this.s.close(); } catch (e) {} };
Tunnel.prototype.ip4 = function (proto, dst, body) {
  var h = new Buffer(20 + body.length); h[0] = 0x45; h[1] = 0; h.writeUInt16BE(h.length, 2); h.writeUInt16BE(this.ipid = (this.ipid + 1) & 65535, 4); h.writeUInt16BE(0x4000, 6); h[8] = 64; h[9] = proto; h.writeUInt16BE(0, 10); this.ip.copy(h, 12); dst.copy(h, 16);
  h.writeUInt16BE(~sum(h, 0, 20, 0) & 65535, 10); body.copy(h, 20); var at = 20 + (proto === 6 ? 16 : 6), s; h.writeUInt16BE(0, at); s = ~sum(h, 12, h.length, proto + body.length) & 65535; h.writeUInt16BE(s || (proto === 17 ? 65535 : 0), at); this.send(h);
};
Tunnel.prototype.packet = function (p) {
  if (p[0] >> 4 !== 4) return; var hl = (p[0] & 15) * 4, len = p.readUInt16BE(2), proto = p[9]; if (len > p.length || p.readUInt16BE(6) & 0x3fff) return; p = p.slice(0, len); var src = p.slice(12, 16), b = p.slice(hl);
  if (proto === 17 && b.length > 8) { this.answer(b.slice(8)); return; }
  if (proto === 6 && b.length >= 20) { var f = this.flows[b.readUInt16BE(2)]; if (f && f.rport === b.readUInt16BE(0) && f.dst.equals(src)) f.segment(b); }
};

/* names, asked inside the tunnel */
Tunnel.prototype.lookup = function (name, cb) {
  var T = this, c = T.names[name], q, id, n = 0; if (/^\d+\.\d+\.\d+\.\d+$/.test(name)) return cb(null, name); if (c && c.till > Date.now()) return cb(null, c.ip);
  do { id = crypto.randomBytes(2).readUInt16BE(0); } while (T.dns[id]);
  q = [new Buffer([id >> 8, id & 255, 1, 0, 0, 1, 0, 0, 0, 0, 0, 0])]; name.split('.').forEach(function (l) { if (l) q.push(new Buffer([Math.min(63, l.length)]), new Buffer(l.slice(0, 63))); }); q.push(new Buffer([0, 0, 1, 0, 1])); q = Buffer.concat(q);
  function go() { if (!T.dns[id]) return; if (n++ > 5) { delete T.dns[id]; cb(new Error('No se encuentra ' + name)); return; } var u = new Buffer(8 + q.length), port = T.lport = T.lport > 60000 ? 20000 : T.lport + 1; u.writeUInt16BE(port, 0); u.writeUInt16BE(53, 2); u.writeUInt16BE(u.length, 4); u.writeUInt16BE(0, 6); q.copy(u, 8); T.ip4(17, ip4(DNS), u); setTimeout(go, 1500); }
  T.dns[id] = function (e, ip) { delete T.dns[id]; if (!e) T.names[name] = { ip: ip, till: Date.now() + 300000 }; cb(e, ip); }; go();
};
Tunnel.prototype.answer = function (d) {
  if (d.length < 12) return; var cb = this.dns[d.readUInt16BE(0)], o = 12, i, n = d.readUInt16BE(6), t, l; if (!cb) return;
  function skip() { while (o < d.length && d[o]) { if (d[o] >= 192) { o += 2; return; } o += d[o] + 1; } o++; }
  try { skip(); o += 4; for (i = 0; i < n; i++) { skip(); t = d.readUInt16BE(o); l = d.readUInt16BE(o + 8); if (t === 1 && l === 4) { cb(null, Array.prototype.join.call(d.slice(o + 10, o + 14), '.')); return; } o += 10 + l; } } catch (e) {}
  cb(new Error('Ese nombre no existe'));
};

/* ---- one outgoing TCP connection, as a stream (what tls and http take) ---- */
/* what may be on its way at once: more than a UDP socket holds (some 90 packets, no way to raise it here) is lost in bursts */
var WIN = 320 * 1024, WS = 7;
function Tcp(T, ip, port) {
  Duplex.call(this, { allowHalfOpen: true, highWaterMark: 65536 }); var s = this; s.T = T; s.dst = ip4(ip); s.rport = port; do { T.lport = T.lport > 60000 ? 20000 : T.lport + 1; } while (T.flows[T.lport]); s.lport = T.lport; T.flows[s.lport] = s;
  s.st = 'syn'; s.una = s.nxt = crypto.randomBytes(4).readUInt32BE(0); s.rcv = 0; s.segs = []; s.pend = []; s.ooo = {}; s.oooN = 0; s.held = 0; s.rto = 1000; s.srtt = 0; s.cwnd = 10 * MSS; s.wnd = 65535; s.scale = 0; s.dup = 0; s.acks = 0; s.born = s.heard = Date.now(); s.full = false; s.in = []; s.got = [];
  s.on('finish', function () { s.fin = true; s.flush(); }); s.push2(2, EMPTY);
}
util.inherits(Tcp, Duplex);
['setNoDelay', 'setKeepAlive', 'ref', 'unref'].forEach(function (n) { Tcp.prototype[n] = function () { return this; }; });
Tcp.prototype.setTimeout = function (ms, cb) { this.idle = ms; if (cb) this.once('timeout', cb); return this; };
function diff(a, b) { return (a - b) | 0; }
Tcp.prototype.wire = function (flags, seq, data) {
  var s = this, syn = flags & 2, sk = !syn && s.sack ? Math.min(3, s.got.length) : 0, o = syn ? 32 : 20 + (sk ? 4 + sk * 8 : 0), i, b = new Buffer(o + data.length), w = Math.max(0, WIN - s.held - s.oooN); b.writeUInt16BE(s.lport, 0); b.writeUInt16BE(s.rport, 2); b.writeUInt32BE(seq >>> 0, 4); b.writeUInt32BE(flags & 16 ? s.rcv >>> 0 : 0, 8); b[12] = (o / 4) << 4; b[13] = flags; b.writeUInt16BE(syn ? 65535 : w >> WS, 14); b.writeUInt32BE(0, 16); s.adv = w;
  if (syn) { b[20] = 2; b[21] = 4; b.writeUInt16BE(MSS, 22); b[24] = 3; b[25] = 3; b[26] = WS; b[27] = 1; b[28] = 4; b[29] = 2; b[30] = b[31] = 1; }
  if (sk) { b[20] = b[21] = 1; b[22] = 5; b[23] = 2 + sk * 8; for (i = 0; i < sk; i++) { b.writeUInt32BE(s.got[i][0], 24 + i * 8); b.writeUInt32BE(s.got[i][1], 28 + i * 8); } } data.copy(b, o); if (flags & 16) { s.acks = 0; if (s.ackT) { clearTimeout(s.ackT); s.ackT = null; } } s.T.ip4(6, s.dst, b);
};
Tcp.prototype.push2 = function (flags, data) { var s = this, g = { f: flags, q: s.nxt, d: data, at: Date.now(), n: 1, len: data.length + (flags & 3 ? 1 : 0) }; s.nxt = (s.nxt + g.len) >>> 0; s.segs.push(g); s.wire(flags, g.q, data); };
Tcp.prototype._write = function (d, e, cb) { var s = this; for (var i = 0; i < d.length; i += MSS) s.pend.push(d.slice(i, i + MSS)); s.wcb = cb; s.flush(); };
Tcp.prototype.flush = function () {
  var s = this, cb; if (s.st !== 'open') return; while (s.pend.length && diff(s.nxt, s.una) + s.pend[0].length <= Math.min(s.cwnd, Math.max(s.wnd, MSS))) s.push2(24, s.pend.shift());
  if (!s.pend.length && s.wcb) { cb = s.wcb; s.wcb = null; process.nextTick(cb); } else if (!s.pend.length && s.fin && !s.finSent) { s.finSent = true; s.push2(17, EMPTY); s.over(); }
};
Tcp.prototype._read = function () { var s = this; s.full = false; while (s.in.length && !s.full) { var d = s.in.shift(); s.held -= d === null ? 0 : d.length; if (!s.push(d)) s.full = true; if (d === null) { s.full = true; s.ended = true; s.over(); } } if (s.st === 'open' && s.adv < WIN / 2 && WIN - s.held - s.oooN - s.adv > WIN / 4) s.wire(16, s.nxt, EMPTY); };
Tcp.prototype.take = function (d) { var s = this; if (d !== null) s.held += d.length; s.in.push(d); if (!s.full) s._read(); };
Tcp.prototype.segment = function (b) {
  var s = this, f = b[13], seq = b.readUInt32BE(4), ack = b.readUInt32BE(8), o = (b[12] >> 4) * 4, d = b.slice(o), i, g; s.heard = Date.now();
  if (f & 4) { if (s.st === 'syn' ? ack === s.nxt : Math.abs(diff(seq, s.rcv)) <= WIN) s.destroy(new Error(s.st === 'syn' ? 'Conexión rechazada' : 'Conexión cortada')); return; }
  if (s.st === 'syn') { if ((f & 18) !== 18 || ack !== s.nxt) return; for (i = 20; i < o && b[i];) { if (b[i] === 1) { i++; continue; } if (b[i] === 3) { s.scale = b[i + 2]; } if (b[i] === 4) s.sack = true; if (!b[i + 1]) break; i += b[i + 1]; } s.rcv = (seq + 1) >>> 0; s.una = ack; s.segs = []; s.srtt = Date.now() - s.born; s.wnd = b.readUInt16BE(14); s.st = 'open'; s.wire(16, s.nxt, EMPTY); s.emit('connect'); s.flush(); return; }
  if (f & 2) { s.wire(16, s.nxt, EMPTY); return; }
  if (f & 16) { var a = diff(ack, s.una), wnd = b.readUInt16BE(14) << s.scale; if (a > 0 && diff(ack, s.nxt) <= 0) { s.una = ack; s.dup = 0; while (s.segs.length && diff(ack, (s.segs[0].q + s.segs[0].len) >>> 0) >= 0) { g = s.segs.shift(); if (g.n === 1) { s.srtt = s.srtt ? s.srtt * 0.875 + (Date.now() - g.at) * 0.125 : Date.now() - g.at; s.rto = Math.max(400, Math.min(8000, s.srtt * 3)); } } s.cwnd = Math.min(256 * MSS, s.cwnd + a); }
    else if (!a && !d.length && !(f & 1) && s.segs.length && wnd === s.wnd && ++s.dup === 3) { s.cwnd = Math.max(4 * MSS, s.cwnd / 2); s.again(); } s.wnd = wnd; }
  if (d.length || f & 1) {
    var off = diff(s.rcv, seq), fin = f & 1; if (off > 0) { if (off >= d.length + (fin ? 1 : 0)) { s.wire(16, s.nxt, EMPTY); s.flush(); return; } d = d.slice(off); seq = s.rcv; off = 0; }
    if (off < 0) { if (-off < WIN && s.oooN < WIN && !s.ooo[seq]) { s.ooo[seq] = { d: d, fin: fin }; s.oooN += d.length; s.mark(seq, (seq + d.length) >>> 0); } s.wire(16, s.nxt, EMPTY); s.flush(); return; }
    s.eat(d, fin); var had = false, k; while ((g = s.ooo[s.rcv])) { had = true; delete s.ooo[s.rcv]; s.oooN -= g.d.length; s.eat(g.d, g.fin); }
    if (s.oooN) for (k in s.ooo) if (diff(+k, s.rcv) < 0) { s.oooN -= s.ooo[k].d.length; delete s.ooo[k]; }
    if (s.got.length) s.got = s.got.filter(function (x) { return diff(x[1], s.rcv) > 0; });
    if (s.st === 'dead') return; if (++s.acks >= 2 || fin || had || s.oooN) s.wire(16, s.nxt, EMPTY); else if (!s.ackT) s.ackT = setTimeout(function () { s.ackT = null; if (s.st !== 'dead') s.wire(16, s.nxt, EMPTY); }, 40);
  }
  s.flush(); s.over();
};
/* the stretches had past a gap, the newest first (SACK): the server sends again only what is missing */
Tcp.prototype.mark = function (a, b) { if (a === b) return; this.got = this.got.filter(function (x) { if (diff(x[0], b) > 0 || diff(a, x[1]) > 0) return true; if (diff(x[0], a) < 0) a = x[0]; if (diff(x[1], b) > 0) b = x[1]; return false; }); this.got.unshift([a, b]); };
Tcp.prototype.eat = function (d, fin) { var s = this; if (s.rfin) return; s.rcv = (s.rcv + d.length + (fin ? 1 : 0)) >>> 0; if (d.length) s.take(d); if (fin) { s.rfin = true; s.take(null); } };
Tcp.prototype.again = function () { var g = this.segs[0]; if (!g) return; g.n++; g.at = Date.now(); this.wire(g.f, g.q, g.d); };
Tcp.prototype.timer = function (now) {
  var s = this, g = s.segs[0]; if (s.st === 'syn' && now - s.born > 15000) { s.destroy(new Error('No responde')); return; } if (g && now - g.at > Math.min(16000, s.rto * Math.pow(2, g.n - 1))) { if (g.n > 7) { s.destroy(new Error('Conexión perdida')); return; } s.cwnd = 4 * MSS; s.again(); }
  if (s.finSent && s.heard < now - 30000) { s.destroy(); return; } if (s.idle && now - s.heard > s.idle && !s.told) { s.told = 1; s.emit('timeout'); }
};
Tcp.prototype.over = function () { if (this.rfin && this.ended && this.finSent && !this.segs.length) this.destroy(); };
Tcp.prototype.destroy = Tcp.prototype.destroySoon = function (e) { var s = this; if (s.st === 'dead') return; if (s.st === 'open' && !(s.finSent && s.rfin)) s.wire(20, s.nxt, EMPTY); s.st = 'dead'; clearTimeout(s.ackT); delete s.T.flows[s.lport]; s.in = []; s.ooo = {}; s.segs = []; s.pend = []; s.writable = s.readable = false; process.nextTick(function () { if (e) s.emit('error', e); s.emit('close', !!e); }); };

/* ---- the account: a free WARP device, asked for once and kept by the app ---- */
function register(cb) {
  var k = keypair(), u = urlm.parse(API + '/reg'), body = JSON.stringify({ key: k.pub.toString('base64'), install_id: '', fcm_token: '', tos: new Date().toISOString(), model: 'PC', serial_number: '', locale: 'en_US' }), done = 0;
  function end(e, a) { if (!done) { done = 1; cb(e, a); } }
  var q = (u.protocol === 'http:' ? http : https).request({ host: u.hostname, port: u.port, path: u.path, method: 'POST', ca: CA, headers: { 'Content-Type': 'application/json; charset=UTF-8', 'User-Agent': 'okhttp/3.12.1', 'CF-Client-Version': 'a-6.30-2158', 'Content-Length': Buffer.byteLength(body) } }, function (r) {
    var t = ''; r.setEncoding('utf8'); r.on('data', function (d) { t += d; }); r.on('end', function () { if (r.statusCode !== 200) return end(new Error('Cloudflare respondió ' + r.statusCode));
      try { var j = JSON.parse(t), c = j.config, p = c.peers[0], id = new Buffer(c.client_id || '', 'base64'); end(null, { priv: k.priv.toString('base64'), peer: p.public_key, endpoint: p.endpoint.host || 'engage.cloudflareclient.com:2408', v4: c.interface.addresses.v4, reserved: id.length >= 3 ? id.slice(0, 3).toString('base64') : '' }); } catch (e) { end(new Error('Respuesta de Cloudflare no válida')); } }); });
  q.setTimeout(20000, function () { q.abort(); end(new Error('Cloudflare no responde')); }); q.on('error', end); q.end(body);
}

var W = { t: null, st: 'off', err: null }, starting = [];
/* the account given back once, to who had none; the reply never says one that was already here */
function start(a, cb) {
  if (W.st === 'on') return cb(null); starting.push(cb); if (W.st === 'starting') return; W.st = 'starting'; W.err = null; var fresh = null;
  function end(e) { W.st = e ? 'failed' : 'on'; W.err = e ? String(e.message || e) : null; if (e && W.t) { W.t.close(); W.t = null; } starting.splice(0).forEach(function (c, i) { c(e, i ? null : fresh); }); }
  function go(x) { try { W.t = new Tunnel(x); } catch (e) { return end(new Error('Datos de WARP no válidos')); } W.t.ready(end); }
  if (a && a.priv && a.peer && a.endpoint && a.v4) go(a); else register(function (e, x) { if (e) return end(new Error('Al registrarse en Cloudflare: ' + (e.message || e))); fresh = x; go(x); });
}
function stop() { if (W.t) W.t.close(); W.t = null; W.st = 'off'; W.err = null; }

function local(h) { return !h || /^(localhost|127\.|10\.|192\.168\.|169\.254\.|0\.|172\.(1[6-9]|2\d|3[01])\.)/i.test(h) || /\.local$/i.test(h) || h.indexOf('.') < 0; }
/* one request through the tunnel, redirects followed; cb(error, answer, where it ended, the socket) */
function request(o, cb, hops) {
  var u = urlm.parse(o.url), sec = u.protocol === 'https:', done = 0, s, c, q; hops = hops || 0; if (!/^https?:$/.test(u.protocol || '') || local(u.hostname)) return cb(new Error('Dirección no válida')), noopReq; if (!W.t) return cb(new Error('WARP no está en marcha')), noopReq;
  var h = { abort: function () { done = 1; if (h.inner) h.inner.abort(); if (q) q.abort(); if (c) c.destroy(); if (s) s.destroy(); } }, to = setTimeout(function () { end(new Error('No responde')); }, 25000);
  function end(e, r) { if (done) { if (r) r.resume(); return; } done = 1; clearTimeout(to); if (e) { if (c) c.destroy(); if (s) s.destroy(); } cb(e, r, o.url, s); }
  W.t.lookup(u.hostname, function (e, ip) {
    if (done) return; if (e) return end(e); s = new Tcp(W.t, ip, +u.port || (sec ? 443 : 80)); s.on('error', end); s.once('connect', function () {
      if (done) return; if (!sec) return ask(s); c = tls.connect({ socket: s, servername: u.hostname, ca: CA, rejectUnauthorized: true, ALPNProtocols: ['http/1.1'] }, function () { ask(c); }); c.on('error', end); });
    function ask(k) {
      if (done) return; var hd = { Host: u.host, 'User-Agent': o.headers['user-agent'] || 'Mozilla/5.0', Accept: '*/*', Connection: 'close' }; ['range', 'content-type'].forEach(function (n) { if (o.headers[n]) hd[n] = o.headers[n]; }); if (!o.headers.range) hd['Accept-Encoding'] = 'gzip'; if (o.body && o.body.length) hd['Content-Length'] = o.body.length;
      q = http.request({ method: o.method || 'GET', path: u.path, headers: hd, createConnection: function () { return k; } }, function (r) {
        if ([301, 302, 303, 307, 308].indexOf(r.statusCode) >= 0 && r.headers.location && hops < 8) { if (done) return; done = 1; clearTimeout(to); r.resume(); s.destroy(); h.inner = request({ url: urlm.resolve(o.url, r.headers.location), method: r.statusCode === 307 || r.statusCode === 308 ? o.method : o.method === 'HEAD' ? 'HEAD' : 'GET', headers: o.headers, body: r.statusCode === 307 || r.statusCode === 308 ? o.body : null }, cb, hops + 1); return; }
        end(null, r); });
      q.on('error', end); q.end(o.body && o.body.length ? o.body : undefined);
    }
  }); return h;
}
var noopReq = { abort: function () {} };
/* the app's request (GET /get?u=...) answered with what the address gives through the tunnel */
function proxy(req, res, url, body) {
  var gone = false, h = null, sock = null; res.on('close', function () { gone = true; if (h) h.abort(); if (sock) sock.destroy(); });
  h = request({ url: url, method: req.method, headers: req.headers, body: body }, function (e, r, at, s) {
    sock = s; if (gone) { if (r && s) s.destroy(); return; } if (e) { res.writeHead(502, { 'Content-Type': 'text/plain; charset=utf-8', 'Access-Control-Allow-Origin': '*', 'X-SB-Error': '1' }); res.end(String(e.message || e)); return; }
    var hd = { 'Access-Control-Allow-Origin': '*' }, gz = r.headers['content-encoding'] === 'gzip' && req.method !== 'HEAD'; ['content-type', 'content-range', 'accept-ranges'].forEach(function (n) { if (r.headers[n]) hd[n] = r.headers[n]; }); if (!gz && r.headers['content-length']) hd['content-length'] = r.headers['content-length'];
    res.writeHead(r.statusCode, hd); var out = r; if (gz) { out = r.pipe(zlib.createGunzip()); out.on('error', function () { res.end(); }); } r.on('aborted', function () { res.destroy ? res.destroy() : res.end(); }); out.pipe(res); });
}
module.exports = { busy: function () { return !!W.t && Object.keys(W.t.flows).length > 0; }, start: start, stop: stop, proxy: proxy, state: function () { return { state: W.st, error: W.err }; } };
