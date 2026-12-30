/* The built engine in the TV's own Node.js (4.4.3) against a swarm on this computer.   node test.js <node 4.4.3 binary> */
'use strict';
const fs = require('fs'), os = require('os'), path = require('path'), http = require('http'), crypto = require('crypto'), { spawn } = require('child_process');
const create = require('create-torrent'), Tracker = require('bittorrent-tracker').Server, ts = require('torrent-stream');
const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'sbt-')), PORT = 11900 + Math.floor(Math.random() * 90), sleep = ms => new Promise(r => setTimeout(r, ms)); let fails = 0;
const ok = (c, t) => { if (!c) fails++; console.log((c ? 'ok   ' : 'FAIL ') + t); };
const get = (p, h, max) => new Promise((res, rej) => { const q = http.get({ host: '127.0.0.1', port: PORT, path: p, headers: h || {}, agent: false }, r => { const b = []; let n = 0; r.on('data', d => { b.push(d); n += d.length; if (max && n >= max) { q.destroy(); res({ r, b: Buffer.concat(b) }); } }); r.on('end', () => res({ r, b: Buffer.concat(b) })); }); q.on('error', rej); q.setTimeout(25000, () => q.destroy(new Error('timeout ' + p))); });
const js = async p => JSON.parse((await get(p)).b);
(async () => {
  const film = crypto.randomBytes(160e6), pack = path.join(dir, 'Pack'); fs.mkdirSync(pack); fs.writeFileSync(path.join(pack, 'a.txt'), 'hola'); fs.writeFileSync(path.join(pack, 'film.mkv'), film); fs.writeFileSync(path.join(pack, 'small.mp4'), crypto.randomBytes(3e5));
  const tr = new Tracker({ udp: true, http: false, ws: false, stats: false }); tr.udp6 = null; tr.listen(0, '127.0.0.1'); await sleep(300); const turl = 'udp://127.0.0.1:' + (tr.udp4 || tr.udp).address().port;
  const tor = await new Promise((r, j) => create(pack, { pieceLength: 1048576, announceList: [[turl]] }, (e, t) => e ? j(e) : r(t)));
  const seeds = []; for (let i = 0; i < 3; i++) { const e = ts(tor, { path: dir, tmp: path.join(dir, 's' + i), dht: false, uploads: 10 }); seeds.push(e); await new Promise(r => e.on('ready', r)); await new Promise(r => e.listen(0, r)); }
  const ih = seeds[0].infoHash, N = seeds[0].files.map(f => f.name), at = N.indexOf('film.mkv'); await sleep(1500);
  const p = spawn(process.argv[2], [path.join(__dirname, '../app/service.js')], { env: { SB_PORT: String(PORT) }, stdio: ['ignore', 'inherit', 'inherit'] });
  try {
    await sleep(900); let s = await js('/status'); ok(s.node === 'v4.4.3' && !s.open, 'starts in Node 4.4.3'); const t0 = Date.now();
    s = await js(`/open/${ih}/-1?tr=${encodeURIComponent(turl)}`); for (let i = 0; i < 80 && !s.ready; i++) { await sleep(250); s = await js('/status'); }
    ok(s.ready && s.name === 'film.mkv', 'from a bare hash: finds peers, gets the file list, picks the film, has its two ends (' + (Date.now() - t0) + ' ms)');
    let h = await get(`/play/${ih}/-1`, { Range: 'bytes=0-99' }); ok(h.r.statusCode === 206 && h.r.headers['content-range'] === 'bytes 0-99/160000000' && h.b.equals(film.slice(0, 100)), 'a range');
    h = await get(`/play/${ih}/-1`, { Range: 'bytes=-50' }); ok(h.b.equals(film.slice(-50)), 'the last bytes'); h = await get(`/play/${ih}/-1`, { Range: 'bytes=170000000-' }); ok(h.r.statusCode === 416, 'past the end');
    h = await get(`/play/${ih}/-1`, { Range: 'bytes=120000001-' }, 5e6); ok(h.b.equals(film.slice(120000001, 120000001 + h.b.length)), 'a jump far ahead');
    await sleep(500); const t1 = Date.now(); let most = 0; const iv = setInterval(async () => { try { most = Math.max(most, (await js('/status')).memory); } catch (e) {} }, 100);
    h = await get(`/play/${ih}/-1`); clearInterval(iv); ok(h.r.statusCode === 200 && h.b.equals(film), 'the whole film, byte for byte (' + Math.round(160 / ((Date.now() - t1) / 1000)) + ' MB/s)'); ok(most > 0 && most <= 105e6, 'memory stays under its limit (' + Math.round(most / 1e6) + ' MB)');
    h = await get(`/play/${ih}/-1`, { Range: 'bytes=1000000-9000000' }); ok(h.b.equals(film.slice(1000000, 9000001)), 'back to a part already let go');
    const two = await Promise.all([get(`/play/${ih}/-1`, { Range: 'bytes=30000000-45000000' }), get(`/play/${ih}/-1`, { Range: 'bytes=140000000-150000000' })]); ok(two[0].b.equals(film.slice(30000000, 45000001)) && two[1].b.equals(film.slice(140000000, 150000001)), 'two connections at once');
    /* a paused player: the connection stays open, unread */
    const q = http.get({ host: '127.0.0.1', port: PORT, path: `/play/${ih}/-1`, agent: false }); const r = await new Promise(x => q.on('response', x)); r.pause(); await sleep(2500); s = await js('/status'); ok(s.memory <= 105e6 && s.down < 700e6, 'a pause does not go on downloading for ever'); r.destroy();
    s = await js(`/open/${ih}/${at}`); h = await get(`/play/${ih}/${N.indexOf('small.mp4')}`); ok(h.r.headers['content-type'] === 'video/mp4' && h.b.length === 3e5, 'another file of the same torrent');
    s = await js('/stop'); ok(!s.open && !s.memory, 'stops'); const t2 = Date.now(); h = await get(`/play/${ih}/${at}`, { Range: 'bytes=5-9' }); console.log('     (' + JSON.stringify(await js('/status')) + (Date.now() - t2) + ' ms)'); ok(h.b.equals(film.slice(5, 10)), 'and starts again by itself when the player asks');
    ok(p.exitCode === null, 'never crashed');
  } catch (e) { fails++; console.log('FAIL', e); }
  console.log(fails ? fails + ' failed' : 'all ok'); p.kill(); fs.rmSync(dir, { recursive: true, force: true }); process.exit(fails ? 1 : 0);
})();
