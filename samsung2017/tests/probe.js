/* app/probe.js against real files made with ffmpeg:  node tests/probe.js */
'use strict';
const fs = require('fs'), os = require('os'), path = require('path'), vm = require('vm'), { execFileSync } = require('child_process'), D = fs.mkdtempSync(path.join(os.tmpdir(), 'probe-')); let fails = 0, reads = 0;
const files = {}, A = ['-f', 'lavfi', '-i', 'sine=d=2'], V = s => ['-f', 'lavfi', '-i', 'color=s=' + s + ':d=2:r=5'], X = ['-c:v', 'libx264', '-preset', 'ultrafast', '-c:a', 'aac'], L = (...l) => l.flatMap((x, i) => ['-metadata:s:a:' + i, 'language=' + x]), M = ['-map', '0', '-map', '1', '-map', '2'];
const mk = (n, a) => { execFileSync('ffmpeg', ['-v', 'error', '-y', ...a, path.join(D, n)]); files[n] = fs.readFileSync(path.join(D, n)); };
/* (padded to the size of a film: what is smaller is taken for a notice) */
class XHR { open(m, u) { this.u = u; } setRequestHeader(k, v) { this.r = /(\d+)-(\d+)/.exec(v); } abort() { this.dead = 1; } getResponseHeader() { return this.cr; }
  send() { setTimeout(() => { if (this.dead) return; reads++; const f = files[this.u], z = f.length < 1e5 && /small/.test(this.u) ? f.length : 7e7, a = +this.r[1], b = Math.min(+this.r[2], z - 1); this.status = 206; this.readyState = 2; this.cr = `bytes ${a}-${b}/${z}`; this.onreadystatechange(); const o = Buffer.alloc(b - a + 1); if (a < f.length) f.copy(o, 0, a, b + 1); this.response = o.buffer.slice(o.byteOffset, o.byteOffset + o.length); this.onload(); }, 0); } }
const ctx = { XMLHttpRequest: XHR, setTimeout, clearTimeout, Uint8Array, window: {} }; vm.runInNewContext(fs.readFileSync(path.join(__dirname, '../app/probe.js'), 'utf8') + ';this.P=PROBE', ctx);
const look = u => new Promise(r => ctx.P.look(u, r));
(async () => { try {
  mk('two.mkv', [...V('1920x800'), ...A, ...A, ...M, ...X, ...L('rus', 'eng')]); mk('front.mp4', [...V('1280x720'), ...A, ...A, ...M, ...X, ...L('spa', 'eng'), '-movflags', '+faststart']); mk('und.mkv', [...V('3840x1600'), ...A, ...A, ...M, ...X, ...L('rus', 'und')]);
  mk('comment.mkv', [...V('1920x1080'), ...A, ...A, ...M, ...X, ...L('ita', 'eng'), '-metadata:s:a:1', "title=Director's commentary"]); mk('small.mkv', [...V('320x240'), ...A, ...X, ...L('eng')]); files['noise.mkv'] = require('crypto').randomBytes(3e5); files['cut.mkv'] = files['two.mkv'].subarray(0, 300);
  /* its index at the end, as ffmpeg writes it: the box of the film stretched up to it */
  mk('back.mp4', ['-f', 'lavfi', '-i', 'testsrc2=s=1280x720:d=6:r=25', ...A, ...A, ...M, ...X, ...L('spa', 'eng')]);
  const W = { 'two.mkv': 'rus+eng 1920x800', 'front.mp4': 'spa+eng 1280x720', 'back.mp4': 'spa+eng 1280x720', 'und.mkv': ' 3840x1600', 'comment.mkv': 'ita 1920x1080', 'small.mkv': 'null', 'noise.mkv': 'null', 'cut.mkv': ' 0x0' };
  for (const n in W) { reads = 0; const r = await look(n), g = r ? r.langs.join('+') + ' ' + r.w + 'x' + r.h : 'null', good = g === W[n] && reads <= 4; if (!good) fails++; console.log((good ? 'ok   ' : 'FAIL ') + n + ': ' + g + ' (' + reads + ' reads)'); }
  /* broken heads never throw nor hang */
  for (let i = 0; i < 1500; i++) { const b = Buffer.from(files[i & 1 ? 'two.mkv' : 'front.mp4'].subarray(0, 9000)); for (let k = 0; k < 8; k++) b[Math.random() * 1500 | 0] = Math.random() * 256; files.fz = b; await Promise.race([look('fz'), new Promise((_, no) => setTimeout(() => no(new Error('hangs')), 3000).unref())]); } console.log('ok   1500 broken heads');
  } catch (e) { fails++; console.log('FAIL ' + e.stack); } fs.rmSync(D, { recursive: true, force: true }); console.log(fails ? fails + ' failed' : 'all ok'); process.exit(fails ? 1 : 0); })();
