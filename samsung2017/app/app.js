/* Stremio Claude for Samsung TVs of 2017 (Tizen 3.0): a web app, as these sets have no .NET for the native one.
   Chromium 47: ES5 only (tests/run.sh checks it). Films play in Samsung's own player (webapis.avplay). */
(function () {
'use strict';
var VERSION = '0.3.0', API = 'https://api.strem.io/api/', LINK = 'https://link.stremio.com/api/';
var AV = null; try { AV = window.webapis && window.webapis.avplay || null; } catch (e) {}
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

/* ---- screens and the remote's focus: groups (.g) of focusable things (.f); a grid has data-cols ---- */
var stack = [];
function screen(build, root) {
  if (root) { stack.forEach(function (s) { s.dead = 1; }); stack = []; $('ui').textContent = ''; }
  else if (stack.length) stack[stack.length - 1].el.classList.add('hide');
  var s = { el: el('div', 'scr', null, $('ui')), focus: null };
  s.el.style.cssText = 'position:absolute;left:0;top:0;width:1920px;height:1080px;overflow:hidden';
  stack.push(s); s.body = el('div', 'scroll', null, s.el);
  build(s); if (!s.focus) focusFirst(s); return s;
}
function top() { return stack[stack.length - 1]; }
function back() {
  if (stack.length < 2) { exitAsk(); return; }
  var s = stack.pop(); s.dead = 1; if (s.close) s.close(); s.el.parentNode.removeChild(s.el);
  var t = top(); t.el.classList.remove('hide'); if (t.onback) t.onback();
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
  s.focus = e; e.classList.add('focus'); var g = groupOf(e); g._last = e;
  scrollTo(s, g, e); if (g._onfocus) g._onfocus(e); if (s.onfocus) s.onfocus(e, g);
}
function focusFirst(s) { var e = s.el.querySelector('.f.def') || s.el.querySelector('.f'); if (e) focus(e, s); }
function offTop(e, root) { var y = 0; while (e && e !== root) { y += e.offsetTop; e = e.offsetParent; } return y; }
function offLeft(e, root) { var x = 0; while (e && e !== root) { x += e.offsetLeft; e = e.offsetParent; } return x; }
function scrollTo(s, g, e) {
  if (!s.body) return;
  var strip = g.classList.contains('strip') ? g : null;
  if (strip) { var x = e.offsetLeft, off = Math.max(0, x - 5 * 238); strip.style.transform = off ? 'translateX(' + -off + 'px)' : 'none'; }
  var y = offTop(e, s.body), h = e.offsetHeight, H = s.el.offsetHeight || 1080, m = strip ? 330 : 260, cur = s.sy || 0;
  if (y + h + 90 - cur > H) cur = y + h + 90 - H; if (y - m < cur) cur = Math.max(0, y - m);
  s.sy = cur; s.body.style.transform = cur ? 'translateY(' + -cur + 'px)' : 'none';
}
function move(dir) {
  var s = top(), e = s.focus; if (!e || !document.contains(e)) { focusFirst(s); return; }
  var g = groupOf(e), l = items(g), i = l.indexOf(e), cols = +g.getAttribute('data-cols') || 0;
  if (dir === 'L' || dir === 'R') {
    if (cols === 1) return; var n = i + (dir === 'R' ? 1 : -1);
    if (cols && Math.floor(n / cols) !== Math.floor(i / cols)) return;
    if (l[n]) focus(l[n]); return;
  }
  if (cols) { var k = i + (dir === 'D' ? cols : -cols); if (dir === 'D' && !l[k] && Math.floor(i / cols) < Math.floor((l.length - 1) / cols)) k = l.length - 1; if (l[k]) { focus(l[k]); return; } }
  var gs = Array.prototype.slice.call(s.el.querySelectorAll('.g')).filter(function (q) { return items(q).length; }), gi = gs.indexOf(g) + (dir === 'D' ? 1 : -1), t = gs[gi]; if (!t) return;
  var tl = items(t); focus(t._last && tl.indexOf(t._last) >= 0 ? t._last : +t.getAttribute('data-cols') && dir === 'U' ? tl[tl.length - 1] : tl[0]);
}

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

/* ---- library: the account's own, so a film goes on where it was on any device ---- */
var lib = {};
function syncLib(cb) {
  api('datastoreGet', { collection: 'libraryItem', ids: [], all: true }, function (err, r) {
    if (!err && r && r.forEach) { lib = {}; r.forEach(function (i) { if (i && i._id) lib[i._id] = i; }); } cb(err);
  });
}
function putLib(it) { it._mtime = new Date().toISOString(); lib[it._id] = it; api('datastorePut', { collection: 'libraryItem', changes: [it] }, noop); }
function newItem(m) {
  var now = new Date().toISOString();
  return { _id: m.id, name: m.name || '', type: m.type, poster: m.poster || '', posterShape: m.posterShape || 'poster', removed: true, temp: true, _ctime: now, _mtime: now,
    state: { lastWatched: now, timeWatched: 0, timeOffset: 0, overallTimeWatched: 0, timesWatched: 0, flaggedWatched: 0, duration: 0, video_id: '', watched: '', noNotif: false },
    behaviorHints: { defaultVideoId: null, featuredVideoId: null, hasScheduledVideos: false } };
}
/* the account's copy as it is now, changed and sent back; not sent when it could not be read, so nothing is overwritten */
function changeLib(m, fn, cb) {
  api('datastoreGet', { collection: 'libraryItem', ids: [m.id], all: false }, function (err, r) {
    if (err || !r) { if (cb) cb(err || 'Error'); return; }
    var it = r[0] || newItem(m); if (!it.state) it.state = newItem(m).state; fn(it); putLib(it); if (cb) cb(null, it);
  });
}
function inLib(id) { return !!(lib[id] && !lib[id].removed); }
function frac(it) { var s = it && it.state || {}; return s.duration > 0 ? Math.min(1, s.timeOffset / s.duration) : 0; }
function going() {
  return Object.keys(lib).map(function (k) { return lib[k]; }).filter(function (i) { return (!i.removed || i.temp) && i.type !== 'other' && i.state && i.state.timeOffset > 0 && frac(i) < 0.96; })
    .sort(function (a, b) { return Date.parse(b._mtime) - Date.parse(a._mtime); }).slice(0, 20);
}

/* ---- cards and rows ---- */
function card(m, parent, prog) {
  var c = act(el('div', 'card', null, parent), function () { detail(m); }), n = el('div', 'n', m.name || '', c);
  function bare() { n.classList.remove('hide'); }
  if (m.poster) { n.classList.add('hide'); pic(m.poster, c, null, bare); }
  if (prog) { n.classList.remove('hide'); n.classList.add('over'); c.appendChild(n); el('div', 'p', null, c).style.width = Math.round(prog * 100) + '%'; }
  return c;
}
function row(parent, title, sub) {
  var h = el('h2', '', title, parent); if (sub) { h.appendChild(document.createTextNode(' ')); el('small', '', sub, h); }
  var b = el('div', 'rowbox', null, parent), g = group(b, 'strip'); g._box = [h, b]; return g;
}
function dropRow(s, g) { if (s.focus && groupOf(s.focus) === g) move('U'); g._box.forEach(function (x) { if (x.parentNode) x.parentNode.removeChild(x); }); }
/* rows asked for as the focus nears them, never all at once */
function lazyRows(s, list, extra) {
  var next = 0, busy = 0;
  function pump() {
    if (s.dead) return; var gs = s.el.querySelectorAll('.g'), at = s.focus ? Array.prototype.indexOf.call(gs, groupOf(s.focus)) : 0;
    while (next < list.length && busy < 3 && gs.length + busy - at < 6) one(list[next++]);
  }
  function one(x) {
    busy++; var g = row(s.body, catName(x), (x.a.manifest || {}).name), w = el('div', 'dim', 'Cargando…', g);
    ask(x.a, 'catalog', x.c.type, x.c.id, extra || {}, function (err, j) {
      busy--; if (s.dead) return; var ms = !err && j && j.metas || []; if (w.parentNode) g.removeChild(w);
      if (!ms.length) dropRow(s, g);
      else { ms.slice(0, 18).forEach(function (m) { card(m, g); });
        if (ms.length > 18 && !extra) act(el('div', 'card more', 'Ver más', g), function () { gridPage(x); }); s.found = 1; if (!s.focus) focusFirst(s); }
      if (s.onrows) s.onrows(next >= list.length && !busy); pump();
    });
  }
  s.onfocus = pump; pump();
}
var MENU = [['Inicio', home], ['Películas', function () { home('movie'); }], ['Series', function () { home('series'); }], ['Buscar', search], ['Ajustes', settings]];
function menu(s, on) {
  var t = group(s.body, 'top'); pic('logo.png', t);
  MENU.forEach(function (m, i) { var b = act(el('span', 'btn' + (i === on ? ' on def' : ''), m[0], t), function () { if (i === 0) home(); else m[1](); }); if (i === on) t._last = b; });
}
function home(type) {
  type = typeof type === 'string' ? type : null;
  var s = screen(function (s) {
    menu(s, type === 'movie' ? 1 : type === 'series' ? 2 : 0);
    var g = going().filter(function (i) { return !type || i.type === type; });
    if (g.length) { var r = row(s.body, 'Seguir viendo'); g.forEach(function (i) { card({ id: i._id, type: i.type, name: i.name, poster: i.poster }, r, frac(i)); }); focus(items(r)[0], s); }
    var saved = Object.keys(lib).map(function (k) { return lib[k]; }).filter(function (i) { return !i.removed && (!type || i.type === type); }).sort(function (a, b) { return Date.parse(b._mtime) - Date.parse(a._mtime); }).slice(0, 20);
    if (saved.length) { var q = row(s.body, 'Mi biblioteca'); saved.forEach(function (i) { card({ id: i._id, type: i.type, name: i.name, poster: i.poster }, q); }); }
    var list = catalogs(type); s.onrows = function (all) { if (all && !s.found && !s.told) { s.told = 1; el('div', 'msg', 'No se ha podido cargar ningún catálogo. Mira Ajustes > Comprobar conexión.', s.body); } };
    lazyRows(s, list);
  }, true);
  s.home = 1; s.onback = function () { if (s.stale) { s.stale = 0; home(type); } };
}
function gridPage(x) {
  screen(function (s) {
    el('h1', '', catName(x), s.body).style.paddingTop = '50px'; var g = group(s.body, 'grid', 7), skip = 0, busy = 0, end = 0, seen = {};
    function more() {
      if (busy || end || s.dead) return; busy = 1;
      ask(x.a, 'catalog', x.c.type, x.c.id, skip ? { skip: skip } : {}, function (err, j) {
        busy = 0; if (s.dead) return; var ms = (!err && j && j.metas || []), fresh = ms.filter(function (m) { if (seen[m.id]) return false; seen[m.id] = 1; return true; });
        skip += ms.length; if (!fresh.length || !extraOf(x.c, 'skip')) end = 1;
        fresh.forEach(function (m) { card(m, g); }); if (!s.focus) focusFirst(s);
      });
    }
    s.onfocus = function (e) { var l = items(g); if (l.length - l.indexOf(e) < 15) more(); }; more();
  });
}

/* ---- search ---- */
function search() {
  screen(function (s) {
    menu(s, 3); var g = group(s.body), i = el('input', '', null, g), t, last = ''; i.type = 'text'; i.placeholder = 'Título de la película o serie';
    act(i, function () { i.focus(); }); s.input = i; var res = el('div', '', null, s.body);
    function go() {
      var q = i.value.trim(); if (q.length < 2 || q === last) return; last = q; res.textContent = '';
      var box = { el: s.el, body: res, focus: null }, l = catalogs(null, true); s.sub && (s.sub.dead = 1); s.sub = box;
      Object.defineProperty(box, 'focus', { get: function () { return s.focus; }, set: function (v) { s.focus = v; } });
      box.onrows = function (all) { if (all && !box.found) { res.textContent = ''; el('div', 'msg', 'Sin resultados para «' + q + '»', res); } };
      lazyRows(box, l, { search: q }); s.onfocus = box.onfocus;
    }
    s.search = go; i.oninput = function () { clearTimeout(t); t = setTimeout(go, 900); }; focus(i, s);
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
    var w = el('div', 'msg', 'Cargando ' + (m.name || '') + '…', s.body);
    getMeta(m, function (err, meta) {
      if (s.dead) return; s.body.removeChild(w);
      if (err) { meta = { id: m.id, type: m.type, name: m.name, poster: m.poster, videos: [] }; toast(err); }
      if (meta.background) { var b = pic(meta.background, s.el, 'bg'); if (b) s.el.insertBefore(b, s.body); }
      s.paint = function () { s.body.textContent = ''; s.focus = null; s.sy = 0; paint(s, meta); }; s.paint(); s.onback = s.paint;
    });
  });
}
function when(ms) { var t = Math.floor(ms / 1000), h = Math.floor(t / 3600), n = Math.floor(t / 60) % 60, c = t % 60; return (h ? h + ':' + (n < 10 ? '0' : '') : '') + n + ':' + (c < 10 ? '0' : '') + c; }
function paint(s, meta) {
  var it = lib[meta.id], st = it && it.state || {}, eps = epsOf(meta), series = eps.length > 0 && meta.type !== 'movie';
  el('h1', '', meta.name, s.body).style.paddingTop = '110px';
  el('div', 'dim', [meta.releaseInfo || meta.year, meta.runtime, meta.imdbRating && 'IMDb ' + meta.imdbRating, (meta.genres || meta.genre || []).slice(0, 3).join(', ')].filter(Boolean).join('  ·  '), s.body);
  el('div', 'desc', meta.description || '', s.body);
  var g = group(s.body), cur = null, resume = st.timeOffset > 0 && frac(it) < 0.96 ? st.timeOffset : 0;
  if (series) { cur = eps.filter(function (v) { return v.id === st.video_id; })[0]; if (!cur) { cur = eps.filter(function (v) { return epId(v) > 0; })[0] || eps[0]; resume = 0; } }
  var vid = series ? cur.id : (meta.behaviorHints || {}).defaultVideoId || (eps[0] && eps[0].id) || meta.id;
  var lab = series ? ' T' + epId(cur) + ' E' + epNo(cur) : '';
  act(el('span', 'btn big def', (resume > 1000 ? 'Continuar' + lab + ' en ' + when(resume) : 'Reproducir' + lab), g), function () { streams(meta, vid, cur, resume); });
  if (resume > 1000) act(el('span', 'btn big', 'Desde el principio', g), function () { streams(meta, vid, cur, 0); });
  var lb = act(el('span', 'btn big', inLib(meta.id) ? 'Quitar de mi biblioteca' : 'Añadir a mi biblioteca', g), function () {
    var add = !inLib(meta.id); changeLib(meta, function (i) { i.removed = !add; i.temp = false; }, function (e) { if (e) { toast('No se ha podido guardar: ' + e); return; } lb.textContent = add ? 'Quitar de mi biblioteca' : 'Añadir a mi biblioteca'; stack[0].stale = 1; });
  });
  if (series) {
    var seasons = []; eps.forEach(function (v) { if (seasons.indexOf(epId(v)) < 0) seasons.push(epId(v)); });
    el('h2', '', 'Temporadas', s.body); var sg = group(s.body), list = group(s.body, '', 1), now = s.season === undefined ? epId(cur) : s.season;
    var fill = function (n) {
      s.season = n; list.textContent = ''; items(sg).forEach(function (b) { b.classList[b._n === n ? 'add' : 'remove']('on'); if (b._n === n) sg._last = b; });
      eps.filter(function (v) { return epId(v) === n; }).forEach(function (v) {
        var d = v.released && new Date(v.released), future = d && d > new Date();
        var r = act(el('div', 'item', null, list), function () { streams(meta, v.id, v, v.id === st.video_id ? resume : 0); });
        el('div', 't', epNo(v) + '. ' + (v.name || v.title || 'Episodio ' + epNo(v)) + (v.id === st.video_id && resume > 1000 ? '  —  vas por ' + when(resume) : ''), r);
        if (future) el('div', 'warn', 'Se estrena el ' + d.getDate() + '/' + (d.getMonth() + 1) + '/' + d.getFullYear(), r);
      });
    };
    seasons.forEach(function (n) { var b = act(el('span', 'btn', n ? 'Temporada ' + n : 'Especiales', sg), function () { fill(n); }); b._n = n; }); fill(now);
  }
  focusFirst(s);
}

/* ---- sources, the ones this TV plays best first ---- */
function sizeOf(st, t) { var b = st.behaviorHints && +st.behaviorHints.videoSize; if (b) return b / 1e9; var m = /(\d+(?:[.,]\d+)?)\s*(GB|GiB|MB|MiB)/i.exec(t); return m ? parseFloat(m[1].replace(',', '.')) / (/^m/i.test(m[2]) ? 1000 : 1) : 0; }
function judge(st) {
  var t = [st.name, st.title, st.description, st.behaviorHints && st.behaviorHints.filename].filter(Boolean).join(' '), o = { text: t, warn: [], score: 0 }, gb = sizeOf(st, t);
  o.res = /2160|\b4k\b|\buhd\b/i.test(t) ? 2160 : /1080|full\s?hd|\bfhd\b/i.test(t) ? 1080 : /720/.test(t) ? 720 : /480|576|\bsd\b/i.test(t) ? 480 : 0;
  o.score = { 2160: 62, 1080: 60, 720: 40, 480: 20, 0: 25 }[o.res]; o.gb = gb;
  if (gb > 30) { o.score -= 35; o.warn.push('muy pesada: puede cortarse'); } else if (gb > 18) o.score -= 12;
  if (/\bAV1\b/i.test(t)) { o.score -= 100; o.warn.push('AV1: esta TV no lo reproduce'); }
  if (/true-?hd/i.test(t)) { o.score -= 20; o.warn.push('audio TrueHD: puede no oírse'); }
  if (/dolby.?vision|\bDo?V[iI]?\b/.test(t) && !/HDR/i.test(t)) { o.score -= 50; o.warn.push('solo Dolby Vision: puede verse con mal color'); }
  if (/\b(HD)?(CAM|TS|TELESYNC|SCREENER)(Rip)?\b/.test(t)) o.score -= 45;
  if (/\[(RD|AD|PM|TB|DL|OC)\+\]|⚡/.test(t)) o.score += 25; else if (/\[(RD|AD|PM|TB|DL|OC) download\]|⏳|⬇/i.test(t)) { o.score -= 40; o.warn.push('hay que descargarla antes'); }
  if (/castellano|espa[nñ]ol|spanish|🇪🇸/i.test(t)) o.score += 10; else if (/latino|🇲🇽/i.test(t)) o.score += 5;
  if (st.infoHash && !st.url) { /* a torrent: enough people, and a size this TV's engine keeps up with. A listing's seeds are a claim, not a promise */
    var m = /(?:👤|seed\w*\s*:?|semillas\s*:?)\s*(\d+)/i.exec(t); o.seeds = m ? +m[1] : null; o.tor = 1; o.score -= 6;
    if (o.seeds !== null) { if (o.seeds < 3) { o.score -= 40; o.warn.push('casi nadie la comparte'); } else if (o.seeds < 12) o.score -= 15; else if (o.seeds >= 50) o.score += 8; }
    if (gb > 12) { o.score -= 20; if (gb <= 30) o.warn.push('grande para un torrent: puede cortarse'); } else if (gb > 6) o.score -= 5;
    if (o.res === 2160) o.score -= 8;
  }
  var ph = st.behaviorHints && st.behaviorHints.proxyHeaders; if (ph && ph.request && Object.keys(ph.request).some(function (k) { return !/^user-agent$/i.test(k); })) { o.score -= 30; o.warn.push('pide cabeceras que esta TV no puede enviar'); }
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
function server() { return (get('server', '') || '').replace(/\/+$/, ''); }
function urlOf(st) {
  if (st.url && /^https?:/i.test(st.url)) return st.url;
  if (st.infoHash && !server()) return /^[0-9a-f]{40}$/i.test(st.infoHash) ? ENG + '/play/' + String(st.infoHash).toLowerCase() + '/' + (st.fileIdx === undefined || st.fileIdx === null ? -1 : st.fileIdx) : null;
  if (st.infoHash) return server() + '/' + String(st.infoHash).toLowerCase() + '/' + (st.fileIdx === undefined || st.fileIdx === null ? -1 : st.fileIdx);
  return null;
}
function streams(meta, vid, ep, at) {
  screen(function (s) {
    var name = meta.name + (ep && meta.type !== 'movie' ? '  T' + epId(ep) + ' E' + epNo(ep) : ''); el('h1', '', name, s.body).style.paddingTop = '50px';
    var info = el('div', 'dim', 'Buscando fuentes…', s.body), g = group(s.body, '', 1), all = [], tor = 0, moved = 0, left, bad = []; el('div', '', null, s.body); g.style.marginTop = '24px';
    var emb = ep && ep.streams || [], l = addons().filter(function (a) { return serves(a, 'stream', meta.type, vid); }); left = l.length;
    function add(list, from) { list.forEach(function (st) { var u = urlOf(st); if (!u) { if (st.infoHash) tor++; return; } var j = judge(st); all.push({ st: st, url: u, j: j, from: from, n: all.length }); }); }
    function draw() {
      if (s.dead) return; all.sort(function (a, b) { return b.j.score - a.j.score || a.n - b.n; });
      var keep = moved && s.focus && s.focus._x; g.textContent = ''; s.focus = null;
      all.slice(0, 60).forEach(function (x, i) {
        var r = act(el('div', 'item', null, g), function () { play({ meta: meta, vid: vid, ep: ep, at: at, src: x, title: name }); }); r._x = x;
        var h = el('div', 't', null, r); if (!i) el('span', 'tag', 'Recomendada', h);
        h.appendChild(document.createTextNode([x.j.res ? (x.j.res === 2160 ? '4K' : x.j.res + 'p') : '', x.j.gb ? x.j.gb.toFixed(1) + ' GB' : '', x.j.tor ? 'Torrent' + (x.j.seeds !== null ? ' (' + x.j.seeds + ' compartiendo)' : '') : '', x.from].filter(Boolean).join('  ·  ')));
        if (x.j.warn.length) el('div', 'warn', x.j.warn.join(' · '), r);
        el('div', 'dim', [x.st.name, x.st.title || x.st.description].filter(Boolean).join('\n'), r); if (keep === x) s.focus = r;
      });
      var f = s.focus; s.focus = null; if (f) focus(f, s); else focusFirst(s);
      var m = left > 0 ? 'Buscando fuentes… (' + all.length + ')' : all.length + ' fuentes';
      if (tor) m += '  ·  ' + tor + ' torrents que esta TV no puede abrir';
      if (!left && bad.length) m += '  ·  sin respuesta: ' + bad.join(', ');
      if (!left && !l.length && !all.length) m = 'Ningún addon de la cuenta da fuentes para este título';
      info.textContent = m;
    }
    s.onfocus = function (e) { if (items(g).indexOf(e) > 0) moved = 1; };
    add(emb, 'Addon'); draw();
    l.forEach(function (a) { ask(a, 'stream', meta.type, vid, {}, function (err, j) { left--; var n = (a.manifest || {}).name || 'Addon'; if (err) bad.push(n); else add(j && j.streams || [], n); draw(); }, 40000); });
  });
}

/* ---- player ---- */
var P = null, osdT, HINT = $('hint').textContent;
function langName(c) { c = String(c || '').toLowerCase(); var n = { spa: 'Español', es: 'Español', esp: 'Español', spl: 'Español (Latinoamérica)', 'es-419': 'Español (Latinoamérica)', eng: 'Inglés', en: 'Inglés', fre: 'Francés', fra: 'Francés', fr: 'Francés', ita: 'Italiano', it: 'Italiano', por: 'Portugués', pt: 'Portugués', pob: 'Portugués (Brasil)', ger: 'Alemán', deu: 'Alemán', de: 'Alemán', cat: 'Catalán', ca: 'Catalán', jpn: 'Japonés', ja: 'Japonés', und: 'Sin indicar' }; return n[c] || c || 'Sin indicar'; }
function spin(t) { $('spin').classList[t === null ? 'add' : 'remove']('hide'); $('spint').textContent = t || ''; }
function osd(stay) { $('osd').classList.remove('hide'); $('sub').classList.add('up'); clearTimeout(osdT); if (!stay) osdT = setTimeout(function () { if (P && !P.paused && P.seek === null) { $('osd').classList.add('hide'); $('sub').classList.remove('up'); } }, 4000); }
function saver(on) { try { var c = window.webapis.appcommon; c.setScreenSaver(on ? c.AppCommonScreenSaverState.SCREEN_SAVER_ON : c.AppCommonScreenSaverState.SCREEN_SAVER_OFF); } catch (e) {} }
function play(o) {
  if (!AV) { toast('Este dispositivo no tiene el reproductor de Samsung'); return; }
  P = { o: o, pos: o.at || 0, dur: 0, paused: false, seek: null, cues: null, delay: 0, sub: 'off', ready: false, tried: false, saveAt: 0, item: null };
  document.body.classList.add('playing'); $('player').classList.remove('hide'); $('menu').classList.add('hide'); $('sub').textContent = ''; $('osdt').textContent = o.title; tick(); osd(true); spin('Abriendo…'); saver(false);
  var me = P; if (isEng(o)) torrent(o); else if (isVia(o.src.url)) round(); else open(o.src.url, P.pos);
  /* the account's own copy read first: what is saved while playing starts from it */
  api('datastoreGet', { collection: 'libraryItem', ids: [o.meta.id], all: false }, function (err, r) { if (P === me && !err && r) P.item = r[0] || newItem(o.meta); });
  P.subs = (o.src.st.subtitles || []).slice(); addons().filter(function (a) { return serves(a, 'subtitles', o.meta.type, o.vid); }).forEach(function (a) { ask(a, 'subtitles', o.meta.type, o.vid, {}, function (e, j) { if (P === me && !e && j) P.subs = P.subs.concat(j.subtitles || []); }); });
}
function isEng(o) { return o.src.url.indexOf(ENG) === 0; }
function mb(b) { return (b / 1e6).toFixed(1).replace('.', ',') + ' MB/s'; }
/* a torrent: the engine is started, told the trackers, and the player only opens it once its beginning and end are here */
function torrent(o) {
  var me = P, st = o.src.st, m = /\/play\/(\w+)\/(-?\d+)/.exec(o.src.url), t0 = Date.now(), q = (st.sources || []).filter(function (x) { return /^tracker:/.test(x); }).slice(0, 20).map(function (x) { return 'tr=' + encodeURIComponent(x.slice(8)); }), f = (st.behaviorHints || {}).filename; if (f) q.push('f=' + encodeURIComponent(f));
  spin('Preparando el motor de torrents…');
  function no(why) { if (P === me) { stop(); toast(why); } }
  engine(function (e) {
    if (P !== me) return; if (e) { no(e); return; } spin('Buscando quién comparte la película…');
    json('GET', ENG + '/open/' + m[1] + '/' + m[2] + (q.length ? '?' + q.join('&') : ''), null, function (e2) { if (P !== me) return; if (e2) { no('El motor de torrents ha fallado: ' + e2); return; } poll(); });
  });
  function poll() {
    json('GET', ENG + '/status', null, function (e, j) {
      if (P !== me) return;
      if (!e && j) { P.eng = j;
        if (!P.opened) {
          if (j.ready) { P.opened = 1; spin('Abriendo…'); open(o.src.url, P.pos); }
          else if (Date.now() - t0 > (j.meta && j.speed > 50000 ? 180000 : 75000)) { no(j.peers ? 'Este torrent va demasiado lento. Prueba con otro.' : 'No se ha encontrado a nadie que comparta este torrent. Prueba con otro.'); return; }
          else spin(!j.peers ? 'Buscando quién comparte la película…' : (j.meta ? 'Descargando el principio…  ' : 'Conectando…  ') + j.peers + ' conectados · ' + mb(j.speed));
        } else tick();
      } else if (!P.opened && Date.now() - t0 > 90000) { no('El motor de torrents no responde'); return; }
      P.pollT = setTimeout(poll, P.opened ? 3000 : 1000);
    }, 5000);
  }
}
/* a film whose address doesn't get through directly: Samsung's player reads it from the engine, which takes it through WARP */
function round() { var me = P; P.tried = P.round = true; spin('Probando a través de Cloudflare…'); warpUp(function (e) { if (P !== me) return; if (e) failed('Cloudflare WARP: ' + e); else open(wrap(P.o.src.url), P.pos); }); }
function closeAv() { try { AV.stop(); } catch (e) {} try { AV.close(); } catch (e) {} }
function open(url, at) {
  var me = P; closeAv(); P.ready = false; P.url = url;
  function fail(e) { if (P !== me || P.url !== url) return; failed(String(e && (e.name || e.message) || e)); }
  try {
    AV.open(url); AV.setListener({
      onbufferingstart: function () { if (P === me) spin('Cargando…'); },
      onbufferingprogress: function (p) { if (P === me && P.ready) spin('Cargando… ' + p + ' %' + (P.eng ? '  ·  ' + P.eng.peers + ' conectados · ' + mb(P.eng.speed) : '')); },
      onbufferingcomplete: function () { if (P === me) spin(null); },
      oncurrentplaytime: function (t) { if (P === me && P.ready && P.seek === null) { P.pos = +t; tick(); } },
      onstreamcompleted: function () { if (P === me) ended(); },
      onerror: fail,
      onsubtitlechange: function (d, text) { if (P === me && P.sub === 'in') { $('sub').textContent = clean(text); clearTimeout(P.subT); P.subT = setTimeout(function () { $('sub').textContent = ''; }, +d || 4000); } }
    });
    try { AV.setDisplayRect(0, 0, 1920, 1080); AV.setDisplayMethod('PLAYER_DISPLAY_MODE_LETTER_BOX'); } catch (e) {}
    if (P.o.src.j.res === 2160) try { AV.setStreamingProperty('SET_MODE_4K', 'TRUE'); } catch (e) {}
    var ph = (P.o.src.st.behaviorHints || {}).proxyHeaders, rq = ph && ph.request || {}; Object.keys(rq).forEach(function (k) { if (/^user-agent$/i.test(k)) try { AV.setStreamingProperty('USER_AGENT', rq[k]); } catch (e) {} });
    clearTimeout(P.openT); P.openT = setTimeout(function () { if (P === me && !P.ready && P.url === url) failed('tarda demasiado'); }, isEng(P.o) ? 120000 : 60000);
    AV.prepareAsync(function () {
      if (P !== me || P.url !== url) return; clearTimeout(P.openT);
      try { P.dur = AV.getDuration() || 0; } catch (e) {} if (P.dur && at > P.dur - 15000) at = 0;
      function go() { if (P !== me || P.ready) return; P.ready = true; try { AV.play(); } catch (e) { fail(e); return; } try { AV.setSilentSubtitle(true); } catch (e) {} spin(null); osd(); }
      if (at > 1000) { setTimeout(go, 15000); try { AV.seekTo(at, go, go); } catch (e) { go(); } } else go();
    }, fail);
  } catch (e) { fail(e); }
}
/* one more try with the address a redirect leads to (players of these years do not always follow it) */
function failed(why) {
  var me = P, u = P.o.src.url; clearTimeout(P.openT); closeAv();
  if (!P.tried && isEng(P.o)) { P.tried = true; spin('Probando otra vez…'); setTimeout(function () { if (P === me) open(u, P.pos); }, 1500); return; }
  if (!P.tried) { P.tried = true; spin('Probando otra vez…'); var done = 0, x = new XMLHttpRequest(), to = function (v) { if (done || P !== me) return; done = 1; try { x.abort(); } catch (e) {} open(v || u, P.pos); };
    try { x.open('GET', window.SB_FWD ? window.SB_FWD(u) : u, true); x.setRequestHeader('Range', 'bytes=0-1'); x.timeout = 15000; x.onreadystatechange = function () { if (x.readyState >= 2) to(x.responseURL); }; x.onerror = x.ontimeout = function () { to(); }; x.send(); } catch (e) { to(); } return; }
  if (!P.round && !isEng(P.o) && outside(u) && warpMode() !== 'off') { round(); return; }
  stop(); toast('No se ha podido reproducir esta fuente (' + why + '). Prueba con otra.');
}
function tick() {
  var t = P.seek === null ? P.pos : P.seek; $('fill').style.width = (P.dur ? Math.min(100, t / P.dur * 100) : 0) + '%'; $('cur').textContent = (P.paused ? '❚❚ ' : '') + when(t); $('dur').textContent = P.dur ? when(P.dur) : ''; if (P.eng) $('hint').textContent = 'Torrent: ' + P.eng.peers + ' conectados · ' + mb(P.eng.speed) + ' · ▼ audio y subtítulos';
  if (P.cues) { var c = P.cues, k = P.pos - P.delay, out = [], i; for (i = 0; i < c.length && c[i].a <= k; i++) if (c[i].b > k) out.push(c[i].t); var s = out.join('\n'); if ($('sub').textContent !== s) $('sub').textContent = s; }
  if (P.ready && P.pos > 5000 && Date.now() - P.saveAt > 60000) save();
}
/* where the film is, into the account's library */
function save(end) {
  if (!P || !P.item || !P.dur || !P.ready) return; P.saveAt = Date.now(); var i = P.item, s = i.state = i.state || newItem(P.o.meta).state, now = new Date().toISOString();
  s.video_id = P.o.vid; s.duration = Math.round(P.dur); s.timeOffset = Math.round(P.pos); s.lastWatched = now;
  if (end) { if (P.o.meta.type === 'movie') { s.timeOffset = 0; s.timesWatched = (s.timesWatched || 0) + 1; s.flaggedWatched = 1; } else { var n = nextEp(P.o); if (n) { s.video_id = n.id; s.timeOffset = 1; } else s.timeOffset = 0; } }
  putLib(i); if (stack[0]) stack[0].stale = 1;
}
function nextEp(o) { if (o.meta.type === 'movie') return null; var l = epsOf(o.meta), i; for (i = 0; i < l.length; i++) if (l[i].id === o.vid) { var n = l[i + 1]; return n && epId(n) > 0 && !(n.released && new Date(n.released) > new Date()) ? n : null; } return null; }
function ended() { var o = P.o, n = nextEp(o); save(true); stop(true); if (n) { back(); streams(o.meta, n.id, n, 0); toast('Siguiente episodio: elige la fuente'); } }
function stop(saved) {
  if (!P) return; if (top().menu) shut(); if (!saved && P.pos > 5000) save(P.dur > 0 && P.pos > P.dur * 0.93); var p = P; P = null; clearTimeout(p.openT); clearTimeout(p.pollT); $('hint').textContent = HINT; if (isEng(p.o)) json('GET', ENG + '/stop', null, noop, 5000); clearTimeout(p.seekT); clearTimeout(p.subT); closeAv(); saver(true);
  document.body.classList.remove('playing'); $('player').classList.add('hide'); $('spin').classList.add('hide');
  if (!saved && p.ready) { p.o.at = p.pos; back(); }
}
function pause(want) { if (!P || !P.ready) return; var p = want === undefined ? !P.paused : want; try { if (p) AV.pause(); else AV.play(); P.paused = p; } catch (e) {} tick(); osd(P.paused); if (p) save(); }
function seekBy(ms) {
  if (!P || !P.ready || !P.dur) return; var me = P; P.seek = Math.max(0, Math.min(P.dur - 5000, (P.seek === null ? P.pos : P.seek) + ms)); tick(); osd(true); clearTimeout(P.seekT);
  P.seekT = setTimeout(function () { if (P !== me) return; var t = Math.round(P.seek); function ok() { if (P === me && P.seek !== null) { P.pos = t; P.seek = null; tick(); osd(P.paused); } } spin('Cargando…'); setTimeout(ok, 20000);
    try { AV.seekTo(t, function () { if (P === me) spin(null); ok(); }, function () { if (P === me) { spin(null); P.seek = null; toast('Esta fuente no deja avanzar'); } }); } catch (e) { P.seek = null; spin(null); } }, 600);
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
function options() {
  var box = $('menu'), M = { el: box, focus: null }; box.textContent = ''; box.classList.remove('hide'); M.body = el('div', '', null, box); stack.push(M); M.close = function () { box.classList.add('hide'); box.textContent = ''; };
  M.menu = 1; var tr = tracks(), au = tr.filter(function (t) { return t.type === 'AUDIO'; }), tx = tr.filter(function (t) { return t.type === 'TEXT'; });
  function opt(g, name, on, fn) { return act(el('div', 'item', (on ? '● ' : '') + name, g), function () { fn(); shut(); }); }
  el('h2', '', 'Audio', M.body); var g = group(M.body, '', 1); if (!au.length) el('div', 'dim', 'Un solo audio', g);
  au.forEach(function (t, i) { var x = extra(t); opt(g, langName(x.language) + (x.fourCC ? ' · ' + x.fourCC : '') + (x.channels ? ' · ' + x.channels + ' canales' : ''), P.audio === undefined ? !i : P.audio === t.index, function () { try { AV.setSelectTrack('AUDIO', t.index); P.audio = t.index; } catch (e) { toast('Esta TV no ha podido cambiar el audio'); } }); });
  el('h2', '', 'Subtítulos', M.body); g = group(M.body, '', 1); opt(g, 'Desactivados', P.sub === 'off', function () { subOff(); });
  tx.forEach(function (t) { var x = extra(t); opt(g, langName(x.track_lang || x.language) + ' · del vídeo', P.sub === 'in' && P.text === t.index, function () { subOff(); try { AV.setSelectTrack('TEXT', t.index); AV.setSilentSubtitle(false); P.sub = 'in'; P.text = t.index; } catch (e) { toast('Esta TV no ha podido poner ese subtítulo'); } }); });
  var seen = {}, pri = { spa: 0, es: 0, spl: 1, eng: 2, en: 2 }; (P.subs || []).filter(function (u) { var l = u.lang; seen[l] = (seen[l] || 0) + 1; u._n = seen[l]; return u.url && u._n <= (pri[l] !== undefined ? 5 : 1); }).sort(function (a, b) { return (pri[a.lang] === undefined ? 9 : pri[a.lang]) - (pri[b.lang] === undefined ? 9 : pri[b.lang]) || a._n - b._n; }).slice(0, 30).forEach(function (u) { opt(g, langName(u.lang) + (u._n > 1 ? ' ' + u._n : ''), P.sub === u, function () { subLoad(u); }); });
  if (P.cues) { el('h2', '', 'Sincronizar subtítulos', M.body); g = group(M.body, '', 1); var v = el('div', 'dim', '', g), sh = function () { v.textContent = 'Retraso: ' + (P.delay / 1000).toFixed(1) + ' s'; }; sh(); act(el('div', 'item', 'Mostrar antes', g), function () { P.delay -= 500; sh(); }); act(el('div', 'item', 'Mostrar después', g), function () { P.delay += 500; sh(); }); }
  focusFirst(M);
}
function shut() { var m = top(); if (m.menu) { stack.pop(); m.close(); osd(P && P.paused); } }
function subOff() { P.sub = 'off'; P.cues = null; P.delay = 0; $('sub').textContent = ''; try { AV.setSilentSubtitle(true); } catch (e) {} }
function subLoad(u) { var me = P; subOff(); P.sub = u; xhr('GET', u.url, null, function (err, t) { if (P !== me || P.sub !== u) return; var c = err ? [] : parseSubs(t); if (!c.length) { P.sub = 'off'; toast('No se ha podido cargar ese subtítulo'); return; } P.cues = c; tick(); toast('Subtítulos: ' + langName(u.lang)); }); }

/* ---- settings ---- */
function settings() {
  screen(function (s) {
    menu(s, 4); el('h2', '', 'Cuenta', s.body); var g = group(s.body); el('div', 'dim', get('email', ''), g).style.marginBottom = '14px';
    act(el('span', 'btn', 'Actualizar addons y biblioteca', g), function () { toast('Actualizando…'); syncAddons(function (e) { syncLib(function (f) { toast(e || f ? 'No se ha podido actualizar: ' + (e || f) : 'Actualizado: ' + addons().length + ' addons'); }); }); });
    var sure = 0; act(el('span', 'btn', 'Cerrar sesión', g), function () { if (!sure) { sure = 1; toast('Pulsa otra vez para cerrar la sesión en esta TV'); setTimeout(function () { sure = 0; }, 5000); return; } json('POST', API + 'logout', { authKey: get('key', null) }, noop); signedOut(); });
    el('h2', '', 'Usar un ordenador para los torrents (opcional)', s.body); el('div', 'dim', 'La TV ya reproduce torrents sola. Si va justa, escribe la dirección de un ordenador de casa con Stremio abierto: http://192.168.1.20:11470', s.body).style.marginBottom = '14px';
    var g2 = group(s.body), i = el('input', '', null, g2); i.type = 'text'; i.value = get('server', ''); act(i, function () { i.focus(); }); s.input = i;
    s.search = function () { var v = i.value.trim(); if (v && !/^https?:\/\//i.test(v)) v = 'http://' + v; if (v && !/:\d+\/*$/.test(v) && /^http:/i.test(v)) v = v.replace(/\/+$/, '') + ':11470'; i.value = v; set('server', v); if (!v) { toast('Sin servidor'); return; } json('GET', v.replace(/\/+$/, '') + '/settings', null, function (e) { toast(e ? 'Guardado, pero ese servidor no responde' : 'Servidor conectado'); }, 6000); };
    el('h2', '', 'Cloudflare WARP, para lo que bloquea tu operadora', s.body); el('div', 'dim', 'Gratis y sin instalar nada. Vale para addons, carteles y enlaces directos; los torrents van por la conexión de casa.', s.body).style.marginBottom = '14px';
    var gw = group(s.body), modes = [['auto', 'Solo si algo no responde'], ['always', 'Siempre'], ['off', 'Apagado']], mark = function () { items(gw).forEach(function (b, i) { b.classList[modes[i][0] === warpMode() ? 'add' : 'remove']('on'); }); };
    modes.forEach(function (m) { act(el('span', 'btn', m[1], gw), function () { set('warpMode', m[0]); via = {}; warpFail = 0; mark(); if (m[0] === 'off') { warpOk = false; raw('GET', ENG + '/warp/stop', null, noop, 5000); toast('Cloudflare WARP apagado'); } else if (m[0] === 'always') { toast('Conectando con Cloudflare…'); warpUp(function (e) { toast(e ? 'Cloudflare WARP no funciona: ' + e : 'Conectado a través de Cloudflare'); }); } }); }); mark();
    el('h2', '', 'Diagnóstico', s.body); var g3 = group(s.body); act(el('span', 'btn', 'Comprobar conexión', g3), function () { checks(); }); el('div', 'dim', 'Versión ' + VERSION + ' (de prueba)', s.body);
  }, true);
}
function checks() {
  screen(function (s) {
    el('h1', '', 'Comprobar conexión', s.body).style.paddingTop = '50px'; el('div', 'dim', 'Si algo sale en rojo, hazle una foto a esta pantalla.', s.body);
    var g = group(s.body, '', 1); act(el('div', 'item', 'Volver', g), back); g.style.margin = '20px 0';
    function line(n) { var d = el('div', '', n + ': ', s.body), r = el('span', 'dim', '…', d); d.style.lineHeight = '44px'; return function (ok, t) { r.className = ok ? 'ok' : 'bad'; r.textContent = t; }; }
    function safe(f) { try { return f() || '?'; } catch (e) { return 'no disponible'; } }
    line('TV')(true, [safe(function () { return window.webapis.productinfo.getRealModel(); }), safe(function () { return window.webapis.productinfo.getFirmware(); }), 'Tizen ' + safe(function () { return window.tizen.systeminfo.getCapability('http://tizen.org/feature/platform.version'); })].join(' · '));
    line('Navegador')(true, (/Chrom\w+\/[\d.]+/.exec(navigator.userAgent) || ['desconocido'])[0]);
    line('Reproductor de Samsung')(!!AV, AV ? 'disponible ' + safe(function () { return AV.getVersion(); }) : 'no está');
    var en = line('Motor de torrents'); engine(function (e, j) { en(!e, e || 'bien (' + j.version + ', Node ' + j.node + ')'); });
    var wl = line('Cloudflare WARP'); if (warpMode() === 'off') wl(true, 'apagado'); else warpUp(function (e) { if (e) { wl(false, 'no funciona: ' + e); return; } var t = Date.now(); raw('GET', wrap('https://www.cloudflare.com/cdn-cgi/trace'), null, function (e2, b) { var on = /warp=(on|plus)/.test(b || ''); wl(!e2 && on, e2 ? 'conecta, pero no carga: ' + (b || e2) : on ? 'bien (' + (Date.now() - t) + ' ms, sale por ' + (/loc=(\w+)/.exec(b) || [0, '?'])[1] + ')' : 'conecta, pero Cloudflare no lo reconoce'); }, 30000); });
    function net(n, u) { var l = line(n), t = Date.now(); xhr('GET', u, null, function (e, b, x) { var up = x && x.status > 0; l(up, up ? (x.warp ? 'bien por Cloudflare (' : 'bien (') + (Date.now() - t) + ' ms)' : e); }, 15000); }
    net('Cuenta de Stremio', 'https://api.strem.io/'); net('Inicio con código', LINK + 'read?code=0000');
    var im = line('Carteles'), p = new Image(); p.onload = function () { im(true, 'bien'); }; p.onerror = function () { im(false, 'no cargan'); }; var pu = 'https://images.metahub.space/poster/small/tt0111161/img'; p.src = window.SB_FWD ? window.SB_FWD(pu) : pu;
    addons().slice(0, 12).forEach(function (a) { net('Addon ' + ((a.manifest || {}).name || ''), base(a) + '/manifest.json'); });
  });
}

/* ---- signing in: a code on the TV, opened on the phone; no password typed here ---- */
function signedOut(msg) { if (P) stop(true); ['key', 'addons', 'email'].forEach(function (k) { try { localStorage.removeItem(k); } catch (e) {} }); lib = {}; login(); if (msg) toast(msg); }
function login() {
  screen(function (s) {
    s.body.className += ' login'; pic('logo.png', s.body, 'logo'); el('h1', '', 'Entra con tu cuenta de Stremio', s.body).style.marginTop = '20px';
    var info = el('div', 'dim', 'Preparando el código…', s.body), qr = el('div', '', null, s.body), code = el('div', 'code', '', s.body), t, made = 0, c = null; code.style.margin = '10px 0 30px';
    var g = group(s.body); act(el('span', 'btn', 'Nuevo código', g), make); act(el('span', 'btn', 'Comprobar conexión', g), checks);
    function make() { made = Date.now(); json('GET', LINK + 'create', null, function (e, j) { if (s.dead) return; if (e || !j || !j.code) { info.textContent = 'No se ha podido pedir el código: ' + (e || 'sin respuesta') + '. Se reintenta en unos segundos.'; made = Date.now() - 225000; return; }
      c = j.code; code.textContent = c; info.textContent = 'Escanea el código con el móvil o abre link.stremio.com/' + c; qr.textContent = ''; pic(j.qrcode, qr, 'qr'); }); }
    function poll() { if (s.dead) return; t = setTimeout(poll, 3000); if (Date.now() - made > 240000) { make(); return; } if (!c) return;
      json('GET', LINK + 'read?code=' + encodeURIComponent(c), null, function (e, j) { var k = !e && j && j.result && j.result.authKey; if (!k || s.dead) return; s.dead = 1; clearTimeout(t); set('key', k); start(true); }); }
    make(); t = setTimeout(poll, 3000);
  }, true);
}
function start(fresh) {
  if (!get('key', null)) { login(); return; }
  var s = screen(function (s) { s.body.className += ' login'; pic('logo.png', s.body, 'logo'); s.m = el('div', 'msg', 'Cargando tu cuenta…', s.body); }, true), left = 2, bad = null;
  function done(e) { bad = bad || e; if (--left || s.dead) return; if (!addons().length) { s.m.textContent = 'No se ha podido cargar la cuenta: ' + bad; var g = group(s.body); act(el('span', 'btn', 'Reintentar', g), function () { start(true); }); act(el('span', 'btn', 'Comprobar conexión', g), checks); focusFirst(s); return; } home(); if (bad) toast('Algo no se ha podido actualizar: ' + bad); }
  engine(); if (warpMode() === 'always') warpUp(noop); syncAddons(done); syncLib(done); if (fresh) api('getUser', {}, function (e, r) { if (r && r.email) set('email', r.email); });
}

/* ---- the remote ---- */
var K = { 37: 'L', 38: 'U', 39: 'R', 40: 'D', 13: 'OK', 10009: 'BACK', 27: 'BACK', 415: 'PLAY', 19: 'PAUSE', 10252: 'TOGGLE', 413: 'STOP', 412: 'REW', 417: 'FF', 65376: 'DONE', 65385: 'CANCEL' };
document.addEventListener('keydown', function (ev) {
  var k = K[ev.keyCode], s = top(), typing = document.activeElement && document.activeElement.tagName === 'INPUT'; if (!k || !s) return;
  if (typing) {
    if (k === 'DONE' || k === 'OK') { ev.preventDefault(); document.activeElement.blur(); if (s.search) s.search(); return; }
    if (k === 'CANCEL' || k === 'BACK') { ev.preventDefault(); document.activeElement.blur(); return; }
    if (k === 'U' || k === 'D') { ev.preventDefault(); document.activeElement.blur(); move(k); } return;
  }
  ev.preventDefault();
  if (P && !s.menu) {
    if (k === 'BACK' || k === 'STOP') { if (!P.ready) { stop(); toast('Cancelado'); } else stop(); }
    else if (k === 'OK' || k === 'TOGGLE') pause(); else if (k === 'PLAY') pause(false); else if (k === 'PAUSE') pause(true);
    else if (k === 'L') seekBy(-10000); else if (k === 'R') seekBy(10000); else if (k === 'REW') seekBy(-60000); else if (k === 'FF') seekBy(60000);
    else if (k === 'D' && P.ready) options(); else if (k === 'U') osd(P.paused); return;
  }
  if (s.menu) { if (k === 'BACK' || k === 'L') shut(); else if (k === 'STOP') { shut(); stop(); } else if (k === 'OK') s.focus && s.focus._go(); else if (k === 'U' || k === 'D') move(k); else if (k === 'TOGGLE') pause(); return; }
  if (k === 'BACK') back(); else if (k === 'OK' || k === 'PLAY') { if (s.focus && s.focus._go) s.focus._go(); } else if (k === 'L' || k === 'U' || k === 'R' || k === 'D') move(k);
});
document.addEventListener('visibilitychange', function () {
  if (!P || !P.ready) return;
  if (document.hidden) { save(); try { AV.suspend(); } catch (e) {} } else { try { AV.restore(); P.paused = false; } catch (e) { stop(); } }
});
['MediaPlayPause', 'MediaPlay', 'MediaPause', 'MediaStop', 'MediaRewind', 'MediaFastForward'].forEach(function (n) { try { window.tizen.tvinputdevice.registerKey(n); } catch (e) {} });
window.onerror = function (m, f, l) { toast('Error: ' + m + ' (' + l + ')'); };
window.SB = { parseSubs: parseSubs, judge: judge, serves: serves, state: function () { return { P: P, stack: stack, lib: lib }; } };
start();
})();
