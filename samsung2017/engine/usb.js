/* A USB drive for the torrents, when the person asks for it: a folder of our own on it, one file a piece. Only a drive the TV
   itself has mounted is ever written to (never its own flash), after writing there and reading it back. What a TV switched
   off mid-film left is removed as soon as the app asks for the drive again. Node 4: callbacks. */
'use strict';
var fs = require('fs'), path = require('path'), NAME = 'stremio-claude-torrents', MIN = 512e6, MAX = 8e9;
var U = null, last = { found: false }, n = 0, using = {};

function mounts() {
  if (process.env.SB_USB) return [{ dir: process.env.SB_USB, ro: false }];
  var l = []; try { fs.readFileSync(process.env.SB_MOUNTS || '/proc/mounts', 'utf8').split('\n').forEach(function (x) { var p = x.split(' '); if (p.length < 4) return; var d = p[1].replace(/\\(\d{3})/g, function (a, o) { return String.fromCharCode(parseInt(o, 8)); });
    if (d !== '/' && !/^\/(opt\/usr|opt|usr|home|boot|csa)$/.test(d) && !/mmcblk/.test(p[0]) && (/^\/dev\/sd/.test(p[0]) || /usb/i.test(d) && /^(vfat|msdos|exfat|texfat|ntfs|ntfs3|tntfs|fuseblk|ext[234]|hfsplus)$/.test(p[2]))) l.push({ dir: d, ro: /^ro(,|$)/.test(p[3]) }); }); } catch (e) {}
  return l;
}
/* every file of a folder of ours, then the folder */
function wipe(dir, cb) {
  fs.readdir(dir, function (e, l) { if (e) return cb && cb(); (function next() { var f = l.pop(); if (f === undefined) { fs.rmdir(dir, function () { if (cb) cb(); }); return; } fs.unlink(path.join(dir, f), next); })(); });
}
function sweep(root, cb) {
  fs.readdir(root, function (e, l) { l = e ? [] : l.filter(function (f) { return /^(t\d+-\d+|probe)$/.test(f) && !using[path.join(root, f)]; });
    (function next() { var f = l.pop(); if (!f) { fs.rmdir(root, function () { cb(); }); return; } var p = path.join(root, f); fs.stat(p, function (e, s) { if (!e && s.isDirectory()) wipe(p, next); else fs.unlink(p, function () { next(); }); }); })(); });
}
function probe(root, cb) {
  var f = path.join(root, 'probe'), b = new Buffer(262144); b.fill(7);
  fs.mkdir(root, function (e) { if (e && e.code !== 'EEXIST') return cb(e); fs.writeFile(f, b, function (e) { if (e) { fs.unlink(f, function () { cb(e); }); return; } fs.readFile(f, function (e, r) { fs.unlink(f, function () { cb(e || (r.equals(b) ? null : new Error('EIO'))); }); }); }); });
}
/* dirs: where the TV's own list says its drives are; free: the room it says they have */
function setup(on, dirs, free, cb) {
  var ms = mounts(), l = []; ms.forEach(function (m) { l.push(m); }); var near = null;
  dirs.forEach(function (d) { var r = d; try { r = fs.realpathSync(d); } catch (e) {} if (!ms.some(function (m) { return m.dir === r || m.dir === d; })) near = d; });
  U = null; var err = null;
  (function next() {
    var m = l.shift(); if (!m) { last = { found: ms.length > 0 || !!near, ok: false, error: err || (near ? 'NOMOUNT' : null), dir: near }; return cb(last); }
    var root = path.join(m.dir, NAME); if (m.ro) { err = 'EROFS'; return next(); }
    sweep(root, function () {
      if (!on) { last = { found: true, ok: true, on: false, dir: m.dir }; return cb(last); }
      probe(root, function (e) { if (e) { err = e.code || e.message; fs.rmdir(root, function () { next(); }); return; }
        if (free && free < MIN) { err = 'FULL'; fs.rmdir(root, function () { next(); }); return; }
        U = { root: root, cap: +process.env.SB_USBCAP || Math.min(MAX, free ? free * 0.7 : 2e9) }; last = { found: true, ok: true, on: true, dir: m.dir, cap: U.cap }; cb(last); });
    });
  })();
}
/* one torrent's folder. Two writes at a time, so a slow drive leaves the engine its turn */
function Disk() { this.dir = path.join(U.root, 't' + Date.now() + '-' + (++n)); this.cap = U.cap; this.q = []; this.busy = 0; this.made = 0; using[this.dir] = 1; }
Disk.prototype.file = function (i) { return path.join(this.dir, String(i)); };
Disk.prototype.write = function (i, b, cb) { this.q.push([i, b, cb]); this.run(); };
Disk.prototype.run = function () {
  var d = this; if (d.making) return; if (!d.made && !d.over) { d.making = 1; fs.mkdir(U ? U.root : path.dirname(d.dir), function () { fs.mkdir(d.dir, function (e) { d.making = 0; d.made = 1; d.bad = e || null; d.run(); }); }); return; }
  while (d.busy < 2 && d.q.length) (function (x) { d.busy++; function done(e) { d.busy--; x[2](e); d.run(); } if (d.over || d.bad) process.nextTick(function () { done(d.bad || new Error('closed')); }); else fs.writeFile(d.file(x[0]), x[1], done); })(d.q.shift());
  if (d.over && !d.busy && !d.gone) { d.gone = 1; wipe(d.dir, function () { delete using[d.dir]; fs.rmdir(path.dirname(d.dir), function () {}); }); }
};
Disk.prototype.read = function (i, o, len, cb) {
  if (o === null) return fs.readFile(this.file(i), cb);
  fs.open(this.file(i), 'r', function (e, fd) { if (e) return cb(e); var b = new Buffer(len); fs.read(fd, b, 0, len, o, function (e, got) { fs.close(fd, function () { cb(e || (got === len ? null : new Error('short')), b); }); }); });
};
Disk.prototype.drop = function (i) { fs.unlink(this.file(i), function () {}); };
Disk.prototype.end = function () { this.over = 1; this.run(); };
module.exports = { setup: setup, disk: function () { return U ? new Disk() : null; }, state: function () { return last; } };
