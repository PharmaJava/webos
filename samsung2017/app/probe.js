/* What a direct link really is: the languages of its sound and the size of its picture, read from the first bytes of the file
   (Matroska and MP4), as the other apps do (src/core/srcprobe.c). Only ever a few small reads of 64 KB, never the film.
   look(url, cb) -> { stop: f }; cb({ langs: [tags as written], w, h }), or cb(null). A language missing in one track: langs is empty */
var PROBE = (function () {
  'use strict';
  var WIN = 65536, PART = 1048576, READS = 14, EACH = 7000, ALL = 14000, LEAST = 62914560; /* (smaller is no film: a "not ready yet" clip) */
  function look(url, cb) {
    var have = [], total = -1, reads = 0, over = 0, x = null, tm = setTimeout(function () { end(null); }, ALL);
    function end(r) { if (over) return; over = 1; clearTimeout(tm); if (x) try { x.abort(); } catch (e) {} have = []; cb(r); }
    /* the reader below runs from the start each time; what it lacks is thrown, fetched, and it runs again */
    function get(at, len) {
      if (!(len > 0) || at < 0 || len > PART || total >= 0 && at + len > total) throw null;
      for (var i = 0; i < have.length; i++) if (at >= have[i].at && at + len <= have[i].at + have[i].b.length) return have[i].b.subarray(at - have[i].at, at - have[i].at + len);
      throw { at: at, len: len };
    }
    function go() {
      var r; if (over) return; try { r = read(get, function () { return total; }); } catch (n) { if (n && n.len) { fetch(n.at, n.len); return; } r = null; } end(r);
    }
    function fetch(at, len) {
      if (reads++ >= READS) { end(null); return; } var want = Math.max(WIN, len), me = x = new XMLHttpRequest(); if (total >= 0) want = Math.min(want, total - at);
      function no() { if (me === x) end(null); }
      me.open('GET', (window.SB_FWD || String)(url), true); me.responseType = 'arraybuffer'; me.timeout = EACH; me.setRequestHeader('Range', 'bytes=' + at + '-' + (at + want - 1));
      me.onreadystatechange = function () { if (me.readyState === 2 && me.status !== 206) no(); }; /* (200: the whole film would come) */
      me.onprogress = function (e) { if (e.loaded > want + 1024) no(); }; me.onerror = me.ontimeout = no;
      me.onload = function () {
        if (over || me !== x) return; var m = /^bytes\s+(\d+)-\d+\/(\d+)/i.exec(me.getResponseHeader('Content-Range') || ''), b = me.response && new Uint8Array(me.response);
        if (!b || b.length < len || m && +m[1] !== at) { no(); return; } if (m) total = +m[2]; if (total >= 0 && total < LEAST) { no(); return; } have.push({ at: at, b: b }); x = null; go();
      };
      try { me.send(); } catch (e) { no(); }
    }
    go(); return { stop: function () { over = 1; clearTimeout(tm); if (x) try { x.abort(); } catch (e) {} have = []; } };
  }
  function num(b, a, n) { var v = 0; for (var i = 0; i < n && i < 8; i++) v = v * 256 + b[a + i]; return v; }
  function str(b, a, n) { var s = ''; for (var i = 0; i < n && i < 64 && b[a + i]; i++) s += String.fromCharCode(b[a + i]); return s; }
  function read(get, total) {
    var b = get(0, 16), o = { langs: [], w: 0, h: 0, n: 0, mute: 0 }; if (num(b, 0, 4) === 0x1A45DFA3) mkv(get, total, o); else if (str(b, 4, 4) === 'ftyp') mp4(get, total, o); else return null;
    if (o.mute || !o.n) o.langs = []; return o;
  }
  function sound(o, tag, name) { if (/comment|descripti|comentari/i.test(name)) return; if (!tag || /^(?:und|zxx|mis|mul)/i.test(tag)) { o.mute = 1; return; } o.langs.push(tag); }
  /* ---- Matroska: an element's head at a: its id, where its body starts (d), its size (-1: not said) ---- */
  function el(b, a, n) {
    var l = 1, s = 1, id = 0, v, ones, i, p = a; if (a >= n || !b[a]) return null; while (!(b[a] & 128 >> l - 1)) l++; if (l > 4 || a + l >= n) return null;
    for (i = 0; i < l; i++) id = id * 256 + b[a + i]; p += l; if (!b[p]) return null; while (!(b[p] & 128 >> s - 1)) s++; if (p + s > n) return null;
    v = b[p] & (128 >> s - 1) - 1; ones = v === (128 >> s - 1) - 1; for (i = 1; i < s; i++) { v = v * 256 + b[p + i]; if (b[p + i] !== 255) ones = false; } return { id: id, d: p + s, z: ones ? -1 : v };
  }
  function kids(b, a, n, f) { for (var e; a < n && (e = el(b, a, n)) && e.z >= 0 && e.d + e.z <= n; a = e.d + e.z) f(e); }
  function track(b, a, n, o) {
    var type = 0, comm = 0, w = 0, h = 0, lang = 'eng', bcp = '', name = ''; /* (one that says no language is English: Matroska's own rule) */
    kids(b, a, n, function (e) { var i = e.id; if (i === 0x83) type = num(b, e.d, e.z); else if (i === 0x22B59C) lang = str(b, e.d, e.z); else if (i === 0x22B59D) bcp = str(b, e.d, e.z); else if (i === 0x536E) name = str(b, e.d, e.z); else if (i === 0x55AF) comm = num(b, e.d, e.z);
      else if (i === 0xE0) kids(b, e.d, e.d + e.z, function (q) { if (q.id === 0xB0) w = num(b, q.d, q.z); else if (q.id === 0xBA) h = num(b, q.d, q.z); }); });
    if (type === 1 && !o.w) { o.w = w; o.h = h; } if (type === 2 && !comm) { o.n++; sound(o, bcp || lang, name); }
  }
  function mkv(get, total, o) {
    function head(at) { var t = total(), b = get(at, t >= 0 && at + 12 > t ? t - at : 12), e = el(b, 0, b.length); if (!e) throw null; e.d += at; return e; }
    function tracks(e) { var b = get(e.d, e.z); kids(b, 0, e.z, function (q) { if (q.id === 0xAE) track(b, q.d, q.d + q.z, o); }); }
    var e = head(0), seg, at, where = -1, i; e = head(e.d + e.z); if (e.id !== 0x18538067) throw null; seg = at = e.d;
    for (i = 0; i < 40; i++) {
      if (total() >= 0 && at >= total()) break; e = head(at); if (e.id === 0x1654AE6B) { tracks(e); return; }
      if (e.id === 0x114D9B74 && e.z > 0 && e.z < 4096) { var b = get(e.d, e.z); kids(b, 0, e.z, function (q) { var what = 0, pos = 0; if (q.id === 0x4DBB) kids(b, q.d, q.d + q.z, function (c) { if (c.id === 0x53AB) what = num(b, c.d, c.z); else if (c.id === 0x53AC) pos = num(b, c.d, c.z); }); if (what === 0x1654AE6B) where = seg + pos; }); }
      if (e.id === 0x1F43B675 || e.z < 0) break; at = e.d + e.z;
    }
    if (where < 0 || (e = head(where)).id !== 0x1654AE6B) throw null; tracks(e); /* (written after the film) */
  }
  /* ---- MP4 ---- */
  function mp4(get, total, o) {
    function box(a, end) { if (a + 8 > end) return null; var h = get(a, end - a >= 16 ? 16 : 8), z = num(h, 0, 4), l = 8; if (z === 1) { if (h.length < 16) return null; z = num(h, 8, 8); l = 16; } else if (!z) z = end - a; return z < l || z > end - a ? null : { t: str(h, 4, 4), b: a + l, e: a + z }; }
    function kid(p, t) { for (var a = p.b, c; a < p.e && (c = box(a, p.e)); a = c.e) if (c.t === t) return c; return null; }
    var end = total(), a = 0, i, m, c; if (end < 0) throw null; for (i = 0; i < 12 && (m = box(a, end)) && m.t !== 'moov'; i++) a = m.e; if (!m || m.t !== 'moov') throw null;
    for (a = m.b; a < m.e; a = c.e) {
      c = box(a, m.e); if (!c) { o.mute = 1; break; } if (c.t !== 'trak') continue; var k = kid(c, 'tkhd'), d = kid(c, 'mdia'), h = d && kid(d, 'hdlr'), kind, p; if (!h || h.e - h.b < 12) { o.mute = 1; continue; } kind = str(get(h.b + 8, 4), 0, 4);
      if (kind === 'vide' && !o.w && k && k.e - k.b >= 84) { p = get(k.e - 8, 8); o.w = num(p, 0, 2); o.h = num(p, 4, 2); }
      if (kind === 'soun') { o.n++; h = kid(d, 'mdhd'); var l = '', v; if (h && h.e - h.b >= 22) { p = get(h.b, 1)[0] === 1 ? 32 : 20; if (h.e - h.b >= p + 2) { v = num(get(h.b + p, 2), 0, 2); if (v >= 0x400 && v < 0x8000) l = String.fromCharCode(96 + (v >> 10 & 31), 96 + (v >> 5 & 31), 96 + (v & 31)); } } sound(o, l, ''); }
    }
  }
  return { look: look };
})();
