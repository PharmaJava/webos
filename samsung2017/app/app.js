/* Stremio Claude for Samsung TVs of 2017 (Tizen 3.0): a web app, as these sets have no .NET for the native one.
   Chromium 47: ES5 only (tests/run.sh checks it). Films play in Samsung's own player (webapis.avplay). */
(function () {
'use strict';
var VERSION = '0.9.0', API = 'https://api.strem.io/api/', LINK = 'https://link.stremio.com/api/';
var D = window.SBD, AV = null; try { AV = window.webapis && window.webapis.avplay || null; } catch (e) {}
function $(id) { return document.getElementById(id); }
function noop() {}

/* ---- kept on the TV ---- */
function get(k, d) { try { var v = localStorage.getItem(k); return v === null ? d : JSON.parse(v); } catch (e) { return d; } }
function set(k, v) { try { localStorage.setItem(k, JSON.stringify(v)); } catch (e) {} }

/* ---- network ---- */
/* straight first; an address that can't be reached goes through Cloudflare WARP (engine/warp.js) for three hours, as in
   the other apps' "when an addon is blocked" */
var via = {}, warpOk = false, warpFail = 0, warpErr = null;
function hostOf(u) { var m = /^https?:\/\/([^\/?#:]+)/i.exec(u); return m ? m[1].toLowerCase() : ''; }
function warpMode() { return get('warpMode', 'auto'); }
function outside(u) { var h = hostOf(u); return !!h && h.indexOf('.') > 0 && !/^(127\.|10\.|192\.168\.|169\.254\.|172\.(1[6-9]|2\d|3[01])\.)/.test(h) && !/\.local$/.test(h); }
function isVia(u) { return outside(u) && (warpMode() === 'always' || warpMode() === 'auto' && via[hostOf(u)] > Date.now()); }
function wrap(u) { return ENG + '/get?u=' + encodeURIComponent(u); }
function warpUp(cb) {
  if (warpMode() === 'off') { cb('apagado'); return; } if (warpOk) { cb(null); return; } if (Date.now() - warpFail < 60000) { cb(warpErr); return; }
  engine(function (e) {
    if (e) { warpFail = Date.now(); warpErr = e; cb(e); return; }
    raw('POST', ENG + '/warp/start', get('warp', null) || {}, function (err, t) {
      var j = null; try { j = JSON.parse(t); } catch (x) {} if (j && j.account) set('warp', j.account);
      if (j && j.state === 'on') { warpOk = true; cb(null); return; }
      warpFail = Date.now(); warpErr = j && j.error || err || 'no arranca'; try { localStorage.removeItem('warp'); } catch (x) {} cb(warpErr);
    }, 45000);
  });
}
function xhr(method, url, body, cb, ms) {
  if (!outside(url)) return raw(method, url, body, cb, ms); var done = 0, bad = null, wait = 1, t, first = isVia(url);
  function end(e, b, x, w) { if (done) return; done = 1; clearTimeout(t); if (x) x.warp = !!w; cb(e, b, x); }
  /* both ways tried and neither worked: the direct one's reason */
  function lost(e, b, x) { bad = bad || [e, b, x]; if (!--wait) end(bad[0], bad[1], bad[2]); }
  function around(again) {
    if (done) return; if (!again) wait++;
    warpUp(function (e) { if (done) return; if (e) { lost('Cloudflare WARP: ' + e); return; }
      raw(method, wrap(url), body, function (err, b, x) { if (done) return; if (x && x.status === 502 && /WARP no est/.test(b || '') && !again) { warpOk = false; around(true); return; }
        if (x && x.status && !(x.status === 502 && b && b.length < 300)) { if (!first) via[hostOf(url)] = Date.now() + 10800000; end(err, b, x, true); } else lost(err && b ? b : err, b, x); }, ms || 25000); });
  }
  if (first) { wait = 0; around(); return null; }
  if (warpMode() === 'auto' && method === 'GET') t = setTimeout(around, 9000);
  return raw(method, url, body, function (e, b, x) { if (x && x.status) { end(e, b, x); return; } if (done) return; clearTimeout(t); if (warpMode() === 'auto' && wait === 1) { bad = [e, b, x]; around(); } lost(e, b, x); }, ms);
}
function raw(method, url, body, cb, ms) {
  var x = new XMLHttpRequest(), done = 0;
  function end(err, j) { if (!done) { done = 1; cb(err, j, x); } }
  try { x.open(method, window.SB_FWD ? window.SB_FWD(url) : url, true); } catch (e) { end('Dirección no válida'); return x; }
  x.timeout = ms || 20000;
  x.onload = function () { end(x.status >= 200 && x.status < 300 ? null : 'El servidor respondió ' + x.status, x.responseText); };
  x.onerror = function () { end('Sin conexión con el servidor'); };
  x.ontimeout = function () { end('El servidor no responde'); };
  if (body) x.setRequestHeader('Content-Type', 'application/json');
  x.send(body ? JSON.stringify(body) : null);
  return x;
}
function json(method, url, body, cb, ms) {
  return xhr(method, url, body, function (err, t) {
    var j = null; if (!err) { try { j = JSON.parse(t); } catch (e) { err = 'Respuesta no válida'; } }
    cb(err, j);
  }, ms);
}
function api(name, body, cb) {
  body.authKey = get('key', null);
  json('POST', API + name, body, function (err, j) {
    if (get('key', null) !== body.authKey) return; /* another account came meanwhile: this answer is the other one's */
    var e = j && j.error;
    if (e && (e.code === 1 || /session does not exist/i.test(e.message || ''))) { signedOut('La sesión ha terminado. Vuelve a entrar.'); return; }
    cb(err || (e && (e.message || 'Error')) || null, j && j.result);
  });
}

/* ---- DOM ---- */
function el(tag, cls, text, parent) {
  var e = document.createElement(tag); if (cls) e.className = cls;
  if (text !== undefined && text !== null) e.textContent = text;
  if (parent) parent.appendChild(e); return e;
}
function pic(url, parent, cls, onfail) {
  if (!url) { if (onfail) onfail(); return null; }
  var i = el('img', cls, null, parent);
  var u = isVia(url) && warpOk ? wrap(url) : url;
  i.onerror = function () { if (u === url && outside(url) && warpMode() !== 'off') { u = wrap(url); warpUp(function (e) { if (!e) i.src = window.SB_FWD ? window.SB_FWD(u) : u; else i.onerror(); }); return; } if (i.parentNode) i.parentNode.removeChild(i); if (onfail) onfail(); };
  i.src = window.SB_FWD ? window.SB_FWD(u) : u; return i;
}
var toastT;
function toast(t) { var e = $('toast'); e.textContent = t; e.classList.remove('hide'); clearTimeout(toastT); toastT = setTimeout(function () { e.classList.add('hide'); }, 5000); }
/* ---- the accent: violet, a platform's own colour on its page, a film's on its page (taken from its picture) ---- */
var ACC = '#9d6dff', accNow = '';
function rgb(h) { return [1, 3, 5].map(function (i) { return parseInt(h.substr(i, 2), 16); }); }
function mix(c, d, k) { return 'rgb(' + c.map(function (v, i) { return Math.round(v + (d[i] - v) * k); }).join(',') + ')'; }
/* app.css has everything in violet; another colour goes straight onto the thing in focus. Never a <style> written here: the TV
   drops it (a packaged app's policy allows only its own files), and 0.4.0 showed no focus at all */
var PAINT = null, PAINTED = [];
function accent(h) {
  h = h || ACC; if (h === accNow) return; accNow = h; PAINT = null;
  if (h !== ACC) { var c = rgb(h), l = (c[0] * 0.3 + c[1] * 0.59 + c[2] * 0.11) / 255, W = [255, 255, 255], B = [0, 0, 0]; PAINT = { bg: 'linear-gradient(to bottom,' + mix(c, W, 0.28) + ',' + mix(c, B, 0.08) + ')', edge: mix(c, W, 0.62), ink: l > 0.36 ? '#14111c' : '#fff' }; }
  if (stack.length && top().focus) tinge(top().focus);
}
function tinge(e) {
  PAINTED.forEach(function (x) { x.style.backgroundImage = x.style.borderColor = x.style.color = ''; }); PAINTED = []; if (!PAINT || !e || !/\b(btn|chip|item|key|set|opt|ico|nav|ob)\b/.test(e.className)) return;
  e.style.backgroundImage = PAINT.bg; e.style.borderColor = PAINT.edge; e.style.color = PAINT.ink; PAINTED.push(e);
}
/* the liveliest colour of a picture that lets itself be read (Metahub's do) */
function tint(url, cb) {
  if (!url) return; var i = new Image(); i.crossOrigin = 'anonymous';
  i.onload = function () { try { var c = document.createElement('canvas'), x, d, k, b = {}, best = null; c.width = 32; c.height = 18; x = c.getContext('2d'); x.drawImage(i, 0, 0, 32, 18); d = x.getImageData(0, 0, 32, 18).data;
    for (k = 0; k < d.length; k += 4) { var r = d[k], g = d[k + 1], bl = d[k + 2], M = Math.max(r, g, bl), m = Math.min(r, g, bl), s = M ? (M - m) / M : 0; if (s < 0.3 || M < 70) continue;
      var h = M === r ? (g - bl) / (M - m) : M === g ? 2 + (bl - r) / (M - m) : 4 + (r - g) / (M - m), q = Math.round((h + 6) % 6 * 2) % 12, w = s * M, o = b[q] = b[q] || [0, 0, 0, 0]; o[0] += r * w; o[1] += g * w; o[2] += bl * w; o[3] += w; if (!best || o[3] > best[3]) best = o; }
    if (!best || best[3] < 2500) return; var a = [best[0] / best[3], best[1] / best[3], best[2] / best[3]], up = 225 / Math.max(a[0], a[1], a[2]); cb('#' + a.map(function (v) { return ('0' + Math.min(255, Math.round(v * up)).toString(16)).slice(-2); }).join('')); } catch (e) {} };
  i.src = window.SB_FWD ? window.SB_FWD(url) : url;
}
function icon(n, parent, cls) { var e = el('span', cls || 'i', null, parent); e.innerHTML = D.icons[n] || ''; return e; } /* (our own drawings, from data.js) */

/* ---- screens and the remote's focus: groups (.g) of focusable things (.f); a grid has data-cols; g._left / g._right
   say where the edge leads ---- */
var stack = [];
function screen(build, root, over) {
  if (root) { stack.forEach(function (s) { s.dead = 1; if (s.close) s.close(); }); stack = []; $('ui').textContent = ''; }
  else if (stack.length && !over) top().el.classList.add('hide');
  var s = { el: el('div', 'scr' + (over ? ' over' : ''), null, $('ui')), focus: null, sy: 0 }; stack.push(s);
  build(s); accent(s.acc); if (!s.focus) focusFirst(s); return s;
}
function top() { return stack[stack.length - 1]; }
function back() {
  if (stack.length < 2) { var h = top(); if (h.onroot && h.onroot()) return; exitAsk(); return; }
  var s = stack.pop(); s.dead = 1; if (s.close) s.close(); s.el.parentNode.removeChild(s.el);
  var t = top(); t.el.classList.remove('hide'); accent(t.acc); see(t); if (t.onback) t.onback();
}
var exitAt = 0;
function exitAsk() {
  if (Date.now() - exitAt < 3000) { try { window.tizen.application.getCurrentApplication().exit(); } catch (e) {} return; }
  exitAt = Date.now(); toast('Pulsa Atrás otra vez para salir');
}
function group(parent, cls, cols) { var g = el('div', 'g ' + (cls || ''), null, parent); if (cols) g.setAttribute('data-cols', cols); return g; }
function act(e, fn) { e.classList.add('f'); e._go = fn; return e; }
function items(g) { return Array.prototype.slice.call(g.querySelectorAll('.f')); }
function groupOf(e) { while (e && !(e.classList && e.classList.contains('g'))) e = e.parentNode; return e; }
function focus(e, s) {
  s = s || top(); if (!e) return;
  if (s.focus) { s.focus.classList.remove('focus'); if (s.focus.blur && s.focus !== e) s.focus.blur(); }
  s.focus = e; e.classList.add('focus'); tinge(e); var g = groupOf(e); g._last = e;
  scrollTo(s, g, e); if (g._onfocus) g._onfocus(e); if (s.onfocus) s.onfocus(e, g);
}
function focusFirst(s) { var e = s.el.querySelector('.f.def') || s.el.querySelector('.f'); if (e) focus(e, s); }
function offTop(e, root) { var y = 0; while (e && e !== root) { y += e.offsetTop; e = e.offsetParent; } return y; }
function scrollTo(s, g, e) {
  if (g.classList.contains('strip')) { var l = items(g), i = l.indexOf(e), x = i > 1 ? l[i - 1].offsetLeft - l[0].offsetLeft : 0; g.style.transform = x ? 'translateX(' + -x + 'px)' : 'none'; if (g._pics) g._pics(i); }
  var b = g; while (b && !(b.classList && b.classList.contains('scroll'))) b = b.parentNode; if (!b || b === document) return;
  var cur = b._y || 0, box = b.parentNode.offsetHeight;
  if (s.snap && g._box) cur = offTop(g._box[0], b); /* a page of rows: the row in focus always at the same place */
  else { var y = offTop(e, b), h = e.offsetHeight, m = s.up || 150; if (y + h + 60 - cur > box) cur = y + h + 60 - box; if (y - m < cur) cur = Math.max(0, y - m); }
  b._y = cur; b.style.transform = cur ? 'translateY(' + -cur + 'px)' : 'none'; if (s.bar && !s.snap) s.bar.style.opacity = cur > 40 ? 0 : 1;
}
function see(s) { if (s && s.focus && document.contains(s.focus)) scrollTo(s, groupOf(s.focus), s.focus); }
function enter(t, dir) { var tl = items(t); if (!tl.length) return false; focus(t._last && tl.indexOf(t._last) >= 0 ? t._last : +t.getAttribute('data-cols') && dir === 'U' ? tl[tl.length - 1] : tl[0]); return true; }
function move(dir) {
  var s = top(), e = s.focus; if (!e || !document.contains(e)) { focusFirst(s); return; }
  var g = groupOf(e), l = items(g), i = l.indexOf(e), cols = +g.getAttribute('data-cols') || 0, k;
  if (dir === 'L' || dir === 'R') {
    var n = i + (dir === 'R' ? 1 : -1), side = g[dir === 'R' ? '_right' : '_left'], edge = cols === 1 || cols && Math.floor(n / cols) !== Math.floor(i / cols) || !l[n]; if (g._keys && i > 35 && n > 35 && l[n]) edge = false;
    if (!edge) focus(l[n]); else if (side) { var t = side(); if (t) enter(t, dir); } return;
  }
  if (g._keys && dir === 'D' && i > 29 && i < 36) { focus(l[36 + (i - 30 >> 1)]); return; } if (g._keys && dir === 'U' && i > 35) { focus(l[30 + (i - 36) * 2]); return; }
  if (cols) { k = i + (dir === 'D' ? cols : -cols); if (dir === 'D' && !l[k] && Math.floor(i / cols) < Math.floor((l.length - 1) / cols)) k = l.length - 1; if (l[k] && !(g._keys && k > 35 && i > 35)) { focus(l[k]); return; } }
  var gs = Array.prototype.slice.call(s.el.querySelectorAll('.g')).filter(function (q) { return items(q).length && (q.getAttribute('data-side') || '') === (g.getAttribute('data-side') || ''); }), q = gs[gs.indexOf(g) + (dir === 'D' ? 1 : -1)]; if (!q && dir === 'U' && !g.classList.contains('top')) q = s.el.querySelector('.top'); if (q) enter(q, dir);
}

/* ---- people: several on one account, as on the LG. The first one ("main") keeps the account's own library; the others
   have theirs on this TV. Codes and faces stay on this TV too ---- */
var PALS = ['#F3E6D0', '#F6B89A', '#E7B3B0', '#CDBDEB', '#9CCFF2', '#8FD9B6', '#F5D77A', '#4B3A86', '#1E4D4F', '#3E5A3A', '#3C5A80', '#44475A', '#FF8A80', '#FFB74D', '#DCE775', '#4DD0E1', '#7986CB', '#F48FB1', '#A1887F', '#2B2B3A'], PR = null, chosen = 0;
function people() {
  if (!PR) { PR = get('prof', null); if (!PR || !PR.list || !PR.list.length) { PR = { owner: get('email', ''), active: 'main', list: [{ id: 'main', name: firstName(get('email', '')), k: 0, c: 0 }] }; set('prof', PR); } }
  return PR;
}
function firstName(mail) { var n = (mail || '').split('@')[0].split(/[._+-]/)[0].slice(0, 12) || 'Yo'; return n.charAt(0).toUpperCase() + n.slice(1); }
function keepPeople() { set('prof', PR); }
function me() { var p = people(), i; for (i = 0; i < p.list.length; i++) if (p.list[i].id === p.active) return p.list[i]; return p.list[0]; }
function kid() { return !!me().kids; }
/* another account signs in: the people of the one before are put away, not lost */
function ownerIs(mail) { var p = people(); if (!mail || p.owner === mail) return; if (p.owner) { set('prof:' + p.owner, p); PR = get('prof:' + mail, null); if (PR) { set('prof', PR); return; } try { localStorage.removeItem('prof'); } catch (e) {} people(); } else { p.owner = mail; if (p.list[0].name === 'Yo') p.list[0].name = firstName(mail); keepPeople(); } }
function hashPin(salt, pin) { var h = 2166136261, i, j, t = salt + '|' + pin; for (j = 0; j < 500; j++) for (i = 0; i < t.length; i++) h = Math.imul(h ^ t.charCodeAt(i), 16777619) >>> 0; return h.toString(16); }
function face(p, parent, cls) { var f = el('div', 'face ' + (cls || ''), null, parent), i = el('i', '', null, f); i.style.backgroundColor = PALS[p.c % 20]; i.style.backgroundPosition = (p.k % 6) * 20 + '% ' + Math.floor(p.k / 6) * 50 + '%'; return f; }
function whos(edit) {
  screen(function (s) {
    s.el.className += ' whos'; s.who = 1; el('div', 'q', edit ? 'Editar perfiles' : '¿Quién está viendo?', s.el); var p = people(), g = group(s.el, 'faces');
    p.list.forEach(function (x) { var w = act(el('div', 'who' + (x.id === p.active ? ' def' : ''), null, g), function () { if (edit) guard(function () { if (x.pin && !people().list[0].pin) askPin('PIN de ' + x.name, x, function () { editor(x); }); else editor(x); }); else choose(x); }); var f = face(x, w); if (edit) f.appendChild(pen()); else if (x.pin) f.appendChild(lock()); el('div', 'l', x.name, w); if (x.kids) el('div', 'kidt', 'INFANTIL', w); });
    if (p.list.length < 5) { var a = act(el('div', 'who', null, g), function () { guard(function () { editor(null); }); }); icon('plus', a, 'add').style.display = 'block'; el('div', 'l', 'Añadir', a); }
    var u = group(s.el, 'under'); act(el('span', 'btn', edit ? 'Listo' : 'Editar perfiles', u), function () { whos(!edit); }); if (!edit) act(el('span', 'btn', 'Cambiar de cuenta', u), function () { accounts(); }); s.onroot = function () { if (edit) { whos(); return true; } if (s.from && !me().pin) { board('home'); return true; } return false; }; s.from = chosen; s.onback = function () { whos(edit); };
  }, true);
}
function pen() { var u = el('u'); u.innerHTML = '<svg viewBox="0 0 24 24"><path d="M3 17.25V21h3.75L17.8 9.94l-3.75-3.75L3 17.25zM20.7 7.04a1 1 0 000-1.41l-2.34-2.34a1 1 0 00-1.41 0l-1.83 1.83 3.75 3.75 1.83-1.83z"/></svg>'; return u; }
function lock() { var u = el('u'); u.innerHTML = '<svg viewBox="0 0 24 24"><path d="M18 8h-1V6A5 5 0 007 6v2H6a2 2 0 00-2 2v10a2 2 0 002 2h12a2 2 0 002-2V10a2 2 0 00-2-2zM9 6a3 3 0 016 0v2H9V6z"/></svg>'; return u; }
/* with a code on the first profile, nobody else makes, changes or deletes one */
function guard(fn) { var m = people().list[0]; if (m.pin) askPin('PIN de ' + m.name, m, fn); else fn(); }
function choose(x) {
  function go() { var p = people(); p.active = x.id; chosen = 1; keepPeople(); lib = {}; var s = screen(function (s) { s.el.className += ' whos'; var f = face(x, s.el); f.style.cssText = 'position:absolute;left:830px;top:380px;width:260px;height:260px'; }, true), done = 0;
    function on() { if (!done && !s.dead) { done = 1; board('home'); } } syncLib(function () { if (!done) on(); else if (stack.length === 1 && top().tab === 'home') board('home'); else if (stack[0]) stack[0].stale = 1; }); setTimeout(on, 6000); }
  if (x.pin) askPin('PIN de ' + x.name, x, go); else go();
}
var wrong = get('wrong', 0), shutTill = Math.min(get('shut', 0), Date.now() + 30000);
function misses(n) { wrong = n; if (n >= 5) { wrong = 0; shutTill = Date.now() + 30000; set('shut', shutTill); } set('wrong', wrong); }
function askPin(title, x, fn, lost) { pinPad(title, function (v, bad) { if (Date.now() < shutTill) { bad('Espera ' + Math.ceil((shutTill - Date.now()) / 1000) + ' s'); return; } var a = x.pin.split('$'); if (hashPin(a[0], v) === a[1]) { misses(0); back(); fn(); } else { misses(wrong + 1); bad('PIN incorrecto'); } }, false, lost); }
/* must: no way back without one. lost: a button under it for who forgot the PIN */
function pinPad(title, cb, must, lost) {
  screen(function (s) {
    s.el.className += ' whos'; var q = el('div', 'q', title, s.el), w = el('div', 'pin', null, s.el), d = el('div', 'dots', '', w), v = '', box = group(w, 'pinbox', 3); w.style.top = '380px';
    function show() { d.textContent = '●●●●'.slice(0, v.length) + '○○○○'.slice(v.length); } show();
    s.digit = function (n) { if (v.length > 3) return; q.textContent = title; v += n; show(); if (v.length === 4) setTimeout(function () { var x = v; v = ''; if (!s.dead) cb(x, function (why) { q.textContent = why; show(); }); }, 150); };
    '123456789'.split('').concat('del', '0').forEach(function (n) { var k = act(el('span', 'key', n === 'del' ? '⌫' : n, box), function () { if (n === 'del') { v = v.slice(0, -1); show(); } else s.digit(n); }); if (n === '5') k.className += ' def'; });
    if (lost) act(el('span', 'btn lost', 'He olvidado el PIN', group(w)), lost); if (must) s.onroot = function () { toast('Esta cuenta necesita un PIN para poder cambiar entre cuentas'); return true; };
  }, must);
}
function newPin(title, cb, must) { pinPad(title, function (v) { if (!must) back(); pinPad('Repite el PIN', function (w, bad) { if (w !== v) { bad('No coincide. Repítelo'); return; } var salt = Math.random().toString(36).slice(2, 10); if (!must) back(); cb(salt + '$' + hashPin(salt, v)); toast('PIN guardado'); }, must); }, must); }
/* ---- several Stremio accounts on this TV, each entered with its PIN: { m: address, key, addons, pin, name, k, c }. The one in
   use is the one in 'key', 'addons', 'email' and 'prof', as always; each one's people wait in 'prof:<address>'. A change
   is written down first ('sw') and made again at the next start if the TV goes off halfway ---- */
function accts() { return get('accts', []) || []; }
function acctOf(mail) { return accts().filter(function (a) { return a.m === mail; })[0]; }
function acctSet(mail, o) { var l = accts(), a = l.filter(function (x) { return x.m === mail; })[0], k; if (!a) { if (l.length > 4) return false; a = { m: mail }; l.push(a); } for (k in o) a[k] = o[k]; set('accts', l); return JSON.stringify(accts()) === JSON.stringify(l); }
function drop(k) { try { localStorage.removeItem(k); } catch (e) {} }
function mailNow() { return get('key', null) ? get('email', '') : ''; }
/* the one in use, kept on the list as it is now. false: no room, nothing changed */
function keepAcct() { var m = mailNow(), x; if (!m) return !get('key', null); ownerIs(m); x = people().list[0]; return acctSet(m, { key: get('key', null), addons: addons(), name: x.name, k: x.k, c: x.c }); }
function away() { if (P) stop(true); if (!keepAcct()) { toast('No hay espacio en la TV para más cuentas'); return false; } chosen = 0; lib = {}; drop('key'); drop('addons'); drop('email'); return true; }
function bring(mail) { var a = acctOf(mail); if (!a || !a.key) return false; set('sw', mail); set('email', mail); if (a.addons && a.addons.length) set('addons', a.addons); else drop('addons'); ownerIs(mail); set('key', a.key); drop('sw'); return true; }
function enter1(a) { if (mailNow() === a.m) { whos(); return; } if (!a.key) { if (!away()) return; login(); toast('Vuelve a iniciar sesión como ' + a.m); return; } if (!away()) return; bring(a.m); start(); }
/* a sign-in just answered: whose it is is known before anything of it is loaded */
function signIn(mail, key) { var a = acctOf(mail); if (a || accts().length) { var o = { key: key }; if (forgot === mail) o.pin = ''; if (!acctSet(mail, o)) { toast('No hay espacio en la TV para más cuentas'); accounts(); return; } } forgot = ''; if (a) bring(mail); else { drop('addons'); set('email', mail); ownerIs(mail); set('key', key); } chosen = 0; lib = {}; if (accts().length) keepAcct(); start(true); }
function needPin() { var a = acctOf(mailNow()); return accts().length > 1 && a && !a.pin; }
var forgot = '';
function acctPin(a, fn) { askPin('PIN de la cuenta de ' + a.name, a, fn, function () { forgot = a.m; if (!away()) return; login(); toast('Inicia sesión con ' + a.m + ' para elegir un PIN nuevo'); }); }
/* leaving the one in use (or taking it off) from a child's profile asks a grown-up's PIN */
function acctGuard(always, fn) { var a = acctOf(mailNow()); if (a && a.pin && (always || kid())) acctPin(a, fn); else if (mailNow()) guard(fn); else fn(); }
function forget(mail) { /* everything of an account kept on this TV */
  var now = mailNow() === mail, a = acctOf(mail), key = now ? get('key', null) : a && a.key, p = now || people().owner === mail ? people() : get('prof:' + mail, null);
  if (key) json('POST', API + 'logout', { authKey: key }, noop); if (now) { if (P) stop(true); chosen = 0; lib = {}; drop('key'); drop('addons'); drop('email'); }
  var l = accts().filter(function (x) { return x.m !== mail; }); if (l.length) set('accts', l); else drop('accts');
  (p && p.list || []).forEach(function (x) { if (x.id !== 'main') { drop('lib_' + x.id); drop('last_' + x.id); } }); drop('last_main:' + mail); drop('prof:' + mail); if (PR && PR.owner === mail) { drop('prof'); PR = null; }
}
function accounts(del) {
  if (!keepAcct()) toast('No hay espacio en la TV para más cuentas');
  screen(function (s) {
    s.el.className += ' whos'; var q = el('div', 'q', del ? '¿Qué cuenta quitas de esta TV?' : 'Cuentas de Stremio', s.el), box = el('div', 'accs', null, s.el), g = group(box, '', 1), l = accts(), on = mailNow(); q.style.top = '110px';
    el('div', 'note', del ? 'Se borran de esta TV sus perfiles y lo que han visto. La cuenta de Stremio sigue como está.' : 'Cada una con sus addons, sus perfiles y su historial', box).style.textAlign = 'center'; box.insertBefore(box.lastChild, g);
    l.forEach(function (a) { var sure = 0, r = act(row1(g, a.name || a.m, a.m, a.m === on ? 'En uso' : a.pin ? 'Con PIN' : ''), function () {
      if (!del) { if (a.m === on) whos(); else if (a.pin && a.key) acctPin(a, function () { enter1(a); }); else enter1(a); return; }
      function go() { if (!sure) { sure = 1; toast('Pulsa otra vez para quitar ' + a.m); setTimeout(function () { sure = 0; }, 6000); return; } forget(a.m); toast('Cuenta quitada de esta TV'); if (accts().length) accounts(); else if (mailNow()) whos(); else login(); }
      if (sure || !a.pin) { if (sure || a.m !== on) go(); else acctGuard(true, go); } else acctPin(a, go); });
      r.className += ' acc'; face({ k: a.k || 0, c: a.c || 0 }, r); if (!del && a.m !== on && !g._d) { g._d = 1; r.className += ' def'; } });
    if (!del && l.length < 5) act(row1(g, 'Añadir otra cuenta', 'Inicias sesión una vez; después, solo su PIN', ''), function () { acctGuard(false, function () { var a = acctOf(mailNow()); function go() { if (away()) login(); } if (a && !a.pin) newPin('Elige un PIN de 4 cifras para la cuenta de ' + a.name, function (p) { acctSet(a.m, { pin: p }); go(); }); else go(); }); });
    if (l.length) act(row1(g, del ? 'No quitar ninguna' : 'Quitar una cuenta de esta TV', del ? '' : 'Borra de esta TV todo lo suyo', ''), function () { accounts(!del); });
    s.onroot = function () { if (del) { accounts(); return true; } if (mailNow()) { whos(); return true; } return false; };
  }, true);
}
/* the TV's own remote has no letters: a keyboard of ours, as Search's */
function keyboard(parent, get0, put, names) {
  var g = group(parent, 'kbd', 6), ks = (names ? 'ABCDEFGHIJKLMNÑOPQRSTUVWXYZÁÉÍÓÚ1234' : 'ABCDEFGHIJKLMNOPQRSTUVWXYZ1234567890').split(''); g._keys = 1;
  ks.forEach(function (c) { act(el('span', 'key', c, g), function () { put(get0() + c); }); });
  act(el('span', 'key w', 'Espacio', g), function () { if (get0() && !/ $/.test(get0())) put(get0() + ' '); }); act(el('span', 'key w', '⌫', g), function () { put(get0().slice(0, -1)); }); act(el('span', 'key w', 'Borrar', g), function () { put(''); }); return g;
}
function nice(t) { return t.toLowerCase().replace(/(^|\s)(\S)/g, function (m, a, b) { return a + b.toUpperCase(); }); }
function editor(x) {
  var fresh = !x, p = people(); if (fresh) { var n = p.list.length; x = { id: 'p' + Date.now().toString(36), name: '', k: (n * 3 + 1) % 16, c: (n * 5 + 3) % 20 }; }
  function keep() { if (!fresh) keepPeople(); }
  screen(function (s) {
    s.el.className += ' whos'; var L = el('div', 'edl', null, s.el), R = el('div', 'edr', null, s.el), b = el('div', 'scroll', null, R); s.up = 60;
    function left() { L.textContent = ''; face(x, L); el('div', 'l', x.name || 'Nuevo perfil', L); if (x.kids) el('div', 'kidt', 'PERFIL INFANTIL', L); }
    function sect(t) { el('div', 'rowt', t, b).style.marginTop = '14px'; }
    function draw(at) {
      left(); b.textContent = ''; s.focus = null; var g = group(b, '', 1), o = act(row1(g, 'Nombre', '', x.name || 'Escribir'), name); if (at === 'name' || !at) o.className += ' def';
      sect('Personaje'); var gk = group(b, '', 8); for (var i = 0; i < 16; i++) (function (i) { var e = act(el('span', 'pick' + (x.k === i ? ' on' : ''), null, gk), function () { mark(gk, i); x.k = i; keep(); left(); }); face({ k: i, c: x.c }, e); if (x.k === i) gk._last = e; })(i);
      sect('Color'); var gc = group(b, '', 10); for (i = 0; i < 20; i++) (function (i) { var e = act(el('span', 'pick small' + (x.c === i ? ' on' : ''), null, gc), function () { mark(gc, i); x.c = i; keep(); left(); items(gk).forEach(function (q) { q.querySelector('i').style.backgroundColor = PALS[i]; }); }); var f = el('div', 'face', null, e); f.style.background = PALS[i]; if (x.c === i) gc._last = e; })(i);
      sect(''); g = group(b, '', 1);
      if (x.id !== 'main') { var kd = act(el('div', 'opt', null, g), function () { x.kids = !x.kids; keep(); draw('kids'); }); el('div', '', 'Perfil infantil', kd); el('div', 'd', 'Solo películas y series para niños en Inicio, Películas, Series, plataformas y Buscar', kd); el('i', '', null, el('span', 'sw' + (x.kids ? ' on' : ''), null, kd)); if (at === 'kids') kd.className += ' def'; }
      var pn = act(row1(g, x.pin ? 'Quitar el PIN' : 'Poner un PIN', x.id === 'main' ? 'También se pedirá para crear, cambiar o borrar perfiles. Así un perfil infantil no puede dejar de serlo' : 'Se pedirá al elegir este perfil', x.pin ? 'Con PIN' : 'Sin PIN'), function () {
        if (x.pin) { delete x.pin; keep(); draw('pin'); return; } pinPad('Escribe un PIN de 4 cifras', function (v) { back(); pinPad('Repite el PIN', function (w, bad) { if (w !== v) { bad('No coincide. Repítelo'); return; } var salt = Math.random().toString(36).slice(2, 10); x.pin = salt + '$' + hashPin(salt, v); back(); keep(); draw('pin'); toast('PIN guardado'); }); }); }); if (at === 'pin') pn.className += ' def';
      act(row1(g, fresh ? 'Crear perfil' : 'Listo', '', ''), function () { if (fresh) { if (!x.name) { toast('Primero escribe un nombre'); name(); return; } if (p.list.length < 5) { p.list.push(x); keepPeople(); } } whos(!fresh); });
      if (!fresh && x.id !== 'main') { var sure = 0, dl = act(row1(g, 'Borrar este perfil', '', ''), function () { if (!sure) { sure = 1; dl.firstChild.textContent = 'Pulsa otra vez para borrarlo, con lo que ha visto'; setTimeout(function () { sure = 0; if (dl.firstChild) dl.firstChild.textContent = 'Borrar este perfil'; }, 5000); return; } p.list = p.list.filter(function (q) { return q !== x; }); if (p.active === x.id) { p.active = 'main'; chosen = 0; lib = {}; } keepPeople(); try { localStorage.removeItem('lib_' + x.id); localStorage.removeItem('last_' + x.id); } catch (e) {} whos(true); }); }
      focusFirst(s);
    }
    function mark(g, i) { items(g).forEach(function (e, j) { e.classList[i === j ? 'add' : 'remove']('on'); }); }
    function name() { screen(function (t) { t.el.className += ' whos'; el('div', 'q', 'Nombre del perfil', t.el).style.top = '120px'; var w = el('div', '', null, t.el), v = x.name.toUpperCase(), d; w.style.cssText = 'position:absolute;left:684px;top:260px;width:552px'; d = el('div', 'typed', v ? nice(v) : 'Nombre', w); keyboard(w, function () { return v; }, function (n) { v = n.slice(0, 12); d.textContent = v ? nice(v) : 'Nombre'; }, true); var g = group(w); g.style.marginTop = '20px'; act(el('span', 'btn', 'Guardar', g), function () { v = nice(v.trim()); if (!v) { toast('Escribe un nombre'); return; } x.name = v; keep(); back(); draw('name'); }); }); }
    draw();
  });
}
function row1(g, t, d, v) { var o = el('div', 'opt', null, g); el('div', '', t, o); if (d) el('div', 'd', d, o); if (v) el('div', 'v', v, o); return o; }

/* ---- addons ---- */
function addons() { return get('addons', []) || []; }
function base(a) { return String(a.transportUrl || '').replace(/\/manifest\.json(\?.*)?$/, ''); }
function serves(a, res, type, id) {
  var m = a.manifest || {}, r = m.resources || [], i, x, types, pre;
  for (i = 0; i < r.length; i++) {
    x = r[i]; if ((x.name || x) !== res) continue;
    types = x.types || m.types; pre = x.name && x.idPrefixes ? x.idPrefixes : m.idPrefixes;
    if (types && types.indexOf(type) < 0) return false;
    return !pre || !pre.length || pre.some(function (p) { return id.indexOf(p) === 0; });
  }
  return false;
}
function ask(a, res, type, id, extra, cb, ms) {
  var u = base(a) + '/' + res + '/' + encodeURIComponent(type) + '/' + encodeURIComponent(id), k, p = [];
  for (k in extra) if (extra.hasOwnProperty(k)) p.push(k + '=' + encodeURIComponent(extra[k]));
  return json('GET', u + (p.length ? '/' + p.join('&') : '') + '.json', null, cb, ms || 25000);
}
function extraOf(c, name) { return (c.extra || []).filter(function (e) { return e.name === name; })[0] || ((c.extraSupported || []).indexOf(name) >= 0 ? { name: name, isRequired: (c.extraRequired || []).indexOf(name) >= 0 } : null); }
function needs(c, but) { return (c.extra || []).some(function (e) { return e.isRequired && e.name !== but; }) || (c.extraRequired || []).some(function (n) { return n !== but; }); }
function catalogs(type, search) {
  var out = [];
  addons().forEach(function (a) { ((a.manifest || {}).catalogs || []).forEach(function (c) {
    if (type && c.type !== type) return;
    if (search ? extraOf(c, 'search') && !needs(c, 'search') : !needs(c)) out.push({ a: a, c: c });
  }); });
  return out;
}
function typeName(t) { return { movie: 'Películas', series: 'Series', channel: 'Canales', tv: 'TV en directo' }[t] || t; }
function catName(x) { var n = x.c.name || x.c.id; n = { Popular: 'Popular', New: 'Novedades', Featured: 'Destacado' }[n] || n; return n + ' · ' + typeName(x.c.type); }
function syncAddons(cb) {
  api('addonCollectionGet', { update: true }, function (err, r) {
    if (!err && r && r.addons && r.addons.length) { set('addons', r.addons); cb(null); } else cb(err || 'La cuenta no tiene addons');
  });
}

/* ---- library: the first person's is the account's own, so a film goes on where it was on any device; the others' stay on
   this TV and never reach the account ---- */
var lib = {}, changes = 0;
function own() { return me().id === 'main'; }
function syncLib(cb) {
  var id = me().id, key = get('key', null); if (id !== 'main') { lib = get('lib_' + id, {}) || {}; cb(null); return; }
  api('datastoreGet', { collection: 'libraryItem', ids: [], all: true }, function (err, r) {
    if (me().id !== id || get('key', null) !== key) return; if (!err && r && r.forEach) { lib = {}; r.forEach(function (i) { if (i && i._id) lib[i._id] = i; }); } cb(err);
  });
}
function putLib(it) { it._mtime = new Date().toISOString(); lib[it._id] = it; changes++; if (!own()) { if (kid()) it._kid = 1; set('lib_' + me().id, lib); return; } api('datastorePut', { collection: 'libraryItem', changes: [it] }, noop); }
function newItem(m) {
  var now = new Date().toISOString();
  return { _id: m.id, name: m.name || '', type: m.type, poster: m.poster || '', posterShape: m.posterShape || 'poster', removed: true, temp: true, _ctime: now, _mtime: now,
    state: { lastWatched: now, timeWatched: 0, timeOffset: 0, overallTimeWatched: 0, timesWatched: 0, flaggedWatched: 0, duration: 0, video_id: '', watched: '', noNotif: false },
    behaviorHints: { defaultVideoId: null, featuredVideoId: null, hasScheduledVideos: false } };
}
/* the account's copy as it is now, changed and sent back; not sent when it could not be read, so nothing is overwritten */
function readItem(m, cb) {
  if (!own()) { cb(null, lib[m.id] || newItem(m)); return; }
  var key = get('key', null); /* the answer is nobody else's: not used once another person or account is on */
  api('datastoreGet', { collection: 'libraryItem', ids: [m.id], all: false }, function (err, r) { if (!own() || get('key', null) !== key) return; if (err || !r) cb(err || 'Error'); else cb(null, r[0] || newItem(m)); });
}
function changeLib(m, fn, cb) { readItem(m, function (err, it) { if (err) { if (cb) cb(err); return; } if (!it.state) it.state = newItem(m).state; fn(it); putLib(it); if (cb) cb(null, it); }); }
/* on a child's profile, only what was seen or saved as a child */
function allowed(i) { return !kid() || i._kid || !!KNOWN[i._id]; }
function inLib(id) { return !!(lib[id] && !lib[id].removed); }
function frac(it) { var s = it && it.state || {}; return s.duration > 0 ? Math.min(1, s.timeOffset / s.duration) : 0; }
function going() {
  return Object.keys(lib).map(function (k) { return lib[k]; }).filter(function (i) { return (!i.removed || i.temp) && i.type !== 'other' && i.state && i.state.timeOffset > 0 && frac(i) < 0.96 && allowed(i); })
    .sort(function (a, b) { return Date.parse(b._mtime) - Date.parse(a._mtime); }).slice(0, 20);
}
/* ---- where the rows come from: the account's addons, and JustWatch's public catalogue of each platform for this country,
   in Spanish (as the LG: core/jwrank.c). A row: { t, sub, look, load(skip, cb(err, titles, more)) } ---- */
var JW = 'https://apis.justwatch.com/graphql', JF = 'content(country:$c,language:$l){title shortDescription originalReleaseYear runtime ageCertification genres{shortName} posterUrl backdrops{backdropUrl} externalIds{imdbId} scoring{imdbScore}}';
var GEN = { act: 'Acción', ani: 'Animación', cmy: 'Comedia', crm: 'Crimen', doc: 'Documental', drm: 'Drama', fnt: 'Fantasía', hst: 'Historia', hrr: 'Terror', fml: 'Familiar', msc: 'Música', trl: 'Suspense', rma: 'Romance', scf: 'Ciencia ficción', spt: 'Deportes', war: 'Guerra', wsn: 'Western', rly: 'Telerrealidad' };
var GENEN = { Action: 'Acción', Adventure: 'Aventura', Animation: 'Animación', Comedy: 'Comedia', Crime: 'Crimen', Documentary: 'Documental', Family: 'Familiar', Fantasy: 'Fantasía', History: 'Historia', Horror: 'Terror', Mystery: 'Misterio', Romance: 'Romance', 'Sci-Fi': 'Ciencia ficción', Thriller: 'Suspense', War: 'Guerra', Music: 'Música', Sport: 'Deportes', Biography: 'Biografía' };
function region() { return get('geo', 'ES') || 'ES'; }
function jwImg(p, size) { return p ? 'https://images.justwatch.com' + p.replace('{profile}', size).replace('{format}', 'jpg') : ''; }
var KNOWN = {}; D.known.forEach(function (k) { KNOWN[k[0]] = k; });
/* for a child: a family title, rated for all ages (7 at most), none of fear, crime or war; a series, a cartoon or a documentary too.
   One with no rating is left out. The children's titles known to the app always pass */
function rated(c) { return /^(APTA|ATP|TP|AL|ALL|T|U|G|PG|TV-?Y7?|TV-?G|L|0\+?|[3-7]\+?)$/i.test(c || '') || c === 'A' && region() === 'ES'; }
function forKids(c, type) { var g = (c.genres || []).map(function (x) { return x.shortName; }), id = (c.externalIds || {}).imdbId; if (KNOWN[id]) return true; function h(x) { return g.indexOf(x) >= 0; } return h('fml') && rated(c.ageCertification) && !h('hrr') && !h('trl') && !h('crm') && !h('war') && (type !== 'series' || h('ani') || h('doc')); }
/* Cinemeta tells no ages: only cartoons */
function forKidsCm(m) { var g = m.genres || m.genre || []; if (KNOWN[m.id || m.imdb_id]) return true; function h(x) { return g.indexOf(x) >= 0; } return h('Family') && h('Animation') && !h('Horror') && !h('Thriller') && !h('Crime') && !h('War') && !h('Romance'); }
function jwTitle(n) {
  var c = n && (n.content || n.show && n.show.content); if (!c) return null; var id = (c.externalIds || {}).imdbId || ''; if (id.indexOf('tt') !== 0) return null;
  var b = ((c.backdrops || [])[0] || {}).backdropUrl, type = n.objectType === 'MOVIE' ? 'movie' : 'series', sc = (c.scoring || {}).imdbScore; if (kid() && !forKids(c, type)) return null;
  return { id: id, type: type, name: String(c.title || '').trim(), poster: jwImg(c.posterUrl, 's332') || 'https://images.metahub.space/poster/small/' + id + '/img', thumb: jwImg(b, 's640'), background: jwImg(b, 's1440'), logo: 'https://images.metahub.space/logo/medium/' + id + '/img',
    description: c.shortDescription || '', releaseInfo: c.originalReleaseYear ? '' + c.originalReleaseYear : '', imdbRating: sc ? '' + sc : '', runtime: c.runtime ? c.runtime + ' min' : '', genres: (c.genres || []).map(function (x) { return GEN[x.shortName]; }).filter(Boolean), es: 1 };
}
function jwAsk(body, vars, cb) {
  var v = vars || {}, a = ''; if (v.q !== undefined) a = ',$q:String!'; v.c = region(); v.l = 'es';
  json('POST', JW, { query: 'query($c:Country!,$l:Language!' + a + '){' + body + '}', variables: v }, function (e, j) {
    if (e || !j || !j.data) { cb(e || 'JustWatch no responde', []); return; } var out = [], seen = {}, all = 0;
    Object.keys(j.data).forEach(function (k) { ((j.data[k] || {}).edges || []).forEach(function (x) { all++; var m = jwTitle(x.node); if (m && !seen[m.id]) { seen[m.id] = 1; out.push(m); } }); }); cb(null, out, all);
  });
}
function daysAgo(n) { return new Date(Date.now() - n * 864e5).toISOString().slice(0, 10); }
/* kind: top (today's ten), new (the last ten days), trd, pop, rat, gen; obj: m films, s series */
function jwLoad(kind, pkg, obj, gen) {
  return function (skip, cb) {
    var k = kid(), g = k ? ['fml'] : gen ? gen.split(',') : [], f = [], ot = obj === 's' ? 'SHOW' : 'MOVIE', node = 'edges{node{objectType ' + JF + '}}', n = k ? 60 : 40, i, q = '';
    if (pkg) f.push('packages:["' + pkg + '"]'); if (g.length) f.push('genres:' + JSON.stringify(g)); if (k) f.push('excludeGenres:["hrr","trl","crm","war"]'); f = f.join(',');
    if (kind === 'top') q = 'streamingCharts(country:$c,first:10,filter:{category:DAILY_POPULARITY_SAME_CONTENT_TYPE,objectType:' + ot + (f ? ',' + f : '') + '}){' + node + '}';
    else if (kind === 'new') for (i = 0; i < 10; i++) q += 'd' + i + ':newTitles(country:$c,date:"' + daysAgo(i) + '",first:12,filter:{objectTypes:[' + ot + ']' + (f ? ',' + f : '') + '}){edges{node{' + (obj === 's' ? '...on Season{show{' + JF + '}}' : '...on Movie{objectType ' + JF + '}') + '}}}';
    else q = 'popularTitles(country:$c,first:' + n + ',offset:' + skip + ',sortBy:' + (kind === 'trd' ? 'TRENDING' : kind === 'rat' ? 'IMDB_SCORE' : 'POPULAR') + ',filter:{objectTypes:[' + ot + ']' + (f ? ',' + f : '') + (kind === 'rat' ? ',imdbVotes:{min:20000}' : '') + '}){' + node + '}';
    jwAsk(q, null, function (e, l, all) { cb(e, l, kind !== 'top' && kind !== 'new' && all >= n, n); });
  };
}
/* the Streaming Catalogs addon's list of a platform, when JustWatch does not answer */
function orAddon(load, code, obj) { return function (skip, cb) { load(skip, function (e, l, more, step) { if (!e || skip) { cb(e, l, more, step); return; } var t = obj === 's' ? 'series' : 'movie'; json('GET', 'https://7a82163c306e-stremio-netflix-catalog-addon.baby-beamup.club/catalog/' + t + '/' + code + '.json', null, function (e2, j) { cb(e2 ? e : null, titles(j, t)); }); }); }; }
function titles(j, type) { return (j && j.metas || []).map(function (m) { if (!m.id) m.id = m.imdb_id; if (!m.type) m.type = type; return m; }).filter(function (m) { return m.id && (!kid() || forKidsCm(m)); }); }
function known(series) { return function (skip, cb) { var l = D.known.filter(function (k) { return !!k[1] === series; }), at = Math.floor(Date.now() / 864e5) % l.length; l = l.slice(at).concat(l.slice(0, at)).slice(skip, skip + 40).map(knownTitle); cb(null, l, l.length === 40, 40); }; }
function knownTitle(k) { return { id: k[0], type: k[1] ? 'series' : 'movie', name: k[2], releaseInfo: k[3], poster: 'https://images.metahub.space/poster/small/' + k[0] + '/img', background: 'https://images.metahub.space/background/medium/' + k[0] + '/img', logo: 'https://images.metahub.space/logo/medium/' + k[0] + '/img' }; }
/* the first that answers with something */
function either(a, b) { return function (skip, cb) { a(skip, function (e, l, m, st) { if (!e && l.length || skip) cb(e, l, m, st); else b(skip, cb); }); }; }
function cinemeta(type, genre) { return function (skip, cb) { json('GET', 'https://v3-cinemeta.strem.io/catalog/' + type + '/top/genre=' + encodeURIComponent(genre) + (skip ? '&skip=' + skip : '') + '.json', null, function (e, j) { var n = (j && j.metas || []).length; cb(e, titles(j, type), n >= 20, n); }); }; }
function fromAddon(x) { return { t: catName(x), sub: (x.a.manifest || {}).name, load: function (skip, cb) { ask(x.a, 'catalog', x.c.type, x.c.id, skip ? { skip: skip } : {}, function (e, j) { var l = titles(j, x.c.type); cb(e, l, !!extraOf(x.c, 'skip') && l.length > 0, l.length); }); } }; }
function mine(type) { return going().filter(function (i) { return !type || i.type === type; }).map(function (i) { return { id: i._id, type: i.type, name: i.name, poster: i.poster, p: frac(i) }; }); }
function fixed(l) { return function (skip, cb) { cb(null, skip ? [] : l, false); }; }
function platforms() { var has = D.has[region()] || ['nfx', 'dnp', 'hbm', 'amp', 'atp', 'cru']; return D.plats.filter(function (p) { return has.indexOf(p.code) >= 0; }); }
function plat(code) { return D.plats.filter(function (p) { return p.code === code; })[0]; }
function rowsOf(tab) {
  var out = [], type = tab === 'movie' || tab === 'series' ? tab : null, g = mine(type), o = type === 'series' ? 's' : 'm'; if (tab !== 'anime' && g.length) out.push({ t: 'Seguir viendo', load: fixed(g) });
  if (tab === 'home') out.push({ t: 'Plataformas', look: 'round', load: fixed(platforms()) });
  if (kid()) {
    if (tab !== 'series') out.push({ t: 'Películas infantiles populares', load: either(jwLoad('pop', '', 'm'), cinemeta('movie', 'Family')) });
    if (tab !== 'movie') out.push({ t: 'Series infantiles', load: either(jwLoad('pop', '', 's'), known(true)) });
    if (tab !== 'series') out.push({ t: 'Novedades en Disney+', load: jwLoad('new', 'dnp', 'm') }, { t: 'Populares en Disney+', load: jwLoad('pop', 'dnp', 'm') });
    if (tab !== 'movie') out.push({ t: 'Series de Disney+', load: jwLoad('pop', 'dnp', 's') }, { t: 'Series infantiles en Netflix', load: jwLoad('pop', 'nfx', 's') });
    if (tab !== 'series') out.push({ t: 'Películas de siempre', load: known(false) }, { t: 'Infantiles en Netflix', load: jwLoad('pop', 'nfx', 'm') }, { t: 'Infantiles en Prime Video', load: jwLoad('pop', 'prv', 'm') }, { t: 'Las mejor valoradas', load: jwLoad('rat', '', 'm') }, { t: 'Películas de animación', load: cinemeta('movie', 'Animation') });
    if (tab !== 'movie') out.push({ t: 'Dibujos de siempre', load: known(true) }, { t: 'Series infantiles en Prime Video', load: jwLoad('pop', 'prv', 's') }, { t: 'Series mejor valoradas', load: jwLoad('rat', '', 's') });
    return out;
  }
  if (tab === 'anime') return D.rows.ANIME.map(function (r) { return look(r, plat('cru')); });
  catalogs(type).forEach(function (x) { out.push(fromAddon(x)); });
  if (type) [['Tendencias', 'trd', ''], ['Acción y aventura', 'gen', 'act'], ['Comedia', 'gen', 'cmy'], ['Drama', 'gen', 'drm'], ['Suspense', 'gen', 'trl'], ['Ciencia ficción y fantasía', 'gen', 'scf,fnt'], ['Crimen', 'gen', 'crm'], ['Animación', 'gen', 'ani'], ['Terror', 'gen', 'hrr'], ['Documentales', 'gen', 'doc'], ['Para toda la familia', 'gen', 'fml'], ['Mejor valoradas', 'rat', '']].forEach(function (r) { out.push({ t: r[0], load: jwLoad(r[1], '', o, r[2]) }); });
  return out;
}
function look(r, p) { var l = jwLoad(r[1], p.jw, r[2], r[3]); if (r[1] === 'top' || r[1] === 'pop') l = orAddon(l, p.code, r[2]); return { t: r[0].replace('{p}', p.name).replace('{c}', D.where[region()] || region()), look: r[1] === 'top' ? 'rank' : '', load: l }; }

/* ---- cards ---- */
function small(m) { var b = m.background || ''; if (m.thumb) return m.thumb; if (/metahub\.space\/background\//.test(b)) return b.replace(/\/background\/\w+\//, '/background/small/'); return b || (/^tt\d+$/.test(m.id) ? 'https://images.metahub.space/background/small/' + m.id + '/img' : ''); }
function large(m) { return m.background || (/^tt\d+$/.test(m.id) ? 'https://images.metahub.space/background/medium/' + m.id + '/img' : ''); }
function card(m, parent, kind) {
  var c = act(el('div', 'card' + (kind ? ' poster' : ''), null, parent), function () { detail(m); }), i = el('div', 'in', null, c), n = el('div', 'n' + (kind ? ' quiet' : ''), m.name || '', i), got = 0; c._m = m;
  function bare() { n.classList.remove('quiet'); n.classList.add('bare'); }
  function put(l) { if (!l.length) { bare(); return; } var p = pic(l[0], i, null, function () { put(l.slice(1)); }); if (p) i.insertBefore(p, i.firstChild); }
  c._pic = function () { if (got) return; got = 1; put((kind ? [m.poster, small(m)] : [small(m), m.poster]).filter(Boolean)); };
  if (m.p) el('div', 'p', null, i).style.width = Math.round(m.p * 100) + '%'; return c;
}
function put(m, i, g, lk) {
  if (lk === 'round') { var r = act(el('div', 'round', null, g), function () { platform(m); }); pic('https://image.tmdb.org/t/p/w300' + m.logo, el('div', 'c', null, r)); el('div', 'l', m.name, r); r._p = m; return r; }
  if (lk === 'rank') { var w = act(el('div', 'rank', null, g), function () { detail(m); }); el('div', 'no', '' + (i + 1), w); var c = card(m, w, 'poster'); c.classList.remove('f'); w._m = m; w._pic = c._pic; if (i === 9) w.style.width = '430px'; return w; }
  return card(m, g);
}
function row(parent, def) {
  var h = el('div', 'rowt', def.t, parent); if (def.sub) el('small', '', def.sub, h);
  var g = group(parent, 'strip'); g._box = [h, g]; g._pics = function (at) { items(g).forEach(function (c, i) { if (c._pic && i < at + 7 && i > at - 4) c._pic(); }); }; return g;
}
function dropRow(s, g) { if (s.focus && groupOf(s.focus) === g) { move('D'); if (groupOf(s.focus) === g) move('U'); } g._box.forEach(function (x) { if (x.parentNode) x.parentNode.removeChild(x); }); if (s.focus && top() === s) see(s); }
/* rows asked for as the focus nears them, never all at once */
function lazyRows(s, body, list) {
  var next = 0, busy = 0;
  function pump() {
    if (s.dead) return; var gs = body.querySelectorAll('.g'), at = s.focus ? Math.max(0, Array.prototype.indexOf.call(gs, groupOf(s.focus))) : 0;
    while (next < list.length && busy < 3 && gs.length + busy - at < 6) one(list[next++]);
  }
  function one(d) {
    busy++; var g = row(body, d), w = el('div', 'wait', 'Cargando…', g);
    d.load(0, function (err, l) {
      busy--; if (s.dead) return; if (w.parentNode) g.removeChild(w); l = l || [];
      if (!l.length) dropRow(s, g);
      else { l.slice(0, 20).forEach(function (m, i) { put(m, i, g, d.look); }); if (l.length > 20 && !d.look) act(el('div', 'card more', 'Ver más', g), function () { gridPage(d); }); g._pics(0); s.found = 1; }
      if (s.auto) { var f = body.querySelector('.g'); if (f && items(f).length && groupOf(s.focus) !== f) focus(items(f)[0], s); }
      if (s.onrows) s.onrows(next >= list.length && !busy); pump();
    });
  }
  s.pump = pump; pump();
}

/* ---- the bar on top: Settings and Search, the pages, who is watching and the clock ---- */
var NAV = [['Descubrir', 'disc'], ['Inicio', 'home'], ['Películas', 'movie'], ['Series', 'series'], ['Biblioteca', 'lib'], ['Anime', 'anime']], WID = { disc: 172, home: 137, movie: 180, series: 138, lib: 192, anime: 140 };
function menu(s, on) {
  var t = group(s.el, 'top'), k = kid(), l = NAV.filter(function (n) { return !k || n[1] !== 'disc' && n[1] !== 'anime'; }), sum = l.reduce(function (a, n) { return a + WID[n[1]] + 10; }, -10), x = 960 - sum / 2; s.bar = t;
  el('div', 'pill', null, t).id = 'p1'; var mid = el('div', 'pill', null, t); mid.id = 'p2'; mid.style.left = x - 22 + 'px'; mid.style.width = sum + 44 + 'px'; el('div', 'pill', null, t).id = 'p3';
  function ic(n, left, fn, sel) { var e = act(icon(n, t, 'ico'), fn); e.style.left = left + 'px'; if (sel) e.className += ' def'; return e; }
  if (!k) ic('chip_set', 46, settings, on === 'set').innerHTML = '<svg viewBox="0 0 24 24"><path d="M4 7h8M18 7h2M4 17h2M12 17h8" stroke="currentColor" stroke-width="2" stroke-linecap="round"/><circle cx="15" cy="7" r="2.6" fill="none" stroke="currentColor" stroke-width="2"/><circle cx="9" cy="17" r="2.6" fill="none" stroke="currentColor" stroke-width="2"/></svg>'; ic('chip_search', k ? 86 : 124, search, on === 'search');
  l.forEach(function (n) { var b = act(el('span', 'nav' + (n[1] === on ? ' on' : ''), n[0], t), function () { if (n[1] === 'disc') discover(); else if (n[1] === 'lib') library(); else board(n[1]); }); b.style.left = x + 'px'; b.style.width = WID[n[1]] + 'px'; x += WID[n[1]] + 10; if (n[1] === on) t._last = b; });
  var f = act(face(me(), t, 'me'), function () { whos(); }); f.style.position = 'absolute'; var c = el('div', 'clock', clock(), t); return c;
}
function clock(d) { d = d || new Date(); var m = d.getMinutes(); return d.getHours() + ':' + (m < 10 ? '0' : '') + m; }
setInterval(function () { Array.prototype.forEach.call(document.querySelectorAll('.clock'), function (c) { c.textContent = clock(); }); if (P) $('oclock').textContent = clock(); }, 10000);
function behind(s, page) { s.bgs = el('div', '', null, s.el); el('div', 'shade', null, s.el); el('div', 'shade2', null, s.el); if (page) s.el.style.background = page; }
function backdrop(s, url, bare) {
  if (s.bgu === url) return; s.bgu = url; var old = Array.prototype.slice.call(s.bgs.children); function bye() { old.forEach(function (o) { o.classList.remove('in'); }); setTimeout(function () { old.forEach(function (o) { if (o.parentNode) o.parentNode.removeChild(o); }); }, 500); }
  if (!url) { bye(); return; } var i = pic(url, s.bgs, 'bg', function () { if (s.bgu === url) bye(); }); if (i) i.onload = function () { if (s.bgu !== url) { if (i.parentNode) i.parentNode.removeChild(i); return; } setTimeout(function () { i.classList.add('in'); }, 20); bye(); };
}
function mins(r) { var n = parseInt(r, 10); return !n || /h/.test(r) ? r : n < 60 ? n + ' min' : Math.floor(n / 60) + ' h' + (n % 60 ? ' ' + n % 60 + ' min' : ''); }
function metaLine(m, parent) {
  var d = el('div', 'meta', null, parent), n = 0; function add(t, tag) { if (!t) return; if (n++) el('i', '', '•', d); el(tag || 'span', '', t, d); }
  if (m.imdbRating && +m.imdbRating > 0) { el('b', '', 'IMDb', d); el('span', '', m.imdbRating, d); n++; } add(m.releaseInfo || m.year); add(mins(m.runtime || '')); add((m.genres || m.genre || []).slice(0, 3).map(function (g) { return GENEN[g] || g; }).join(', '), 'em'); return d;
}
function titleOf(m, parent) { var t = el('div', 'ti', m.name || '', parent); if (m.logo || /^tt\d+$/.test(m.id)) { t.classList.add('hide'); var i = pic(m.logo || 'https://images.metahub.space/logo/medium/' + m.id + '/img', parent, 'logo', function () { t.classList.remove('hide'); }); if (i) parent.insertBefore(i, t); } return t; }
/* a title's name and words in Spanish (the addons' come in English), asked of JustWatch once it is looked at */
var ES = {};
function spanish(m, cb) {
  if (m.es || !/^tt\d+$/.test(m.id) || !m.name) { cb(null); return; } if (ES[m.id] !== undefined) { cb(ES[m.id]); return; }
  jwAsk('popularTitles(country:$c,first:5,filter:{searchQuery:$q,objectTypes:[MOVIE,SHOW]}){edges{node{objectType ' + JF + '}}}', { q: m.name }, function (e, l) { if (!e) { var h = l.filter(function (x) { return x.id === m.id; })[0]; if (h || !kid()) ES[m.id] = h ? h : null; } cb(ES[m.id] || null); });
}
function heroOf(s) {
  var h = el('div', 'hero', null, s.el), t1, t2;
  return function (m, p) {
    clearTimeout(t1); clearTimeout(t2); if (!m && !p) return;
    t1 = setTimeout(function () { if (s.dead) return; h.textContent = '';
      if (p) { var i = pic('https://image.tmdb.org/t/p/w300' + p.logo, h, 'logo'); if (i) i.style.cssText = 'width:130px;height:130px;border-radius:26px'; el('div', 'words', 'Películas y series de ' + p.name, h).style.marginTop = '34px'; return; }
      titleOf(m, h); var ml = metaLine(m, h); var w = el('div', 'words', m.description || '', h); spanish(m, function (x) { if (!x || !w.parentNode) return; if (x.description) w.textContent = x.description; if (!m.releaseInfo && !m.year) h.replaceChild(metaLine(x, h), ml); }); }, 220);
    t2 = setTimeout(function () { if (!s.dead) backdrop(s, p ? '' : large(m)); }, 420);
  };
}
/* a page of rows: Home, Films, Series, Anime, a platform */
function board(tab, p) {
  tab = typeof tab === 'string' ? tab : 'home';
  var s = screen(function (s) {
    s.snap = 1; behind(s, p && p.page); if (p) s.acc = p.acc; menu(s, p ? '' : tab); if (p) pic('https://image.tmdb.org/t/p/w300' + p.logo, s.el, 'badge'); var hero = heroOf(s), v = el('div', 'view', null, s.el), b = el('div', 'scroll', null, v);
    s.onfocus = function (e, g) { if (g._box) hero(e._m, e._p); if (g !== b.querySelector('.g')) s.auto = 0; if (s.pump) s.pump(); };
    s.onrows = function (all) { if (all && !s.found && !s.told) { s.told = 1; el('div', 'msg', 'No se ha podido cargar nada. Mira Ajustes > Comprobar conexión.', b); } };
    lazyRows(s, b, p ? platRows(p) : rowsOf(tab)); if (!s.focus) { focus(s.bar._last || s.bar.querySelector('.f'), s); s.auto = 1; }
  }, !p); s.tab = tab;
  s.onback = function () { if (s.stale && !p) { s.stale = 0; board(tab); } }; if (!p && tab !== 'home') s.onroot = function () { board('home'); return true; };
}
function platRows(p) {
  if (!kid()) return D.rows[p.rows].map(function (r) { return look(r, p); });
  return [['Películas para niños en {p}', 'pop', 'm', ''], ['Series para niños en {p}', 'pop', 's', ''], ['Novedades en {p}', 'new', 'm', ''], ['Tendencias', 'trd', 'm', ''], ['Series mejor valoradas', 'rat', 's', ''], ['Películas mejor valoradas', 'rat', 'm', '']].map(function (r) { return look(r, p); });
}
function platform(p) { board('plat', p); }
/* a page of posters: See more, Discover, the library */
function grid(s, b) {
  var g = group(b, 'grid', 6), n = 0, api = { g: g };
  api.fill = function (load) { var id = ++n, skip = 0, busy = 0, end = 0, seen = {}, dry = 0; g.textContent = ''; var w = el('div', 'wait', 'Cargando…', g); if (s.focus && !document.contains(s.focus)) s.focus = null;
    function more() { if (busy || end || s.dead || id !== n) return; busy = 1; load(skip, function (err, l, on, step) { busy = 0; if (s.dead || id !== n) return; if (w && w.parentNode) g.removeChild(w); l = l || []; var fresh = l.filter(function (m) { if (seen[m.id]) return false; seen[m.id] = 1; return true; });
      fresh.forEach(function (m) { card(m, g, 'poster')._pic(); }); skip += step || l.length; if (!on || err) end = 1; if (!items(g).length && end) el('div', 'wait', err ? 'No se ha podido cargar: ' + err : 'Aquí no hay nada todavía', g); if (s.want && items(g).length) { s.want = 0; focus(items(g)[0], s); } if (!s.focus) focusFirst(s); if (!end && fresh.length < 12 && ++dry < 8) more(); }); }
    g._onfocus = function (e) { var l = items(g); if (l.length - l.indexOf(e) < 19) { dry = 0; more(); } }; more(); };
  return api;
}
function gridPage(d) { screen(function (s) { s.up = 170; menu(s, ''); var v = el('div', 'view tall', null, s.el), b = el('div', 'scroll', null, v); s.want = 1; el('div', 'rowt', d.t, b); grid(s, b).fill(d.load); s.bar = null; focusFirst2(s, b); }); }
function focusFirst2(s, b) { var e = b.querySelector('.f'); if (e) focus(e, s); else s.focus = null; }
function chips(b, l, on, fn) { var g = group(b, 'chips'); l.forEach(function (x, i) { var c = act(el('span', 'chip' + (i === on ? ' on' : ''), x[0], g), function () { items(g).forEach(function (q) { q.classList.remove('on'); }); c.classList.add('on'); fn(x[1]); }); if (i === on) g._last = c; }); return g; }
function discover() {
  screen(function (s) {
    menu(s, 'disc'); s.up = 210; s.bar = null; var v = el('div', 'view tall', null, s.el), b = el('div', 'scroll', null, v), o = 'm', k = 'pop', ge = '';
    chips(b, [['Películas', 'm'], ['Series', 's']], 0, function (x) { o = x; go(); }).className += ' kinds';
    chips(b, [['Populares', 'pop'], ['Tendencias', 'trd'], ['Mejor valoradas', 'rat']].concat(['act', 'cmy', 'drm', 'trl', 'scf', 'fnt', 'crm', 'ani', 'fml', 'hrr', 'rma', 'doc', 'hst', 'war', 'wsn'].map(function (x) { return [GEN[x], 'g:' + x]; })), 0, function (x) { if (/^g:/.test(x)) { k = 'gen'; ge = x.slice(2); } else { k = x; ge = ''; } go(); }).className += ' strip';
    var G = grid(s, b); function go() { G.fill(either(jwLoad(k, '', o, ge), cinemeta(o === 's' ? 'series' : 'movie', { act: 'Action', cmy: 'Comedy', drm: 'Drama', trl: 'Thriller', scf: 'Sci-Fi', fnt: 'Fantasy', crm: 'Crime', ani: 'Animation', fml: 'Family', hrr: 'Horror', rma: 'Romance', doc: 'Documentary', hst: 'History', war: 'War', wsn: 'Western' }[ge] || 'Drama'))); } focusFirst2(s, b); go(); s.onroot = function () { board('home'); return true; };
  }, true);
}
function library() {
  var s = screen(function (s) {
    menu(s, 'lib'); s.up = 210; s.bar = null; var v = el('div', 'view tall', null, s.el), b = el('div', 'scroll', null, v), type = '';
    chips(b, [['Todo', ''], ['Películas', 'movie'], ['Series', 'series'], ['Seguir viendo', 'go']], 0, function (x) { type = x; go(); });
    var G = grid(s, b); function go() { var l = type === 'go' ? mine() : Object.keys(lib).map(function (k) { return lib[k]; }).filter(function (i) { return !i.removed && allowed(i) && (!type || i.type === type); }).sort(function (a, b) { return Date.parse(b._mtime) - Date.parse(a._mtime); }).map(function (i) { return { id: i._id, type: i.type, name: i.name, poster: i.poster }; }); G.fill(function (skip, cb) { cb(null, l.slice(skip, skip + 48), l.length > skip + 48, 48); }); }
    s.go = go; focusFirst2(s, b); go(); s.onroot = function () { board('home'); return true; };
  }, true); s.onback = function () { if (s.stale) library(); };
}

/* ---- search: what is typed at the left, the posters at the right ---- */
function search() {
  screen(function (s) {
    s.el.className += ' glow'; menu(s, 'search'); s.bar = null; s.up = 30; var L = el('div', 'sleft', null, s.el), R = el('div', 'sright', null, s.el), b = el('div', 'scroll', null, R), v = '', d = el('div', 'typed', null, L), t, no = 0, all = [], type = '', G, ch;
    function show() { d.textContent = ''; if (v) d.textContent = v.toLowerCase() + '|'; else el('span', '', 'Busca un título', d); } show();
    var kb = keyboard(L, function () { return v; }, function (n) { v = n; show(); clearTimeout(t); t = setTimeout(go, 800); }); kb.setAttribute('data-side', ''); s.type = function (n) { v = n; show(); go(); };
    ch = chips(b, [['Todos', ''], ['Películas', 'movie'], ['Series', 'series']], 0, function (x) { type = x; draw(); }); G = group(b, 'grid', 4); [ch, G].forEach(function (g) { g.setAttribute('data-side', 'r'); g._left = function () { return kb; }; }); kb._right = function () { return items(G).length ? G : ch.classList.contains('hide') ? null : ch; }; ch.classList.add('hide');
    function draw() { G.textContent = ''; if (s.focus && !document.contains(s.focus)) s.focus = null; all.filter(function (m) { return !type || m.type === type; }).slice(0, 80).forEach(function (m) { card(m, G, 'poster')._pic(); }); if (!s.focus) focus(ch._last || kb.querySelector('.f'), s); }
    function go() {
      var q = v.trim().toLowerCase(), id = ++no, left, seen = {}; all = []; draw(); ch.classList.add('hide'); if (groupOf(s.focus) === ch) focus(kb._last || kb.querySelector('.f'), s); if (q.length < 2) return; var w = el('div', 'msg', 'Buscando…', G), l = kid() ? [] : catalogs(null, true); left = l.length + 1;
      function got(list) { if (s.dead || id !== no) return; left--; list.forEach(function (m) { if (seen[m.id]) return; seen[m.id] = 1; all.push(m); ch.classList.remove('hide'); if (!type || m.type === type) { if (w.parentNode) G.removeChild(w); card(m, G, 'poster')._pic(); } }); if (!left && !items(G).length) { w.textContent = kid() ? 'No hay nada para niños con «' + q + '»' : 'Sin resultados para «' + q + '»'; if (!w.parentNode) G.appendChild(w); } }
      if (kid()) got0(); function got0() { var ws = q.split(/\s+/); left++; got(D.known.filter(function (k) { var n = k[2].toLowerCase(); return ws.every(function (x) { return n.indexOf(x) >= 0; }); }).slice(0, 10).map(knownTitle)); }
      jwAsk('popularTitles(country:$c,first:20,filter:{searchQuery:$q,objectTypes:[MOVIE,SHOW]}){edges{node{objectType ' + JF + '}}}', { q: q }, function (e, r) { got(r || []); });
      l.forEach(function (x) { ask(x.a, 'catalog', x.c.type, x.c.id, { search: q }, function (e, j) { got(titles(j, x.c.type).slice(0, 20)); }); });
    }
    focus(kb.querySelector('.f'), s); s.onroot = function () { board('home'); return true; };
  }, true);
}

/* ---- a title ---- */
function getMeta(m, cb) {
  var l = addons().filter(function (a) { return serves(a, 'meta', m.type, m.id); }), i = 0;
  (function next(err) { if (i >= l.length) { cb(err || 'Ningún addon tiene la ficha de este título'); return; }
    ask(l[i++], 'meta', m.type, m.id, {}, function (e, j) { if (!e && j && j.meta && j.meta.id) cb(null, j.meta); else next(e); }); })();
}
function epId(v) { return v.season !== undefined && v.season !== null ? v.season : 1; }
function epNo(v) { return v.episode || v.number || 0; }
function epsOf(meta) { return (meta.videos || []).slice().sort(function (a, b) { var x = epId(a) || 1e6, y = epId(b) || 1e6; return x - y || epNo(a) - epNo(b); }); }
function detail(m) {
  screen(function (s) {
    s.el.className += ' det'; behind(s); menu(s, ''); var v = el('div', '', null, s.el); v.style.cssText = 'position:absolute;left:0;top:0;width:1920px;height:1080px;overflow:hidden'; s.body = el('div', 'scroll', null, v); s.up = 330; backdrop(s, large(m)); s.focus = null;
    act(el('div', 'def', null, group(s.body)), noop); /* (a second OK while it loads does nothing) */ var w = el('div', 'msg', 'Cargando ' + (m.name || '') + '…', s.body);
    getMeta(m, function (err, meta) {
      if (s.dead) return; if (w.parentNode) s.body.removeChild(w);
      if (err) { meta = { id: m.id, type: m.type, name: m.name, poster: m.poster, description: m.description, videos: [] }; toast(err); }
      if (m.es) { meta.name = m.name || meta.name; meta.description = m.description || meta.description; if (m.poster) meta.poster = m.poster; meta.es = 1; } else spanish(meta, function (x) { if (!x || s.dead) return; meta.name = x.name || meta.name; if (x.description) { meta.description = x.description; if (s.words) s.words.textContent = x.description; } if (s.ti) s.ti.textContent = meta.name; });
      backdrop(s, meta.background || large(m)); tint(/^tt\d+$/.test(m.id) ? 'https://images.metahub.space/background/small/' + m.id + '/img' : '', function (c) { s.acc = c; if (top().panel) top().acc = c; if (top() === s || stack[stack.length - 2] === s) accent(c); });
      s.paint = function () { s.no = changes; if (s.focus) s.focus.classList.remove('focus'); s.body.textContent = ''; s.focus = null; s.body._y = 0; paint(s, meta); }; s.paint(); s.onback = function () { if (s.no !== changes) s.paint(); }; s.meta = meta;
    });
  });
}
function when(ms) { var t = Math.floor(ms / 1000), h = Math.floor(t / 3600), n = Math.floor(t / 60) % 60, c = t % 60; return (h ? h + ':' + (n < 10 ? '0' : '') : '') + n + ':' + (c < 10 ? '0' : '') + c; }
function paint(s, meta) {
  var it = lib[meta.id], st = it && it.state || {}, eps = epsOf(meta), series = eps.length > 0 && meta.type !== 'movie', b = s.body;
  if (meta.poster) pic(meta.poster, b, 'pbig'); s.ti = titleOf(meta, b); metaLine(meta, b);
  var cast = (meta.cast || []).slice(0, 4).join(', '), l2 = el('div', 'line2', null, b), aw = /(\d+)\s+wins?/i.exec(meta.awards || ''), os = /Won (\d+) Oscar/i.exec(meta.awards || ''), no = /Nominated for (\d+) Oscar/i.exec(meta.awards || '');
  if (os || no || aw) el('span', '', os ? 'Ganó ' + os[1] + ' Óscar' : no ? 'Nominada a ' + no[1] + ' Óscar' : aw[1] + ' premios', l2); if (cast) l2.appendChild(document.createTextNode('Con ' + cast));
  s.words = el('div', 'words', meta.description || '', b);
  var g = group(b, 'acts'), cur = null, resume = st.timeOffset > 0 && frac(it) < 0.96 ? st.timeOffset : 0;
  if (series) { cur = eps.filter(function (v) { return v.id === st.video_id; })[0]; if (!cur) { cur = eps.filter(function (v) { return epId(v) > 0; })[0] || eps[0]; resume = 0; } }
  var vid = series ? cur.id : (meta.behaviorHints || {}).defaultVideoId || (eps[0] && eps[0].id) || meta.id, lab = series ? ' T' + epId(cur) + ' E' + epNo(cur) : '';
  function btn(ic, t, fn) { var e = act(el('span', 'btn', null, g), fn); icon(ic, e); e._t = el('span', '', t, e); return e; }
  btn('play', resume > 1000 ? 'Continuar' + lab + ' en ' + when(resume) : 'Reproducir' + lab, function () { streams(meta, vid, cur, resume, false, resume > 1000); }).className += ' def';
  if (resume > 1000) btn('restart', 'Desde el principio', function () { streams(meta, vid, cur, 0); });
  var lb = btn(inLib(meta.id) ? 'check' : 'plus', inLib(meta.id) ? 'En mi biblioteca' : 'Mi biblioteca', function () {
    var add = !inLib(meta.id); changeLib(meta, function (i) { i.removed = !add; i.temp = false; }, function (e) { s.no = changes; if (e) { toast('No se ha podido guardar: ' + e); return; } lb._t.textContent = add ? 'En mi biblioteca' : 'Mi biblioteca'; lb.firstChild.innerHTML = D.icons[add ? 'check' : 'plus']; stack[0].stale = 1; });
  });
  if (series) {
    var seasons = []; eps.forEach(function (v) { if (seasons.indexOf(epId(v)) < 0) seasons.push(epId(v)); });
    var sg = group(b, 'chips strip'), list = group(b, 'strip eps'), now = s.season === undefined ? epId(cur) : s.season; sg.style.height = '84px';
    list._pics = function (at) { items(list).forEach(function (c, i) { if (c._pic && i < at + 6 && i > at - 4) c._pic(); }); };
    var fill = function (n) {
      s.season = n; list.textContent = ''; list.style.transform = 'none'; list._last = null; items(sg).forEach(function (q) { q.classList[q._n === n ? 'add' : 'remove']('on'); if (q._n === n) sg._last = q; });
      eps.filter(function (v) { return epId(v) === n; }).forEach(function (v) {
        var d = v.released && new Date(v.released), future = d && d > new Date(), r = act(el('div', 'ep', null, list), function () { streams(meta, v.id, v, v.id === st.video_id ? resume : 0, false, v.id === st.video_id && resume > 1000); }), c = el('div', 'c', null, r), got = 0; if (v.id === (st.video_id || cur.id)) list._last = r;
        r._pic = function () { if (got) return; got = 1; pic(v.thumbnail || small(meta), c, null, function () { if (v.thumbnail) pic(small(meta), c); }); }; if (v.id === st.video_id && it) { var f = el('div', 'p', null, c); f.style.width = Math.round(frac(it) * 100) + '%'; f.style.zIndex = 1; }
        el('div', 't', epNo(v) + '. ' + (v.name || v.title || 'Episodio ' + epNo(v)), r); el('div', 'd', future ? 'Se estrena el ' + d.getDate() + '/' + (d.getMonth() + 1) + '/' + d.getFullYear() : v.id === st.video_id && resume > 1000 ? 'Vas por ' + when(resume) : v.overview || v.description || '', r);
      }); list._pics(Math.max(0, items(list).indexOf(list._last)));
    };
    seasons.forEach(function (n) { var q = act(el('span', 'chip', n ? 'Temporada ' + n : 'Especiales', sg), function () { fill(n); }); q._n = n; }); fill(now);
  }
  focusFirst(s);
}

/* ---- sources, the ones this TV plays best first ---- */
function sizeOf(st, t) { var b = st.behaviorHints && +st.behaviorHints.videoSize; if (b) return b / 1e9; var m = /(\d+(?:[.,]\d+)?)\s*(GB|GiB|MB|MiB)/i.exec(t); return m ? parseFloat(m[1].replace(',', '.')) / (/^m/i.test(m[2]) ? 1000 : 1) : 0; }
/* what each torrent really gave on this TV, as the other apps keep it (src/core/p2pseen.c): a listing's seeds say little, and
   one that stopped here last night probably stops tonight. [hash, day, Mbps, too slow], the newest first, for two weeks */
function today() { return Math.floor(Date.now() / 864e5); }
function torSeen() { var d = today(); return get('torSeen', []).filter(function (e) { return d - e[1] <= 14 && d - e[1] >= -1; }); }
function ihOf(x) { return String(x).slice(0, 12).toLowerCase(); }
function seenOf(x) { var k = ihOf(x); return torSeen().filter(function (e) { return e[0] === k; })[0] || null; }
function remember(x, mbps, slow) { var k = ihOf(x); set('torSeen', [[k, today(), Math.round(mbps * 10) / 10, slow ? 1 : 0]].concat(torSeen().filter(function (e) { return e[0] !== k; })).slice(0, 60)); }
/* what a torrent can carry here (Mbps): half a Mbps a seed as listed, never over what torrents have shown on this TV (30 until
   then), held against what the last four gave; one that played here, by what it gave itself (src/core/best.c, stream_cap) */
function carry(ih, seeds) {
  var best = get('torTop', 0), c = Math.min(seeds > 0 ? 2 + seeds * 0.5 : 4, best > 0 ? best * 1.25 : 30), e = seenOf(ih), l = Math.log(c), n = 1; if (e) return e[3] ? Math.min(c, e[2]) : Math.max(c, e[2]);
  torSeen().filter(function (q) { return q[2] >= 1; }).slice(0, 4).forEach(function (q) { l += Math.log(q[2]); n++; }); return Math.min(c, Math.exp(l / n));
}
/* minutes: what the account saw of it, what its page says, or the usual */
function lengthOf(meta, vid) {
  var i = lib[meta.id], q = i && i.state, r = String(meta.runtime || ''), h = /(\d+)\s*h/i.exec(r), m = /(\d+)\s*(?:m|$)/i.exec(r), t = (h ? h[1] * 60 : 0) + (m ? +m[1] : 0), film = meta.type === 'movie';
  if (q && q.duration > 600000 && q.video_id === vid) return q.duration / 60000; if (t >= 5) return t;
  if (/^(kitsu|mal|anilist):/.test(meta.id) || !film && /anim/i.test((meta.genres || meta.genre || []).join())) return film ? 100 : 24; return film ? 110 : 45;
}
/* the source last used for each film or episode, by person: "Continuar" goes on with that one, never with a "better" one */
function lastKey() { return 'last_' + me().id + (own() ? ':' + people().owner : ''); }
function lastOf(vid) { var x = get(lastKey(), {})[vid]; return x && urlOf(x.st) ? x : null; }
function keepLast(o) { var l = get(lastKey(), {}), k; l[o.vid] = { st: o.src.st, from: o.src.from, at: Date.now() }; k = Object.keys(l).sort(function (a, b) { return l[b].at - l[a].at; }); k.slice(40).forEach(function (i) { delete l[i]; }); set(lastKey(), l); }
function fileNo(st) { return st.fileIdx === undefined || st.fileIdx === null ? -1 : st.fileIdx; }
function sameSrc(a, b) {
  if (a.infoHash && !a.url || b.infoHash && !b.url) return String(a.infoHash).toLowerCase() === String(b.infoHash).toLowerCase() && fileNo(a) === fileNo(b); if (a.url === b.url) return true;
  var f = (a.behaviorHints || {}).filename, g = (b.behaviorHints || {}).filename; return f || g ? f === g && a.name === b.name : a.name === b.name && (a.title || a.description) === (b.title || b.description); /* (a link made anew each time) */
}
/* ---- the sound's languages, as the other apps read them (src/core/best.c): what the words and flags say, without those that
   speak of the subtitles. A source with several counts for each of them: Russian, Italian, Spanish and English is English too ---- */
var LANGS = [['eng', 'Inglés', 'english|eng|ingl[eé]s|ing', '🇬🇧|🇺🇸'], ['spa', 'Español', 'spanish|spa|esp|castellano|latino|espa[nñ]ol', '🇪🇸|🇲🇽'], ['fre', 'Francés', 'french|fre|fra|vff|vfq|vfi|vf|truefrench|francais', '🇫🇷'], ['ita', 'Italiano', 'italian|ita|italiano', '🇮🇹'], ['ger', 'Alemán', 'german|ger|deu|deutsch', '🇩🇪'], ['por', 'Portugués', 'portuguese|por|dublado|portugues', '🇵🇹|🇧🇷'], ['rus', 'Ruso', 'russian|rus', '🇷🇺'], ['ukr', 'Ucraniano', 'ukrainian|ukr', '🇺🇦'], ['pol', 'Polaco', 'polish|pol|lektor', '🇵🇱'], ['tur', 'Turco', 'turkish|tur', '🇹🇷'], ['hin', 'Hindi', 'hindi|hin', '🇮🇳'], ['jpn', 'Japonés', 'japanese|jpn', '🇯🇵'], ['kor', 'Coreano', 'korean|kor', '🇰🇷'], ['chi', 'Chino', 'chinese|chi|mandarin', '🇨🇳'], ['ara', 'Árabe', 'arabic|ara', '🇸🇦'], ['dut', 'Neerlandés', 'dutch|nld', '🇳🇱'], ['cat', 'Catalán', 'catalan|catal[aà]', ''], ['oth', 'Otro', '', '']];
var LW = LANGS.map(function (l) { return l[2] ? new RegExp('^(?:' + l[2] + ')$') : null; }), LF = LANGS.map(function (l) { return l[3] ? new RegExp(l[3]) : null; });
var SUBW = /^(?:subs?|subbed|subt|subtitle[sd]?|subt[ií]tulos?|subtitulad[oa]s?|legendado|legendas|vos|vost|m(?:ulti)?subs?)$/, SUBL = { vose: 'spa', subesp: 'spa', subspa: 'spa', 'subespañol': 'spa', vosi: 'eng', vosta: 'eng', esub: 'eng', esubs: 'eng', engsub: 'eng', engsubs: 'eng', subeng: 'eng', vostfr: 'fre', subfrench: 'fre', subita: 'ita' };
function wordLang(w) { for (var i = 0; i < LW.length; i++) if (LW[i] && LW[i].test(w)) return LANGS[i][0]; return ''; }
function flagsIn(t, to) { LF.forEach(function (r, i) { if (r && r.test(t)) to[LANGS[i][0]] = 1; }); }
function heard(text) {
  var said = {}, flags = {}, subs = {};
  String(text).toLowerCase().split(/\n|\||;/).forEach(function (line) {
    line = line.replace(/(?:📝|💬)((?:(?!📝|💬|🔊|🎧|👤|💾|⚙|🌐|🎬|📺|🔗)[^])*)/g, function (a, in_) { flagsIn(in_, subs); in_.split(/[^a-z0-9à-ÿ]+/).forEach(function (w) { var l = wordLang(w); if (l) subs[l] = 1; }); return ' '; }); flagsIn(line, flags);
    var w = line.split(/[^a-z0-9à-ÿ]+/).filter(Boolean), i, j, l, got; for (i = 0; i < w.length; i++) {
      if (SUBL[w[i]]) { subs[SUBL[w[i]]] = 1; w[i] = ''; continue; } if (!SUBW.test(w[i])) continue; w[i] = ''; got = 0;
      for (j = i + 1; j < w.length; j++) { if (/^(?:y|and|e|et|in|en)$/.test(w[j])) continue; l = wordLang(w[j]); if (!l) break; subs[l] = 1; w[j] = ''; got = 1; }
      if (!got && i && (l = wordLang(w[i - 1]))) { subs[l] = 1; w[i - 1] = ''; } }
    w.forEach(function (x) { var l = x && wordLang(x); if (l) said[l] = 1; });
  });
  return LANGS.map(function (l) { return l[0]; }).filter(function (l) { return said[l] || flags[l] && !subs[l]; });
}
/* what each file really had, read from its tracks when it was opened here: [its name or hash, 'eng+spa'], the newest first */
function audKey(st) { var f = (st.behaviorHints || {}).filename || ''; return f.length >= 14 ? f.toLowerCase().slice(0, 90) : st.infoHash ? String(st.infoHash).toLowerCase() + '/' + fileNo(st) : ''; }
function keptOf(st) { var k = audKey(st), e = k && get('srcAud', []).filter(function (x) { return x[0] === k; })[0]; return e ? e[1].split('+') : null; }
function opened(st) { var l = (keptOf(st) || []).filter(function (c) { return !/^r\d/.test(c); }); return l.length ? l : null; }
function seenRes(st) { var r = (keptOf(st) || []).filter(function (c) { return /^r\d/.test(c); })[0]; return r ? +r.slice(1) : 0; } /* (its real picture: 2160, 1080…) */
function keepFacts(st, langs, res) { var k = audKey(st), l = langs.length ? langs : opened(st) || [], r = res || seenRes(st); if (k && (l.length || r)) set('srcAud', [[k, l.concat(r ? ['r' + r] : []).join('+')]].concat(get('srcAud', []).filter(function (x) { return x[0] !== k; })).slice(0, 200)); }
/* ---- a direct link looked into before it is offered (probe.js). An addon's link may make the debrid service fetch the file:
   only one marked as ready, or one that is no debrid link at all. Never torrents, nor what goes round through WARP ---- */
function canLook(st) {
  var f = (st.behaviorHints || {}).filename || '', t = [st.name, st.title, st.description].join(' '), ph = (st.behaviorHints || {}).proxyHeaders; if (!get('probe', true) || !st.url || !/^https?:/i.test(st.url) || st.infoHash && !st.url || ph && ph.request || f.length < 14 || /\.(?:avi|ts|m2ts|wmv|iso)$/i.test(f) || /\.m3u8/i.test(st.url) || /^https?:\/\/(?:127\.|localhost)/i.test(st.url) || server() && st.url.indexOf(server()) === 0 || isVia(st.url)) return false;
  if (/\[(RD|AD|PM|TB|DL|OC) download\]|⏳|⬇/i.test(t)) return false; if (/\[(RD|AD|PM|TB|DL|OC)\+\]|⚡/.test(t)) return true; return !/torrent|debrid|torbox|premiumize|offcloud|put\.io|usenet|nzb|newznab/i.test(t) && !/\b(?:rd|tb|ad|pm|dl|oc|ed)\b/i.test(st.name || '');
}
function resClass(w, h) { return !w && !h ? 0 : w >= 3000 || h >= 1700 ? 2160 : w >= 1600 || h >= 880 ? 1080 : w >= 1100 || h >= 600 ? 720 : 480; }
function lookInto(st, cb) { return PROBE.look(st.url, function (r) { var u = []; if (r) { r.langs.forEach(function (t) { t = langCode(t) || 'oth'; if (u.indexOf(t) < 0) u.push(t); }); keepFacts(st, u, resClass(r.w, r.h)); } cb(!!r); }); }
function langCode(c) { c = String(c || '').toLowerCase().split(/[-_]/)[0]; if (!c || /^(?:und|zxx|mis|mul)$/.test(c)) return ''; var two = { en: 'eng', es: 'spa', spl: 'spa', fr: 'fre', it: 'ita', de: 'ger', pt: 'por', pob: 'por', ru: 'rus', uk: 'ukr', pl: 'pol', tr: 'tur', hi: 'hin', ja: 'jpn', ko: 'kor', zh: 'chi', zho: 'chi', ar: 'ara', nl: 'dut', ca: 'cat', cat: 'cat' }; return two[c] || wordLang(c) || 'oth'; }
function langSay(c) { return LANGS.filter(function (l) { return l[0] === c; })[0][1]; }
function lang1() { return get('lang1', 'eng') === 'spa' ? 'spa' : 'eng'; } function lang2() { return lang1() === 'eng' ? 'spa' : 'eng'; }
/* 0 the first language, 1 the second, 3 only others. One that says none is taken for English, the original of most */
function rankOf(l) { var a = lang1(), b = lang2(); if (!l.length) return a === 'eng' ? 0 : 1; return l.indexOf(a) >= 0 ? 0 : l.indexOf(b) >= 0 ? 1 : 3; }
/* once the film plays: its tracks' languages kept, if every one says its own; and when the first is in neither of the two
   languages and another is, that one is put */
function hearTracks(me, n) {
  if (P !== me) return; var au = tracks().filter(function (t) { return t.type === 'AUDIO'; }), ls = au.map(function (t) { return langCode(extra(t).language); }), k = audKey(me.o.src.st), u = [], i;
  if (!au.length) { if (n < 20) setTimeout(function () { hearTracks(me, n + 1); }, 1500); return; }
  ls.forEach(function (l) { if (l && u.indexOf(l) < 0) u.push(l); }); if (k && ls.every(Boolean)) keepFacts(me.o.src.st, u, 0);
  if (me.audio === undefined && ls[0] && ls[0] !== lang1() && ls[0] !== lang2()) { i = ls.indexOf(lang1()); if (i < 0) i = ls.indexOf(lang2()); if (i > 0) try { AV.setSelectTrack('AUDIO', au[i].index); me.audio = au[i].index; } catch (e) {} }
}
function judge(st, dur) {
  var t = [st.name, st.title, st.description, st.behaviorHints && st.behaviorHints.filename].filter(Boolean).join(' '), o = { text: t, warn: [], score: 0 }, gb = sizeOf(st, t);
  o.res = /2160|\b4k\b|\buhd\b/i.test(t) ? 2160 : /1080|full\s?hd|\bfhd\b/i.test(t) ? 1080 : /720/.test(t) ? 720 : /480|576|\bsd\b/i.test(t) ? 480 : 0;
  var real = seenRes(st); if (real) { if (real < o.res) o.resSay = 'Su imagen es en realidad ' + (real === 2160 ? '4K' : real + 'p'); o.res = real; } /* (a name may lie) */
  o.score = { 2160: 62, 1080: 60, 720: 40, 480: 20, 0: 25 }[o.res]; o.gb = gb;
  var tor = !!(st.infoHash && !st.url), hevc = /x265|hevc|h\.?265/i.test(t); o.need = gb ? gb * 8000 / ((dur || 110) * 60) : 0; /* (Mbps) */
  if (tor) noop(); else if (gb > 30) { o.score -= 35; o.warn.push('muy pesada: puede cortarse'); } else if (gb > 18) o.score -= 12;
  /* how good its picture is: a 4K or 1080p squeezed under what it takes looks worse than a good file one step down */
  var r = o.res, k = hevc ? 1 : 1.6; if (/up.?scale/i.test(t) && r > 1080) r = 1080; if (o.need && r === 2160 && o.need < 7 * k) r = 1080; else if (o.need && r === 1080 && o.need < 2.2 * k) r = 720;
  o.q = { 2160: 400, 1080: 300, 720: 200, 480: 80, 0: 160 }[r] + Math.min(40, 20 * Math.log(1 + o.need * (hevc ? 1.6 : 1) / { 2160: 20, 1080: 6, 720: 3, 480: 1.5, 0: 3 }[r]) / Math.LN2) + (/remux/i.test(t) ? 30 : /blu.?ray|bdrip|brrip/i.test(t) ? 24 : /web/i.test(t) ? 20 : 0) + (/HDR/i.test(t) ? 12 : 0);
  o.score += (o.q - { 2160: 400, 1080: 300, 720: 200, 480: 80, 0: 160 }[r]) / 6; if (r < o.res) o.score -= 8; /* (how good it is inside its size) */
  if (/\bAV1\b/i.test(t)) { o.no = 1; o.score -= 100; o.warn.push('AV1: esta TV no lo reproduce'); }
  if (/true-?hd/i.test(t)) { o.score -= 20; o.q -= 60; o.warn.push('audio TrueHD: puede no oírse'); }
  if (/dolby.?vision|\bDo?V[iI]?\b/.test(t) && !/HDR/i.test(t)) { o.score -= 50; o.q -= 110; o.warn.push('solo Dolby Vision: puede verse con mal color'); }
  if (/\b(HD)?(CAM|TS|TELESYNC|SCREENER)(Rip)?\b/.test(t)) { o.score -= 45; o.no = 1; }
  if (/\[(RD|AD|PM|TB|DL|OC)\+\]|⚡/.test(t)) o.score += 25; else if (/\[(RD|AD|PM|TB|DL|OC) download\]|⏳|⬇/i.test(t)) { o.score -= 40; o.no = 1; o.warn.push('hay que descargarla antes'); }
  var op = opened(st); o.langs = op || heard([st.name, st.title, st.description, st.behaviorHints && st.behaviorHints.filename].filter(Boolean).join('\n')); o.rank = rankOf(o.langs); o.score += [8, 4, 0, -60][o.rank]; o.q += [10, 5, 0, -120][o.rank]; /* (a push: how it holds and its picture decide; in neither language, last) */
  if (op) { o.aud = o.rank === 3 ? 3 : 1; o.audSay = (o.rank === 3 ? 'No está en tus idiomas. Su audio: ' : 'Audio comprobado: ') + op.map(langSay).slice(0, 4).join(', '); }
  o.ease = o.need ? 100 / o.need : 0; /* (a link: this TV's network port is the limit) */
  if (tor) { /* a torrent: enough people, and a size this TV's engine keeps up with. A listing's seeds are a claim, not a promise */
    var m = /(?:👤|seed\w*\s*:?|semillas\s*:?)\s*(\d+)/i.exec(t); o.seeds = m ? +m[1] : null; o.tor = 1; o.score -= 6; if (o.seeds > 0) o.score += Math.min(10, 1.2 * Math.log(o.seeds + 1) / Math.LN2); /* (its people) */
    var e = seenOf(st.infoHash), few = o.seeds !== null && o.seeds < 8; o.ease = o.need && (o.seeds !== null || e) ? (e && !e[3] && o.seeds === null ? e[2] : carry(st.infoHash, o.seeds)) / o.need : 0;
    /* whether it keeps up with its film, and why: 1 it does, 2 just, 3 it does not (src/core/best.c, best_verdict) */
    if (o.ease || few || e && e[3]) {
      o.lv = e && e[3] ? 3 : e && o.ease >= 1 ? 1 : few || o.ease < 1.3 ? 3 : o.ease < 2.5 ? 2 : 1;
      o.ver = (o.need ? 'Necesita ' + (o.need / 8).toFixed(1).replace('.', ',') + ' MB/s  ·  ' : '') + (e && e[3] ? 'aquí fue lenta la última vez' : e && o.ease >= 1 ? 'aquí fue bien' : few ? 'pocas semillas, se parará' : o.lv === 1 ? 'debería ir sin cortes' : o.lv === 2 ? 'va justa, puede pararse' : 'probablemente se pare');
      o.score -= e && e[3] ? 60 : o.lv === 3 ? 45 : o.lv === 2 ? 15 : 0; if (o.lv === 1 && e) o.score += 6;
    } else if (gb > 12) { o.score -= 20; o.warn.push('grande para un torrent: puede cortarse'); } else if (gb > 6) o.score -= 5;
    if (o.res === 2160) o.score -= 8;
  }
  var ph = st.behaviorHints && st.behaviorHints.proxyHeaders; if (ph && ph.request && Object.keys(ph.request).some(function (k) { return !/^user-agent$/i.test(k); })) { o.no = 1; o.score -= 30; o.warn.push('pide cabeceras que esta TV no puede enviar'); }
  return o;
}
/* ---- the torrent engine: this package's own service, in the TV's Node.js (service.js, from engine/engine.js) ---- */
var ENG = 'http://127.0.0.1:11499', engOk = null;
function engine(cb) {
  var asked = 0, t0 = Date.now();
  (function ping() {
    json('GET', ENG + '/status', null, function (e, j) {
      if (!e && j && j.version) { engOk = j; if (cb) cb(null, j); return; }
      if (!asked) { asked = 1; try { var id = window.tizen.application.getCurrentApplication().appInfo.packageId + '.Engine';
        window.tizen.application.launchAppControl(new window.tizen.ApplicationControl('http://tizen.org/appcontrol/operation/service'), id, noop, function (x) { asked = 'La TV no ha arrancado el motor: ' + (x && (x.message || x.name)); }); } catch (x) { asked = 'La TV no ha arrancado el motor: ' + (x.message || x.name); } }
      if (Date.now() - t0 > 15000) { engOk = null; if (cb) cb(typeof asked === 'string' ? asked : 'El motor de torrents no responde'); return; }
      setTimeout(ping, 700);
    }, 3000);
  })();
}
/* ---- a USB drive for the torrents, when it is switched on (engine/usb.js). The TV says which drives it has and how much room;
   the engine tries to write there, and says whether this TV lets it ---- */
function usbDrives(cb) {
  var dirs = [], free = 0, left = 2, over = 0, tm = setTimeout(end, 4000); function end() { if (over) return; over = 1; clearTimeout(tm); cb(dirs, free); } function one() { if (!--left) end(); }
  try { window.tizen.filesystem.listStorages(function (l) {
    l = l.filter(function (x) { return x.type === 'EXTERNAL' && x.state === 'MOUNTED'; }); left += l.length; one();
    l.forEach(function (x) { try { window.tizen.filesystem.resolve(x.label, function (d) { try { dirs.push(decodeURIComponent(d.toURI().replace(/^file:\/\//, ''))); } catch (e) {} one(); }, one, 'r'); } catch (e) { one(); } });
  }, one); } catch (e) { one(); }
  try { window.tizen.systeminfo.getPropertyValue('STORAGE', function (i) { (i.units || []).forEach(function (u) { if (u.isRemovable && u.availableCapacity > 0) free = free ? Math.min(free, u.availableCapacity) : u.availableCapacity; }); one(); }, one); } catch (e) { one(); }
}
function usbSet(cb) {
  usbDrives(function (d, free) { json('GET', ENG + '/usb?on=' + (get('usb', false) ? 1 : 0) + '&free=' + free + d.map(function (x) { return '&dir=' + encodeURIComponent(x); }).join(''), null, function (e, j) { cb(e ? { error: e } : j, free); }, 15000); });
}
function usbSays(j, free) {
  if (j.ok) return 'USB listo' + (free ? ': ' + (free / 1e9).toFixed(1).replace('.', ',') + ' GB libres' : ''); if (j.error === 'FULL') return 'Ese USB tiene poco sitio: hacen falta 512 MB libres'; if (j.error === 'EROFS') return 'Ese USB es de solo lectura: no se puede guardar en él';
  return j.found ? 'Esta TV no deja a la app escribir en el USB (' + j.error + '). Los torrents siguen en la memoria' : j.error ? 'No se ha podido mirar el USB: ' + j.error : 'No hay ningún USB conectado. Cuando lo haya, se usará solo';
}
function server() { return (get('server', '') || '').replace(/\/+$/, ''); }
function urlOf(st) {
  if (st.url && /^https?:/i.test(st.url)) return st.url;
  if (st.infoHash && !server()) return /^[0-9a-f]{40}$/i.test(st.infoHash) ? ENG + '/play/' + String(st.infoHash).toLowerCase() + '/' + (st.fileIdx === undefined || st.fileIdx === null ? -1 : st.fileIdx) : null;
  if (st.infoHash) return server() + '/' + String(st.infoHash).toLowerCase() + '/' + (st.fileIdx === undefined || st.fileIdx === null ? -1 : st.fileIdx);
  return null;
}
/* something in one of the person's languages that holds without stopping: then nothing in neither is pointed out */
function ours(l) { return l.some(function (x) { return !x.j.no && x.j.lv !== 3 && x.j.rank < 3; }); }
function bestOf(l) { var o = ours(l); return l.filter(function (x) { return !x.j.no && (!o || x.j.rank < 3); })[0] || l[0]; }
/* of a list, the one least likely to stop and the one with the best picture (src/core/best.c, best_extremes) */
function extremes(l) {
  var f = null, q = null, can = [null, null], m, fm = 0, no = ours(l); l = l.filter(function (x) { return !no || x.j.rank < 3; }); l.forEach(function (x) { var j = x.j, hi; if (j.no || j.tor && j.seeds !== null && j.seeds < 8) return;
    if (!q || j.q > q.j.q) q = x; hi = j.res === 2160 ? 1 : 0; if ((j.ease >= 0.8 || !j.ease && !j.tor) && (!can[hi] || j.q > can[hi].j.q)) can[hi] = x;
    if (j.res < 720 || !j.ease) return; m = Math.min(4, j.ease); if (!f || m > fm + 0.05 || m > fm - 0.05 && j.q > f.j.q) { fm = m; f = x; } });
  /* (one that can't keep up gives its place to another of its resolution that can) */
  if (q && (q.j.ease ? q.j.ease < 0.35 : q.j.tor) && (m = can[q.j.res === 2160 ? 1 : 0]) && m.j.q > q.j.q - 90) q = m; return { fast: f, qual: q };
}
/* the sources, in a panel over the title's page: the last one used, the best one for this TV, the one least likely to stop
   and the best picture, then all of them. cont: to go on with the last one by itself */
function streams(meta, vid, ep, at, noauto, cont) {
  screen(function (s) {
    var name = meta.name + (ep && meta.type !== 'movie' ? '  T' + epId(ep) + ' E' + epNo(ep) : ''), pn = el('div', 'panel', null, s.el), b = el('div', 'scroll', null, pn); s.up = 330; s.acc = (stack[stack.length - 2] || {}).acc; s.panel = 1;
    el('div', 'k', 'Fuentes', b); el('h1', '', name, b); var info = el('div', 'info', 'Buscando fuentes…', b), all = [], tor = 0, left, bad = [], res = 0, from = '', moved = 0, own = 0, went = noauto ? 1 : 0, dur = lengthOf(meta, vid), lst = lastOf(vid); cont = cont && lst;
    var tabs = chips(b, [['Todos', '']], 0, pickFrom), rs = chips(b, [['Todas', 0], ['4K', 2160], ['1080p', 1080], ['720p', 720]], 0, function (x) { res = x; draw(1); }), ls = group(b, 'chips langs'), lg = '', g = group(b, '', 1); tabs.className += ' strip'; g.style.marginTop = '10px';
    /* the languages they name: all, the two first, then the ones with most, and those that say none */
    function inLang(x) { return !lg || (lg === '-' ? !x.j.langs.length : x.j.langs.indexOf(lg) >= 0); }
    function langTabs() {
      var c = {}, l, f = s.focus, was = f && groupOf(f) === ls ? f._l : null; all.forEach(function (x) { (x.j.langs.length ? x.j.langs : ['-']).forEach(function (k) { c[k] = (c[k] || 0) + 1; }); });
      l = Object.keys(c).filter(function (k) { return k !== '-'; }).sort(function (a, b) { function o(k) { return k === lang1() ? 1e6 : k === lang2() ? 1e5 : c[k]; } return o(b) - o(a); }).slice(0, 5); if (lg && lg !== '-' && l.indexOf(lg) < 0) l[l.length < 5 ? l.length : 4] = lg; if (c['-'] || lg === '-') l.push('-'); l.unshift('');
      var key = l.join(); if (key === ls._key) return; ls._key = key; ls.textContent = ''; ls.style.display = l.length > 2 ? '' : 'none'; if (l.length < 3) { if (was !== null) s.focus = null; return; }
      l.forEach(function (k) { var e = act(el('span', 'chip' + (k === lg ? ' on' : ''), !k ? 'Todos los idiomas' : k === '-' ? 'Sin indicar' : langSay(k), ls), function () { items(ls).forEach(function (q) { q.classList.remove('on'); }); e.classList.add('on'); ls._last = e; lg = k; draw(1); }); e._l = k; if (k === lg) ls._last = e; if (k === was) { s.focus = null; own = 1; focus(e, s); own = 0; } });
      if (was !== null && !s.focus) { own = 1; focus(items(ls)[0], s); own = 0; }
    }
    function pickFrom(x) { from = x; draw(1); }
    function tab(n) { var t = items(tabs).filter(function (q) { return q._n === n; })[0], c = all.filter(function (x) { return x.from === n; }).length; if (!t) { t = act(el('span', 'chip', '', tabs), function () { items(tabs).forEach(function (q) { q.classList.remove('on'); }); t.classList.add('on'); pickFrom(n); }); t._n = n; } t.textContent = n + ' ' + c; }
    var emb = ep && ep.streams || [], l = addons().filter(function (a) { return serves(a, 'stream', meta.type, vid); }); left = l.length;
    function add(list, n) { var had = all.length; list.forEach(function (st) { var u = urlOf(st); if (!u) { if (st.infoHash) tor++; return; } all.push({ st: st, url: u, j: judge(st, dur), from: n, n: all.length }); }); if (all.length > had) tab(n); }
    /* the ones about to be offered are looked into, one at a time and four at most; then judged again. It only waits for an answer
       when the best one is to start by itself, and then four seconds at most in all */
    var job = null, looked = 0, seen = {}, since = 0, t0 = Date.now();
    function peek() {
      if (job || looked >= 4 || went || s.dead || top() !== s || P || cont || left > 0 && Date.now() - t0 < 6000) return !!job; var e = extremes(all), x = [all.length ? bestOf(all) : null, e.qual, e.fast].filter(function (x) { return x && !seen[x.url] && !keptOf(x.st) && canLook(x.st); })[0]; if (!x) return false;
      looked++; seen[x.url] = 1; since = since || Date.now(); job = lookInto(x.st, function (ok) { job = null; if (s.dead || went) return; if (ok) all.forEach(function (q) { q.j = judge(q.st, dur); }); if (top() === s && !P) draw(1); }); return true;
    }
    s.close = function () { if (job) job.stop(); job = null; };
    function go(x) { went = 1; if (job) job.stop(); job = null; play({ meta: meta, vid: vid, ep: ep, at: s.at === undefined ? at : s.at, src: x, title: name }); }
    function facts(j) { return [j.langs.length ? j.langs.slice(0, 4).map(function (l) { return { spa: 'ES', eng: 'EN', fre: 'FR', ger: 'DE', por: 'PT', jpn: 'JA', kor: 'KO', chi: 'ZH', dut: 'NL', oth: '…' }[l] || l.slice(0, 2).toUpperCase(); }).join(' ') : '', j.res ? (j.res === 2160 ? '4K' : j.res + 'p') : '', j.gb ? j.gb.toFixed(1).replace('.', ',') + ' GB' : '', j.tor ? (j.seeds !== null ? j.seeds + (j.seeds === 1 ? ' semilla' : ' semillas') : 'Torrent') : ''].filter(Boolean).join('  ·  '); }
    function draw(keepOn) {
      if (s.dead) return; all.sort(function (a, b) { return b.j.score - a.j.score || a.n - b.n; }); langTabs();
      var f = s.focus, inList = f && groupOf(f) === g, keep = inList && f._x, kp = inList && f._pin, want = null, show = all.filter(function (x) { return (!from || x.from === from) && (!res || x.j.res === res) && inLang(x); }); g.textContent = ''; if (inList) s.focus = null;
      function notes(x, r) { var v; if (x.j.ver) { v = el('div', 'ver v' + x.j.lv, null, r); el('span', 'dot', ['✓', '!', '✕'][x.j.lv - 1], v); v.appendChild(document.createTextNode(x.j.ver)); } if (x.j.aud) { v = el('div', 'ver v' + x.j.aud, null, r); el('span', 'dot', x.j.aud === 3 ? '✕' : '✓', v); v.appendChild(document.createTextNode(x.j.audSay)); } if (x.j.resSay) { v = el('div', 'ver v2', null, r); el('span', 'dot', '!', v); v.appendChild(document.createTextNode(x.j.resSay)); } if (x.j.warn.length) el('div', 'warn', x.j.warn.join(' · '), r); }
      function pin(k, name, x) { var t = act(el('div', 'item srctop', null, g), function () { go(x); }), h = el('div', 't', null, t); t._pin = k; icon(k === 'last' ? 'restart' : 'play', h); h.appendChild(document.createTextNode(name)); el('div', 'd', [facts(x.j), x.from].filter(Boolean).join('  ·  '), t); notes(x, t); if (moved || keepOn ? kp === k : !want && !(k === 'last' && slow && best)) want = t; last = t; }
      var last = null, u = lastOf(vid), best = show.length ? bestOf(show) : null, e = extremes(show), up = u && !from && !res && !lg && mine(u), slow = up && up.j.tor && (seenOf(up.st.infoHash) || [])[3];
      /* nothing of a worse picture is offered over what the person chose, nor anything as heavy when that one stopped here */
      function less(x) { return up && x && (x.j.q <= up.j.q + 1 || slow && x.j.tor && x.j.need >= up.j.need * 0.75); }
      if (up && best && sameSrc(best.st, up.st) || (slow ? up && best && best.j.tor && best.j.need >= up.j.need * 0.75 : less(best))) best = null; if (up) pin('last', 'Reanudar la última fuente', up); if (e.qual && less(e.qual)) e.qual = null; if (up && e.fast && (sameSrc(e.fast.st, up.st) || slow && e.fast.j.tor && e.fast.j.need >= up.j.need * 0.75)) e.fast = null; if (up && e.qual && sameSrc(e.qual.st, up.st) || e.qual && e.qual.j.lv === 3) e.qual = null;
      if (best) pin('best', 'La mejor para esta TV' + (e.fast === best ? '  ·  La que menos se parará' : '') + (e.qual === best ? '  ·  La mejor calidad' : ''), best);
      if (e.fast && e.fast !== best) pin('fast', 'La que menos se parará' + (e.qual === e.fast ? ' y la de mejor calidad' : ''), e.fast); if (e.qual && e.qual !== best && e.qual !== e.fast) pin('qual', 'La mejor calidad', e.qual);
      if (last) last.style.marginBottom = '26px';
      show.slice(0, 60).forEach(function (x) { var r = act(el('div', 'item', null, g), function () { go(x); }); r._x = x; el('div', 't', [x.from, facts(x.j)].filter(Boolean).join('  ·  '), r); notes(x, r); el('div', 'd', [x.st.name, x.st.title || x.st.description].filter(Boolean).join('\n'), r); if (keep === x) want = r; });
      if (!show.length && all.length) el('div', 'wait', 'No hay ninguna así', g);
      own = 1; if (want) focus(want, s); else if (!s.focus) focus(items(g)[0] || tabs._last, s); own = 0; items(tabs)[0].textContent = 'Todos ' + all.length;
      var m = left > 0 ? 'Buscando fuentes…' : all.length + (all.length === 1 ? ' fuente' : ' fuentes'); if (tor) m += '  ·  ' + tor + ' torrents que esta TV no puede abrir'; if (!left && bad.length) m += '  ·  sin respuesta: ' + bad.join(', '); if (!left && !l.length && !all.length) m = 'Ningún addon de la cuenta da fuentes para este título'; info.textContent = m;
      if (cont && !went && !moved && (isTor(lst.st) || !left || found(lst))) resume(); else if (!left) auto(); peek();
    }
    function isTor(st) { return !!st.infoHash && !st.url; }
    /* the last one used, as the addons give it now (links run out) or else as it was */
    function found(u) { var l = all.filter(function (x) { return sameSrc(x.st, u.st); }), e = l.filter(function (x) { return x.st.url === u.st.url; }), f = l.filter(function (x) { return x.from === u.from; }); return isTor(u.st) ? f[0] || l[0] : e[0] || (f.length === 1 ? f[0] : null); }
    function mine(u) { return found(u) || { st: u.st, url: urlOf(u.st), j: judge(u.st, dur), from: u.from, n: -1 }; }
    function resume() { setTimeout(function () { if (went || moved || s.dead || top() !== s || P) return; go(mine(lst)); }, 0); }
    s.again = function () { all.forEach(function (x) { x.j = judge(x.st, dur); }); draw(); };
    /* "Reproducir la mejor fuente directamente": once every addon has answered, or eight seconds after opening */
    function auto() { if (went || moved || s.dead || top() !== s || P || cont || !get('auto', false) || !all.length) return; var b = bestOf(all); peek(); if (job && !keptOf(b.st) && canLook(b.st) && Date.now() - since < 4000) { info.textContent = 'Comprobando la fuente…'; clearTimeout(s.wait); s.wait = setTimeout(auto, 4100 - (Date.now() - since)); return; } go(b); }
    setTimeout(function () { if (cont) resume(); else auto(); }, 8000); setTimeout(peek, 6100);
    s.onfocus = function () { if (!own) moved = 1; };
    add(emb, 'Addon'); draw();
    l.forEach(function (a) { ask(a, 'stream', meta.type, vid, {}, function (err, j) { left--; var n = (a.manifest || {}).name || 'Addon'; if (err) bad.push(n); else add(j && j.streams || [], n); draw(); }, 40000); });
  }, false, true);
}

/* ---- player ---- */
var P = null, osdT, OB = null;
function langName(c) { c = String(c || '').toLowerCase(); var n = { spa: 'Español', es: 'Español', esp: 'Español', spl: 'Español (Latinoamérica)', 'es-419': 'Español (Latinoamérica)', eng: 'Inglés', en: 'Inglés', fre: 'Francés', fra: 'Francés', fr: 'Francés', ita: 'Italiano', it: 'Italiano', por: 'Portugués', pt: 'Portugués', pob: 'Portugués (Brasil)', ger: 'Alemán', deu: 'Alemán', de: 'Alemán', cat: 'Catalán', ca: 'Catalán', jpn: 'Japonés', ja: 'Japonés', und: 'Sin indicar' }; return n[c] || c || 'Sin indicar'; }
function spin(t) { $('spin').classList[t === null ? 'add' : 'remove']('hide'); $('spint').textContent = t || ''; }
function osd(stay) {
  $('osd').classList.remove('hide'); $('sub').classList.add('up'); clearTimeout(osdT);
  if (!stay) osdT = setTimeout(function () { if (!P || P.paused || P.seek !== null || top().menu) return; offBar(); $('osd').classList.add('hide'); $('sub').classList.remove('up'); }, OB ? 9000 : 4500);
}
function saver(on) { try { var c = window.webapis.appcommon; c.setScreenSaver(on ? c.AppCommonScreenSaverState.SCREEN_SAVER_ON : c.AppCommonScreenSaverState.SCREEN_SAVER_OFF); } catch (e) {} }
function play(o) {
  if (!AV) { toast('Este dispositivo no tiene el reproductor de Samsung'); return; }
  P = { o: o, pos: o.at || 0, dur: 0, paused: false, seek: null, cues: null, delay: 0, sub: 'off', ready: false, tried: false, saveAt: 0, item: null };
  document.body.classList.add('playing'); $('player').className = ''; $('menu').classList.add('hide'); $('sub').textContent = ''; dress(o); tick(); osd(true); spin('Abriendo…'); saver(false);
  var me = P; if (isEng(o)) torrent(o); else if (isVia(o.src.url)) round(); else open(o.src.url, P.pos);
  /* the account's own copy read first: what is saved while playing starts from it */
  readItem(o.meta, function (err, it) { if (P === me && !err) P.item = it; });
  P.subs = (o.src.st.subtitles || []).slice(); addons().filter(function (a) { return serves(a, 'subtitles', o.meta.type, o.vid); }).forEach(function (a) { ask(a, 'subtitles', o.meta.type, o.vid, {}, function (e, j) { if (P === me && !e && j) P.subs = P.subs.concat(j.subtitles || []); }); });
}
/* the title's name, what the source is, and the buttons (reached with Down) */
function dress(o) {
  var t = $('osdt'), c = $('ochips'), m = o.meta, b = $('obtns'), x = 0, r = 0; t.textContent = ''; c.textContent = ''; b.textContent = ''; $('hint').textContent = ''; $('oclock').textContent = clock();
  if (m.logo) { var n = el('div', 'hide', o.title, t); pic(m.logo, t, null, function () { n.classList.remove('hide'); }); if (m.type !== 'movie') { n.classList.remove('hide'); n.textContent = o.title.slice(m.name.length).trim() + (o.ep && (o.ep.name || o.ep.title) ? '  ·  ' + (o.ep.name || o.ep.title) : ''); n.style.fontSize = '34px'; t.appendChild(n); } } else t.textContent = o.title;
  [o.src.j.res ? (o.src.j.res === 2160 ? '4K' : o.src.j.res + 'p') : '', o.src.j.tor ? 'Torrent' : ''].filter(Boolean).forEach(function (q) { el('span', '', q, c); });
  $('oline').textContent = [String(m.releaseInfo || m.year || ''), (m.genres || m.genre || []).slice(0, 2).map(function (g) { return GENEN[g] || g; }).join(', '), 'vía ' + o.src.from].filter(Boolean).join('  •  ');
  b.className = 'g'; function btn(ic, right, fn) { var e = act(icon(ic, b, 'ob'), fn); if (right) { e.style.right = r + 'px'; r += 96; } else { e.style.left = x + 'px'; x += 98; } return e; }
  P.pb = btn('p_pause', 0, function () { pause(); }); btn('restart', 0, function () { P.owed = 0; seekBy(-P.pos - 1); }); if (nextEp(o)) btn('p_eps', 0, goNext);
  var l = [['p_src', function () { stop(false, true); }], ['p_cc', function () { options('cc'); }], ['p_aud', function () { options('aud'); }], ['full', function () { P.full = !P.full; try { AV.setDisplayMethod(P.full ? 'PLAYER_DISPLAY_MODE_FULL_SCREEN' : 'PLAYER_DISPLAY_MODE_LETTER_BOX'); toast(P.full ? 'Imagen: llena la pantalla' : 'Imagen: original'); } catch (e) { toast('Esta TV no ha podido cambiar la imagen'); } }]];
  l.forEach(function (q, i) { var e = btn(q[0], 1, q[1]); e.style.right = (l.length - 1 - i) * 96 + 'px'; if (q[0] === 'full') e.innerHTML = '<svg viewBox="0 0 24 24"><path d="M19 12h-2v3h-3v2h5v-5zM7 9h3V7H5v5h2V9zm14-6H3a2 2 0 00-2 2v14a2 2 0 002 2h18a2 2 0 002-2V5a2 2 0 00-2-2zm0 16H3V5h18v14z"/></svg>'; });
}
function goNext() { var o = P.o, n = nextEp(o); if (!n) return; save(true); stop(true); back(); streams(o.meta, n.id, n, 0); }
function onBar() { if (OB || !P || !P.ready) return; OB = { el: $('osd'), focus: null, bar1: 1 }; stack.push(OB); focus($('obtns').querySelector('.f'), OB); osd(P.paused); }
function offBar() { if (!OB) return; var i = stack.indexOf(OB); if (i >= 0) stack.splice(i, 1); if (OB.focus) { OB.focus.classList.remove('focus'); tinge(null); } OB = null; }
/* the place a film is owed: it was to go on there and the player did not jump, so it runs from its start. Until ten minutes of
   it are seen that start is not the person's place: it is not kept, and another source goes on where it was (src/core/place.h) */
function owed() { return P.owed > 30000 && P.pos < P.owed - 30000 && P.pos < 600000 ? P.owed : 0; }
function place() { return owed() || P.pos; }
function isEng(o) { return o.src.url.indexOf(ENG) === 0; }
function mb(b) { return (b / 1e6).toFixed(1).replace('.', ',') + ' MB/s'; }
/* what it gives is learned as it plays (src/core/p2p.c, remember): its best steady rate, and whether the film waited for it: 12 s
   in all and more than a fiftieth of the time. One that never began in 20 s for want of data is slow too */
function tooSlow(x) { return x.wait >= 12000 && x.wait * 50 >= Date.now() - x.on; }
function learn(end) {
  var x = P && P.tor, n = Date.now(), slow, v, need, old; if (!x || x.lost) return; v = x.peak * 8 / 1e6;
  if (!x.on) { if (n - x.t0 < 20000 || x.size && x.peak >= x.size / 5400) return; remember(x.ih, v, 1); return; }
  if (n - x.on < 60000 || !x.peak) return; slow = tooSlow(x); need = x.size && P.dur > 60000 ? x.size * 8 / P.dur / 1000 : 0; remember(x.ih, slow && need ? Math.min(v, 0.75 * need) : v, slow); x.noted = n; x.was = slow;
  if (end) { old = get('torTop', 0); if (v > old) old = old ? old * 0.3 + v * 0.7 : v; else if (slow) old = old * 0.6 + v * 0.4; set('torTop', Math.max(6, Math.min(400, Math.round(old * 10) / 10))); }
}
function measure(j) {
  var x = P.tor, n = Date.now(), d = Math.min(8000, n - x.last), still = P.ready && !P.paused && P.seek === null && !document.hidden && P.pos === x.pos; x.last = n; if (j.size) x.size = j.size;
  x.ema = x.ema ? x.ema * 0.7 + j.speed * 0.3 : j.speed; if (n - x.t0 > 10000 && j.meta) x.peak = Math.max(x.peak, x.ema); x.pos = P.pos;
  if (still && n - P.calm > 15000) { x.wait += d; x.still += d; } else { x.still = 0; if (x.on && !P.ready) x.wait += d; } /* (or it is being opened again) */
  if (!x.on || n - x.on < 60000) return; var slow = tooSlow(x); if (slow && !x.told) { x.told = 1; toast('Ahora no da para este vídeo. En Fuentes puedes elegir otra'); } if (n - (x.noted || 0) > (slow !== x.was ? 60000 : 300000)) learn();
}
/* a torrent: the engine is started, told the trackers, and the player only opens it once its beginning and end are here */
function torrent(o) {
  var me = P, st = o.src.st, m = /\/play\/(\w+)\/(-?\d+)/.exec(o.src.url), t0 = Date.now(), q = (st.sources || []).filter(function (x) { return /^tracker:/.test(x); }).slice(0, 20).map(function (x) { return 'tr=' + encodeURIComponent(x.slice(8)); }), f = (st.behaviorHints || {}).filename; if (f) q.push('f=' + encodeURIComponent(f));
  var turn = P.turn = (P.turn || 0) + 1; function mine() { return P === me && P.turn === turn; } /* (begun again: the earlier turn's answers no longer count) */
  P.opened = 0; if (!P.tor) P.tor = { ih: m[1], t0: t0, peak: 0, ema: 0, wait: 0, still: 0, size: 0, last: t0, pos: -1 };
  spin('Preparando el motor de torrents…');
  function no(why) { if (mine()) { stop(); toast(why); } }
  /* nobody left, or the engine gone, and the film waiting: begun again at the same moment */
  function dead() { if (P.tor.still < 20000) return false; var more = again(); save(); P.pos = place(); P.owed = 0; P.gen = (P.gen || 0) + 1; P.ready = false; P.tor.still = 0; clearTimeout(P.openT); closeAv(); if (!more) { no('Ya no queda nadie que comparta este torrent. Prueba con otro.'); return true; } json('GET', ENG + '/stop', null, function () { if (mine()) torrent(o); }, 5000); return true; }
  engine(function (e) {
    if (!mine()) return; if (e) { P.tor.lost = 1; no(e); return; } spin('Buscando quién comparte la película…');
    function begin() { if (!mine()) return; json('GET', ENG + '/open/' + m[1] + '/' + m[2] + (q.length ? '?' + q.join('&') : ''), null, function (e2) { if (!mine()) return; if (e2) { P.tor.lost = 1; no('El motor de torrents ha fallado: ' + e2); return; } poll(); }); }
    if (get('usb', false)) usbSet(begin); else begin();
  });
  function poll() {
    json('GET', ENG + '/status', null, function (e, j) {
      if (!mine()) return; if (P.opened && (e || !j || !j.peers)) { if (!j) measure({ speed: 0 }); if (dead()) return; }
      if (!e && j) { P.eng = j; measure(j); if (j.usbLost && !P.usbTold) { P.usbTold = 1; toast('El USB ha dejado de responder. La película sigue con la memoria de la TV'); }
        if (!P.opened) {
          if (j.ready) { P.opened = 1; spin('Abriendo…'); open(o.src.url, P.pos); }
          else if (Date.now() - t0 > (j.meta && j.speed > 50000 ? 180000 : 75000)) { no(j.peers ? 'Este torrent va demasiado lento. Prueba con otro.' : 'No se ha encontrado a nadie que comparta este torrent. Prueba con otro.'); return; }
          else spin(!j.peers ? 'Buscando quién comparte la película…' : (j.meta ? 'Descargando el principio…  ' : 'Conectando…  ') + j.peers + ' conectados · ' + mb(j.speed));
        } else tick();
      } else if (!P.opened && Date.now() - t0 > 90000) { P.tor.lost = 1; no('El motor de torrents no responde'); return; }
      P.pollT = setTimeout(poll, P.opened ? 3000 : 1000);
    }, 5000);
  }
}
/* a film whose address doesn't get through directly: Samsung's player reads it from the engine, which takes it through WARP */
function round() { var me = P; P.tried = P.round = true; spin('Probando a través de Cloudflare…'); warpUp(function (e) { if (P !== me) return; if (e) failed('Cloudflare WARP: ' + e); else open(wrap(P.o.src.url), P.pos); }); }
function closeAv() { try { AV.stop(); } catch (e) {} try { AV.close(); } catch (e) {} }
function open(url, at) {
  var me = P, gen = P.gen = (P.gen || 0) + 1; closeAv(); P.ready = false; P.url = url; P.pos = at; P.owed = 0;
  function live() { return P === me && P.gen === gen; } /* (an earlier opening's answers and timers no longer count) */
  function fail(e) { if (!live()) return; failed(String(e && (e.name || e.message) || e)); }
  try {
    AV.open(url); AV.setListener({
      onbufferingstart: function () { if (live()) spin('Cargando…'); },
      onbufferingprogress: function (p) { if (live() && P.ready) spin('Cargando… ' + p + ' %' + (P.eng ? '  ·  ' + P.eng.peers + ' conectados · ' + mb(P.eng.speed) : '')); },
      onbufferingcomplete: function () { if (live()) spin(null); },
      oncurrentplaytime: function (t) { if (live() && P.ready && P.seek === null) { P.pos = +t; tick(); } },
      onstreamcompleted: function () { if (live()) ended(); },
      onerror: fail,
      onsubtitlechange: function (d, text) { if (live() && P.sub === 'in') { $('sub').textContent = clean(text); clearTimeout(P.subT); P.subT = setTimeout(function () { $('sub').textContent = ''; }, +d || 4000); } }
    });
    try { AV.setDisplayRect(0, 0, 1920, 1080); AV.setDisplayMethod('PLAYER_DISPLAY_MODE_LETTER_BOX'); } catch (e) {}
    if (P.o.src.j.res === 2160) try { AV.setStreamingProperty('SET_MODE_4K', 'TRUE'); } catch (e) {}
    var ph = (P.o.src.st.behaviorHints || {}).proxyHeaders, rq = ph && ph.request || {}; Object.keys(rq).forEach(function (k) { if (/^user-agent$/i.test(k)) try { AV.setStreamingProperty('USER_AGENT', rq[k]); } catch (e) {} });
    clearTimeout(P.openT); P.openT = setTimeout(function () { if (live() && !P.ready) failed('tarda demasiado'); }, isEng(P.o) ? 120000 : 60000);
    AV.prepareAsync(function () {
      if (!live()) return; clearTimeout(P.openT);
      try { P.dur = AV.getDuration() || 0; } catch (e) {} var short = P.dur > 0 && at > P.dur + 60000; if (short) P.owed = at; if (P.dur && at > P.dur - 15000) at = 0; /* (short: a notice in the film's place, "downloading...": the place is still owed) */
      function go() { if (!live() || P.ready) return; P.ready = true; P.okAt = P.calm = Date.now(); if (P.tor && !P.tor.on) P.tor.on = P.okAt; if (!short) keepLast(P.o); try { AV.play(); } catch (e) { fail(e); return; } try { AV.setSilentSubtitle(true); } catch (e) {} dressed(); spin(null); osd(); var h = P; setTimeout(function () { hearTracks(h, 0); }, 1500); }
      /* refused, or no answer: it plays from the start, one more jump is tried, and the place is still owed */
      function stay() { if (!live() || P.ready) return; P.owed = at; go(); setTimeout(function () { if (!live() || !owed() || P.seek !== null) return; try { AV.seekTo(at, function () { if (live()) P.owed = 0; }, sorry); } catch (e) { sorry(); } }, 4000); }
      function sorry() { if (live() && owed()) toast('Esta fuente no deja saltar a ' + when(at) + '. Elige otra en Fuentes y seguirá ahí'); }
      if (at > 1000) { setTimeout(stay, isEng(P.o) ? 45000 : 15000); try { AV.seekTo(at, go, stay); } catch (e) { stay(); } } else go();
    }, fail);
  } catch (e) { fail(e); }
}
/* a film that was playing is opened again at the same moment, three times in ten minutes at most */
function again() { var n = Date.now(), l = P.fails = (P.fails || []).filter(function (t) { return n - t < 600000; }); if (l.length >= 3) return false; l.push(n); return true; }
/* opened again: the sound, the subtitle and the picture size that were chosen, and still if it was paused */
function dressed() {
  if (P.audio !== undefined) try { AV.setSelectTrack('AUDIO', P.audio); } catch (e) {} if (P.sub === 'in') try { AV.setSelectTrack('TEXT', P.text); AV.setSilentSubtitle(false); } catch (e) {}
  if (P.full) try { AV.setDisplayMethod('PLAYER_DISPLAY_MODE_FULL_SCREEN'); } catch (e) {} if (P.paused) try { AV.pause(); } catch (e) {}
}
/* one more try with the address a redirect leads to (players of these years do not always follow it) */
function failed(why) {
  var more = P.ready && Date.now() - P.okAt > 60000 && again(); if (P.ready) save(); P.ready = false; if (more && !P.round) P.tried = false; P.pos = place(); P.owed = 0; P.gen = (P.gen || 0) + 1; var me = P, u = P.o.src.url; clearTimeout(P.openT); clearTimeout(P.seekT); P.seek = null; closeAv();
  if (more && P.round) { round(); return; }
  if (!P.tried && isEng(P.o)) { P.tried = true; spin('Probando otra vez…'); clearTimeout(P.pollT); P.turn = (P.turn || 0) + 1; setTimeout(function () { if (P === me) torrent(P.o); }, 1500); return; }
  if (!P.tried) { P.tried = true; spin('Probando otra vez…'); var done = 0, x = new XMLHttpRequest(), to = function (v) { if (done || P !== me) return; done = 1; try { x.abort(); } catch (e) {} open(v || u, P.pos); };
    try { x.open('GET', window.SB_FWD ? window.SB_FWD(u) : u, true); x.setRequestHeader('Range', 'bytes=0-1'); x.timeout = 15000; x.onreadystatechange = function () { if (x.readyState >= 2) to(x.responseURL); }; x.onerror = x.ontimeout = function () { to(); }; x.send(); } catch (e) { to(); } return; }
  if (!P.round && !isEng(P.o) && outside(u) && warpMode() !== 'off') { round(); return; }
  stop(); toast('No se ha podido reproducir esta fuente (' + why + '). Prueba con otra.');
}
function tick() {
  var t = P.seek === null ? P.pos : P.seek; $('fill').style.width = (P.dur ? Math.min(100, t / P.dur * 100) : 0) + '%'; $('cur').textContent = when(t); $('dur').textContent = P.dur ? '-' + when(Math.max(0, P.dur - t)) : ''; if (P.eng) $('hint').textContent = P.eng.peers + ' conectados · ' + mb(P.eng.speed) + (P.eng.usb ? ' · USB' : '');
  $('oend').textContent = P.dur ? 'TERMINA A LAS ' + clock(new Date(Date.now() + P.dur - t)) : ''; $('player').className = (P.paused ? 'paused' : '') + (P.seek !== null ? ' seeking' : ''); if (P.pb && P.pbs !== P.paused) { P.pbs = P.paused; P.pb.innerHTML = D.icons[P.paused ? 'p_play' : 'p_pause']; }
  if (P.cues) { var c = P.cues, k = P.pos - P.delay, out = [], i; for (i = 0; i < c.length && c[i].a <= k; i++) if (c[i].b > k) out.push(c[i].t); var s = out.join('\n'); if ($('sub').textContent !== s) $('sub').textContent = s; }
  if (P.ready && P.pos > 5000 && Date.now() - P.saveAt > 60000) save();
}
/* where the film is, into the account's library */
function save(end) {
  if (!P || !P.item || !P.dur || !P.ready || !end && owed()) return; P.saveAt = Date.now(); var i = P.item, s = i.state = i.state || newItem(P.o.meta).state, now = new Date().toISOString();
  s.video_id = P.o.vid; s.duration = Math.round(P.dur); s.timeOffset = Math.round(P.pos); s.lastWatched = now;
  if (end) { if (P.o.meta.type === 'movie') { s.timeOffset = 0; s.timesWatched = (s.timesWatched || 0) + 1; s.flaggedWatched = 1; } else { var n = nextEp(P.o); if (n) { s.video_id = n.id; s.timeOffset = 1; } else s.timeOffset = 0; } }
  putLib(i); if (stack[0]) stack[0].stale = 1;
}
function nextEp(o) { if (o.meta.type === 'movie') return null; var l = epsOf(o.meta), i; for (i = 0; i < l.length; i++) if (l[i].id === o.vid) { var n = l[i + 1]; return n && epId(n) > 0 && !(n.released && new Date(n.released) > new Date()) ? n : null; } return null; }
function ended() { if (owed()) { stop(false, true); toast('Ese vídeo no era la película entera. Elige otra fuente y seguirá donde ibas'); return; } var o = P.o, n = nextEp(o); save(true); stop(true); if (n) { back(); streams(o.meta, n.id, n, 0); if (!get('auto', false)) toast('Siguiente episodio: elige la fuente'); } else back(); }
function stop(saved, stay) {
  if (!P) return; if (top().menu) shut(); offBar(); learn(true); if (!saved && P.pos > 5000) { stack.forEach(function (q) { if (q.panel) q.at = place(); }); save(!owed() && P.dur > 0 && P.pos > P.dur * 0.93); } var p = P, at = place(); P = null; clearTimeout(p.openT); clearTimeout(p.pollT); if (isEng(p.o)) json('GET', ENG + '/stop', null, noop, 5000); clearTimeout(p.seekT); clearTimeout(p.subT); clearTimeout(osdT); closeAv(); saver(true);
  document.body.classList.remove('playing'); $('player').className = 'hide'; $('spin').classList.add('hide'); see(top());
  if (!saved && p.ready) { p.o.at = at; if (!stay) back(); else { var s = stack.pop(); s.dead = 1; s.el.parentNode.removeChild(s.el); streams(p.o.meta, p.o.vid, p.o.ep, at, true);  } } else if (!saved && top().again) top().again();
}
function pause(want) { if (!P || !P.ready) return; var p = want === undefined ? !P.paused : want; try { if (p) AV.pause(); else AV.play(); P.paused = p; } catch (e) {} tick(); osd(P.paused); if (p) save(); }
function seekBy(ms) {
  if (!P || !P.ready || !P.dur) return; var me = P, n = P.seekN = (P.seekN || 0) + 1; P.seek = Math.max(0, Math.min(P.dur - 5000, (P.seek === null ? P.pos : P.seek) + ms)); tick(); osd(true); clearTimeout(P.seekT);
  P.seekT = setTimeout(function () {
    if (P !== me || P.seekN !== n) return; var t = Math.round(P.seek);
    function ok() { if (P === me && P.seekN === n && P.seek !== null) { spin(null); P.calm = Date.now(); P.pos = t; P.seek = null; tick(); osd(P.paused); } }
    function no() { if (P === me && P.seekN === n) { spin(null); P.seek = null; tick(); osd(P.paused); toast('Esta fuente no deja avanzar'); } }
    spin('Cargando…'); setTimeout(ok, 20000); try { AV.seekTo(t, ok, no); } catch (e) { no(); }
  }, 600);
}
function clean(t) { return String(t || '').replace(/<br\s*\/?>/gi, '\n').replace(/<[^>]*>|\{\\[^}]*\}/g, '').replace(/&nbsp;/g, ' ').replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&amp;/g, '&').trim(); }
function parseSubs(t) {
  var re = /(?:(\d+):)?(\d+):(\d+)[.,](\d+)\s*-->\s*(?:(\d+):)?(\d+):(\d+)[.,](\d+)/, out = [];
  function ms(h, m, s, f) { return ((+h || 0) * 3600 + +m * 60 + +s) * 1000 + +(f + '00').slice(0, 3); }
  String(t).replace(/^\uFEFF/, '').replace(/\r\n?/g, '\n').split(/\n\s*\n/).forEach(function (b) { var l = b.split('\n'), i, m; for (i = 0; i < l.length; i++) if ((m = re.exec(l[i]))) { var x = clean(l.slice(i + 1).join('\n')); if (x) out.push({ a: ms(m[1], m[2], m[3], m[4]), b: ms(m[5], m[6], m[7], m[8]), t: x }); break; } });
  return out.sort(function (a, b) { return a.a - b.a; });
}
function tracks() { try { return AV.getTotalTrackInfo() || []; } catch (e) { return []; } }
function extra(t) { try { return JSON.parse(t.extra_info) || {}; } catch (e) { return {}; } }
function options(what) {
  var box = $('menu'), M = { el: box, focus: null }; box.textContent = ''; box.classList.remove('hide'); var body = el('div', 'scroll', null, box); body.style.cssText = 'width:720px;padding:44px 40px 100px'; box.style.padding = 0; stack.push(M); M.close = function () { box.classList.add('hide'); box.textContent = ''; };
  M.menu = 1; clearTimeout(osdT); var tr = tracks(), au = tr.filter(function (t) { return t.type === 'AUDIO'; }), tx = tr.filter(function (t) { return t.type === 'TEXT'; }), g;
  function opt(g, name, on, fn) { var e = act(el('div', 'item' + (on ? ' on def' : ''), name, g), function () { fn(); shut(); }); if (on) { e.textContent = ''; icon('check', e); e.appendChild(document.createTextNode(name)); g._last = e; } return e; }
  if (what === 'aud') {
    el('h2', '', 'Audio', body); g = group(body, '', 1); if (!au.length) act(el('div', 'item', 'Un solo audio', g), shut);
    au.forEach(function (t, i) { var x = extra(t); opt(g, langName(x.language) + (x.fourCC ? ' · ' + x.fourCC : '') + (x.channels ? ' · ' + x.channels + ' canales' : ''), P.audio === undefined ? !i : P.audio === t.index, function () { try { AV.setSelectTrack('AUDIO', t.index); P.audio = t.index; } catch (e) { toast('Esta TV no ha podido cambiar el audio'); } }); });
  } else {
    if (P.cues) { el('h2', '', 'Sincronizar', body); g = group(body, '', 1); var v = el('div', 'dim', '', body), sh = function () { v.textContent = 'Retraso: ' + (P.delay / 1000).toFixed(1).replace('.', ',') + ' s'; }; sh(); act(el('div', 'item', 'Mostrar antes', g), function () { P.delay -= 500; sh(); }); act(el('div', 'item', 'Mostrar después', g), function () { P.delay += 500; sh(); }); }
    el('h2', '', 'Subtítulos', body); g = group(body, '', 1); opt(g, 'Desactivados', P.sub === 'off', function () { subOff(); });
    tx.forEach(function (t) { var x = extra(t); opt(g, langName(x.track_lang || x.language) + ' · del vídeo', P.sub === 'in' && P.text === t.index, function () { subOff(); try { AV.setSelectTrack('TEXT', t.index); AV.setSilentSubtitle(false); P.sub = 'in'; P.text = t.index; } catch (e) { toast('Esta TV no ha podido poner ese subtítulo'); } }); });
    var seen = {}, pri = { spa: 0, es: 0, spl: 1, eng: 2, en: 2 }; (P.subs || []).filter(function (u) { var l = u.lang; seen[l] = (seen[l] || 0) + 1; u._n = seen[l]; return u.url && u._n <= (pri[l] !== undefined ? 5 : 1); }).sort(function (a, b) { return (pri[a.lang] === undefined ? 9 : pri[a.lang]) - (pri[b.lang] === undefined ? 9 : pri[b.lang]) || a._n - b._n; }).slice(0, 30).forEach(function (u) { opt(g, langName(u.lang) + (u._n > 1 ? ' ' + u._n : ''), P.sub === u, function () { subLoad(u); }); });
  }
  focusFirst(M);
}
function shut() { var m = top(); if (m.menu) { stack.pop(); m.close(); osd(P && P.paused); } }
function subOff() { P.sub = 'off'; P.cues = null; P.delay = 0; $('sub').textContent = ''; try { AV.setSilentSubtitle(true); } catch (e) {} }
function subLoad(u) { var me = P; subOff(); P.sub = u; xhr('GET', u.url, null, function (err, t) { if (P !== me || P.sub !== u) return; var c = err ? [] : parseSubs(t); if (!c.length) { P.sub = 'off'; toast('No se ha podido cargar ese subtítulo'); return; } P.cues = c; tick(); toast('Subtítulos: ' + langName(u.lang)); }); }

/* ---- settings: the list at the left, the page of the one in focus at the right ---- */
function full(s, cls) { s.el.className += ' ' + (cls || 'glow'); var v = el('div', '', null, s.el); v.style.cssText = 'position:absolute;left:0;top:0;width:1920px;height:1080px;overflow:hidden'; var b = el('div', 'scroll', null, v); b.style.paddingTop = '60px'; return b; }
function toggle(g, t, d, key, def, fn) { var o = el('div', 'opt', null, g), w; el('div', '', t, o); if (d) el('div', 'd', d, o); w = el('span', 'sw' + (get(key, def) ? ' on' : ''), null, o); el('i', '', null, w); return act(o, function () { var v = !get(key, def); set(key, v); w.classList[v ? 'add' : 'remove']('on'); if (fn) fn(v); }); }
var SETS = [
  ['set_play', 'Reproducción', function (s, b) { var g = group(b, '', 1); toggle(g, 'Reproducir la mejor fuente directamente', 'Al darle a Reproducir empieza sola la que mejor va en esta TV, sin enseñar la lista. Desde el reproductor puedes cambiarla', 'auto', false); toggle(g, 'Comprobar las mejores fuentes', 'Mira por dentro los mejores enlaces directos antes de ponerlos: su idioma y su imagen de verdad', 'probe', true);
    var lr = act(row1(g, 'Idioma de las fuentes', 'Mandan la calidad y que no se pare. Entre parecidas gana la que tenga este idioma, aunque lleve más', langSay(lang1())), function () { set('lang1', lang2()); lr.lastChild.textContent = langSay(lang1()); }); return [g]; }],
  ['set_net', 'Bloqueos (Cloudflare)', function (s, b) {
    el('div', 'note', 'Cloudflare WARP abre lo que bloquea tu operadora. Es gratis y no hay que instalar nada. Vale para addons, carteles y enlaces directos; los torrents van por la conexión de casa.', b);
    var g = group(b, '', 1), modes = [['auto', 'Solo si algo no responde', 'Recomendado'], ['always', 'Siempre', 'Más lento'], ['off', 'Apagado', '']], mark = function () { items(g).forEach(function (o, i) { o.lastChild.textContent = modes[i][0] === warpMode() ? '●' : ''; }); };
    modes.forEach(function (m) { var o = act(row1(g, m[1], m[2], ' '), function () { set('warpMode', m[0]); via = {}; warpFail = 0; mark(); if (m[0] === 'off') { warpOk = false; raw('GET', ENG + '/warp/stop', null, noop, 5000); toast('Cloudflare WARP apagado'); } else if (m[0] === 'always') { toast('Conectando con Cloudflare…'); warpUp(function (e) { toast(e ? 'Cloudflare WARP no funciona: ' + e : 'Conectado a través de Cloudflare'); }); } }); if (m[0] === warpMode()) g._last = o; }); mark(); return [g]; }],
  ['p_src', 'Torrents', function (s, b) {
    var u = group(b, '', 1), now = 'Guarda ahí la película por delante de lo que ves, así se para menos. Se borra al terminar', t = toggle(u, 'Guardar los torrents en un USB', now, 'usb', false, function () { t.children[1].textContent = 'Mirando el USB…'; engine(function (e) { if (e) { t.children[1].textContent = e; return; } usbSet(function (j, free) { t.children[1].textContent = get('usb', false) ? usbSays(j, free) : now; }); }); });
    if (get('usb', false)) engine(function (e) { if (!e) usbSet(function (j, free) { if (get('usb', false)) t.children[1].textContent = usbSays(j, free); }); });
    el('div', 'note', 'La TV los reproduce sola. Si va justa, también puede usar un ordenador de casa con Stremio abierto: escribe su dirección, por ejemplo http://192.168.1.20:11470. Déjalo vacío para no usarlo.', b);
    var g = group(b, '', 1), i = el('input', '', null, g); i.type = 'text'; i.value = get('server', ''); i.placeholder = 'Dirección del ordenador (opcional)'; act(i, function () { i.focus(); });
    s.search = function () { var v = i.value.trim(); if (v && !/^https?:\/\//i.test(v)) v = 'http://' + v; if (v && !/:\d+\/*$/.test(v) && /^http:/i.test(v)) v = v.replace(/\/+$/, '') + ':11470'; i.value = v; set('server', v); if (!v) { toast('Sin ordenador: la TV lo hace sola'); return; } json('GET', v.replace(/\/+$/, '') + '/settings', null, function (e) { toast(e ? 'Guardado, pero ese ordenador no responde' : 'Ordenador conectado'); }, 6000); }; return [u, g]; }],
  ['set_acct', 'Cuenta y perfiles', function (s, b) {
    var g = group(b, '', 1), m = get('email', ''), sure = 0; if (m) el('div', 'note', m, b); b.insertBefore(b.lastChild, g); if (!m) b.appendChild(g);
    act(row1(g, 'Cambiar de perfil', 'Crear, editar y elegir quién está viendo', me().name), function () { whos(); });
    act(row1(g, 'Actualizar addons y biblioteca', 'Trae los cambios hechos en otros aparatos', ''), function () { toast('Actualizando…'); syncAddons(function (e) { syncLib(function (f) { toast(e || f ? 'No se ha podido actualizar: ' + (e || f) : 'Actualizado: ' + addons().length + ' addons'); }); }); });
    act(row1(g, 'Cambiar de cuenta', 'Otra cuenta de Stremio, solo con su PIN', ''), function () { accounts(); });
    act(row1(g, 'Cerrar sesión', acctOf(m) ? 'Quita esta cuenta de la TV' : 'En esta TV', ''), function () { function go() { if (!sure) { sure = 1; toast('Pulsa otra vez para cerrar la sesión en esta TV'); setTimeout(function () { sure = 0; }, 5000); return; } if (acctOf(m)) { forget(m); if (accts().length) accounts(); else login(); return; } json('POST', API + 'logout', { authKey: get('key', null) }, noop); signedOut(); } if (sure || !acctOf(m)) go(); else acctGuard(true, go); }); return [g]; }],
  ['set_addon', 'Addons', function (s, b) { el('div', 'note', 'Son los de tu cuenta de Stremio. Se añaden y se quitan desde el móvil o el ordenador.', b); var g = group(b, '', 1); addons().forEach(function (a) { act(row1(g, (a.manifest || {}).name || '', String((a.manifest || {}).description || '').slice(0, 120), ''), noop).classList.add('wide'); }); return [g]; }],
  ['info', 'Acerca de', function (s, b) { el('div', 'note', 'Stremio Claude ' + VERSION + ' para Samsung de 2017', b); var g = group(b, '', 1); act(row1(g, 'Comprobar conexión', 'Mira si funcionan los addons, los torrents y Cloudflare', ''), function () { checks(); }); el('div', 'note', 'Listas de cada plataforma: JustWatch. Fichas: Cinemeta. Letra: Inter (SIL Open Font License). El motor de torrents y WARP usan software libre: sus licencias van dentro de la aplicación.', b); return [g]; }]];
function settings() {
  screen(function (s) {
    s.el.className += ' glow'; menu(s, 'set'); s.bar = null; s.up = 60; var L = group(s.el, 'sets', 1), p = el('div', 'pane', null, s.el), b = el('div', 'scroll', null, p), shown = -1;
    function show(i) { if (i === shown) return; shown = i; b.textContent = ''; b._y = 0; b.style.transform = 'none'; s.search = null; el('h1', '', SETS[i][1], b); SETS[i][2](s, b).forEach(function (g) { g.setAttribute('data-side', 'r'); g._left = function () { return L; }; }); items(L).forEach(function (e, j) { e.classList[i === j ? 'add' : 'remove']('on'); }); }
    SETS.forEach(function (x, i) { var e = act(el('div', 'set' + (i ? '' : ' def'), null, L), function () { move('R'); }); icon(x[0], e); el('span', '', x[1], e); e._i = i; });
    L._onfocus = function (e) { show(e._i); }; L._right = function () { return b.querySelector('.g'); };
    var k = el('div', 'keys', null, s.el); el('u', '', 'OK', k); el('span', '', 'Abrir', k); el('u', '', '↩', k); el('span', '', 'Salir de ajustes', k); focus(items(L)[0], s); s.onroot = function () { if (groupOf(s.focus) !== L && document.contains(s.focus)) { enter(L, 'L'); return true; } board('home'); return true; };
  }, true);
}
function checks() {
  screen(function (s) {
    var b = full(s); el('h1', 'big', 'Comprobar conexión', b); el('div', 'dim', 'Si algo sale en rojo, hazle una foto a esta pantalla.', b);
    var g = group(b, '', 1); act(el('span', 'btn', 'Volver', g), back); g.style.margin = '20px 0';
    function line(n) { var d = el('div', 'chk', n + ': ', b), r = el('span', 'dim', '…', d); return function (ok, t) { r.className = ok ? 'ok' : 'bad'; r.textContent = t; }; }
    function safe(f) { try { return f() || '?'; } catch (e) { return 'no disponible'; } }
    line('TV')(true, [safe(function () { return window.webapis.productinfo.getRealModel(); }), safe(function () { return window.webapis.productinfo.getFirmware(); }), 'Tizen ' + safe(function () { return window.tizen.systeminfo.getCapability('http://tizen.org/feature/platform.version'); })].join(' · '));
    line('Navegador')(true, (/Chrom\w+\/[\d.]+/.exec(navigator.userAgent) || ['desconocido'])[0]);
    line('Reproductor de Samsung')(!!AV, AV ? 'disponible ' + safe(function () { return AV.getVersion(); }) : 'no está');
    var en = line('Motor de torrents'); engine(function (e, j) { en(!e, e || 'bien (' + j.version + ', Node ' + j.node + ')'); if (e || !get('usb', false)) return; var ul = line('USB para torrents'); usbSet(function (u, free) { ul(!!u.ok || !u.found && !u.error, usbSays(u, free) + (u.dir ? ' · ' + u.dir : '')); }); });
    var wl = line('Cloudflare WARP'); if (warpMode() === 'off') wl(true, 'apagado'); else warpUp(function (e) { if (e) { wl(false, 'no funciona: ' + e); return; } var t = Date.now(); raw('GET', wrap('https://www.cloudflare.com/cdn-cgi/trace'), null, function (e2, b) { var on = /warp=(on|plus)/.test(b || ''); wl(!e2 && on, e2 ? 'conecta, pero no carga: ' + (b || e2) : on ? 'bien (' + (Date.now() - t) + ' ms, sale por ' + (/loc=(\w+)/.exec(b) || [0, '?'])[1] + ')' : 'conecta, pero Cloudflare no lo reconoce'); }, 30000); });
    function net(n, u) { var l = line(n), t = Date.now(); xhr('GET', u, null, function (e, b, x) { var up = x && x.status > 0; l(up, up ? (x.warp ? 'bien por Cloudflare (' : 'bien (') + (Date.now() - t) + ' ms)' : e); }, 15000); }
    net('Listas de plataformas', JW + '?query=%7B__typename%7D'); net('Cuenta de Stremio', 'https://api.strem.io/'); net('Inicio con código', LINK + 'read?code=0000');
    var im = line('Carteles'), p = new Image(); p.onload = function () { im(true, 'bien'); }; p.onerror = function () { im(false, 'no cargan'); }; var pu = 'https://images.metahub.space/poster/small/tt0111161/img'; p.src = window.SB_FWD ? window.SB_FWD(pu) : pu;
    addons().slice(0, 12).forEach(function (a) { net('Addon ' + ((a.manifest || {}).name || ''), base(a) + '/manifest.json'); });
  });
}

/* ---- signing in: a code on the TV, opened on the phone; no password typed here ---- */
function signedOut(msg) { if (P) stop(true); if (acctOf(mailNow())) acctSet(mailNow(), { key: '' }); chosen = 0; /* (a remembered one stays on the list, to sign in again) */ ['key', 'addons', 'email'].forEach(function (k) { try { localStorage.removeItem(k); } catch (e) {} }); lib = {}; login(); if (msg) toast(msg); }
function login() {
  screen(function (s) {
    var b = full(s); b.className += ' login'; b.style.paddingTop = 0; pic('logo.png', b, 'logo'); el('h1', '', 'Entra con tu cuenta de Stremio', b);
    var info = el('div', 'dim', 'Preparando el código…', b), qr = el('div', '', null, b), code = el('div', 'code', '', b), t, made = 0, c = null;
    var g = group(b); act(el('span', 'btn', 'Nuevo código', g), make); act(el('span', 'btn', 'Comprobar conexión', g), checks); if (accts().length) { act(el('span', 'btn', 'Cuentas de esta TV', g), function () { accounts(); }); s.onroot = function () { accounts(); return true; }; }
    function who(k, n) { json('POST', API + 'getUser', { authKey: k }, function (e, j) { var r = j && j.result; if (r && r.email) { signIn(r.email, k); return; } if (n > 2 || j && j.error) { login(); toast('No se ha podido entrar: ' + (e || j && j.error && j.error.message || 'sin respuesta')); return; } setTimeout(function () { who(k, n + 1); }, 1500); }); } /* (never in without knowing whose it is: one account's people and films mixed with another's) */
    function make() { made = Date.now(); json('GET', LINK + 'create', null, function (e, j) { if (s.dead) return; if (e || !j || !j.code) { info.textContent = 'No se ha podido pedir el código: ' + (e || 'sin respuesta') + '. Se reintenta en unos segundos.'; made = Date.now() - 225000; return; }
      c = j.code; code.textContent = c; info.textContent = 'Escanea el código con el móvil o abre link.stremio.com/' + c; qr.textContent = ''; pic(j.qrcode, qr, 'qr'); }); }
    function poll() { if (s.dead) return; t = setTimeout(poll, 3000); if (Date.now() - made > 240000) { make(); return; } if (!c) return;
      json('GET', LINK + 'read?code=' + encodeURIComponent(c), null, function (e, j) { var k = !e && j && j.result && j.result.authKey; if (!k || s.dead) return; s.dead = 1; clearTimeout(t); info.textContent = 'Entrando…'; who(k, 0); }); }
    make(); t = setTimeout(poll, 3000);
  }, true);
}
function start(fresh) {
  if (get('sw', '')) bring(get('sw', '')); /* (the TV went off while changing accounts) */
  if (!get('key', null)) { if (accts().length) accounts(); else login(); return; }
  var b, s = screen(function (s) { b = full(s); b.className += ' login'; pic('logo.png', b, 'logo'); s.m = el('div', 'msg', 'Cargando tu cuenta…', b); }, true), left = 2, bad = null, who = fresh || !get('email', '');
  function done(e) { bad = bad || e; if (--left || s.dead) return; if (!addons().length) { s.m.textContent = 'No se ha podido cargar la cuenta: ' + bad; var g = group(b); act(el('span', 'btn', 'Reintentar', g), function () { start(true); }); act(el('span', 'btn', 'Comprobar conexión', g), checks); if (accts().length > 1) act(el('span', 'btn', 'Cambiar de cuenta', g), function () { accounts(); }); focusFirst(s); return; } if (accts().length) keepAcct(); function in_() { whos(); } if (needPin()) newPin('Elige un PIN de 4 cifras para la cuenta de ' + people().list[0].name, function (p) { acctSet(mailNow(), { pin: p }); in_(); }, true); else in_(); if (bad) toast('Algo no se ha podido actualizar: ' + bad); }
  /* (left-overs of a TV switched off mid-film go now) */
  engine(function (e) { if (!e && get('usb', false)) usbSet(noop); }); if (!get('usb', false) && !get('usbTold', false)) usbDrives(function (d) { if (d.length) { set('usbTold', true); setTimeout(function () { toast('USB detectado. Puedes usarlo para los torrents en Ajustes, Torrents'); }, 9000); } }); if (warpMode() === 'always') warpUp(noop); raw('GET', 'https://www.cloudflare.com/cdn-cgi/trace', null, function (e, t) { var m = /loc=([A-Z]{2})/.exec(t || ''); if (m) set('geo', m[1]); }, 8000);
  syncAddons(done); if (who) api('getUser', {}, function (e, r) { if (r && r.email) { set('email', r.email); ownerIs(r.email); } done(null); }); else { ownerIs(get('email', '')); done(null); }
}


/* ---- the remote ---- */
var K = { 37: 'L', 38: 'U', 39: 'R', 40: 'D', 13: 'OK', 10009: 'BACK', 27: 'BACK', 415: 'PLAY', 19: 'PAUSE', 10252: 'TOGGLE', 413: 'STOP', 412: 'REW', 417: 'FF', 65376: 'DONE', 65385: 'CANCEL' }, NUM = /^(4[89]|5[0-7])$/;
document.addEventListener('keydown', function (ev) {
  var k = K[ev.keyCode], s = top(), typing = document.activeElement && document.activeElement.tagName === 'INPUT'; if (s && s.digit && NUM.test(ev.keyCode)) { s.digit(String.fromCharCode(ev.keyCode)); return; } if (!k || !s) return;
  if (typing) {
    if (k === 'DONE' || k === 'OK') { ev.preventDefault(); document.activeElement.blur(); if (s.search) s.search(); return; }
    if (k === 'CANCEL' || k === 'BACK') { ev.preventDefault(); document.activeElement.blur(); return; }
    if (k === 'U' || k === 'D') { ev.preventDefault(); document.activeElement.blur(); move(k); } return;
  }
  ev.preventDefault(); if (ev.repeat && (k === 'OK' || k === 'PLAY' || k === 'BACK')) return; /* held down: once */
  if (P && s.bar1) {
    osd(P.paused); if (k === 'BACK' || k === 'U') { offBar(); osd(P.paused); } else if (k === 'OK') s.focus && s.focus._go(); else if (k === 'L' || k === 'R') move(k); else if (k === 'TOGGLE') pause(); else if (k === 'PLAY') pause(false); else if (k === 'PAUSE') pause(true); else if (k === 'STOP') stop(); return;
  }
  if (P && !s.menu) {
    if (k === 'BACK' || k === 'STOP') { if (!P.ready) { stop(); toast('Cancelado'); } else stop(); }
    else if (k === 'OK' || k === 'TOGGLE') pause(); else if (k === 'PLAY') pause(false); else if (k === 'PAUSE') pause(true);
    else if (k === 'L') seekBy(-10000); else if (k === 'R') seekBy(10000); else if (k === 'REW') seekBy(-60000); else if (k === 'FF') seekBy(60000);
    else if (k === 'D' && P.ready) onBar(); else if (k === 'U') osd(P.paused); return;
  }
  if (s.menu) { if (k === 'BACK' || k === 'L') shut(); else if (k === 'STOP') { shut(); stop(); } else if (k === 'OK') s.focus && s.focus._go(); else if (k === 'U' || k === 'D') move(k); else if (k === 'TOGGLE') pause(); return; }
  if (k === 'BACK') back(); else if (k === 'OK' || k === 'PLAY') { if (s.focus && s.focus._go) s.focus._go(); } else if (k === 'L' || k === 'U' || k === 'R' || k === 'D') move(k);
});
document.addEventListener('visibilitychange', function () {
  if (!P || !P.ready) return;
  if (document.hidden) { save(); try { AV.suspend(); } catch (e) {} } else { try { AV.restore(); P.paused = false; P.calm = Date.now(); } catch (e) { stop(); } }
});
['MediaPlayPause', 'MediaPlay', 'MediaPause', 'MediaStop', 'MediaRewind', 'MediaFastForward', '0', '1', '2', '3', '4', '5', '6', '7', '8', '9'].forEach(function (n) { try { window.tizen.tvinputdevice.registerKey(n); } catch (e) {} });
window.onerror = function (m, f, l) { toast('Error: ' + m + ' (' + l + ')'); };
window.SB = { parseSubs: parseSubs, judge: judge, heard: heard, bestOf: bestOf, serves: serves, forKids: forKids, forKidsCm: forKidsCm, state: function () { return { P: P, stack: stack, lib: lib, people: people() }; } };
start();
})();
