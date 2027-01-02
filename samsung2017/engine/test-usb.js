/* The built engine with a USB drive, in the TV's own Node.js (4.4.3), against a swarm on this computer.   node test-usb.js <node 4.4.3 binary>
   As root it also fills a real small drive (a 60 MB tmpfs); without, that part is skipped and says so */
'use strict';
const fs = require('fs'), os = require('os'), path = require('path'), http = require('http'), crypto = require('crypto'), { spawn, spawnSync } = require('child_process');
const create = require('create-torrent'), Tracker = require('bittorrent-tracker').Server, ts = require('torrent-stream');
const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'sbu-')), sleep = ms => new Promise(r => setTimeout(r, ms)); let fails = 0, PORT = 12100 + Math.floor(Math.random() * 90), P = null;
const ok = (c, t) => { if (!c) fails++; console.log((c ? 'ok   ' : 'FAIL ') + t); };
const get = (p, h, max, tick) => new Promise((res, rej) => { const q = http.get({ host: '127.0.0.1', port: PORT, path: p, headers: h || {}, agent: false }, r => { const b = []; let n = 0; r.on('data', d => { b.push(d); n += d.length; if (tick) tick(n); if (max && n >= max) { q.destroy(); res({ r, b: Buffer.concat(b) }); } }); r.on('end', () => res({ r, b: Buffer.concat(b) })); }); q.on('error', rej); q.setTimeout(25000, () => q.destroy(new Error('timeout ' + p))); });
const js = async p => JSON.parse((await get(p)).b), kill = async () => { if (!P) return; const p = P; P = null; await new Promise(r => { p.on('exit', r); p.kill('SIGKILL'); }); };
const start = async env => { await kill(); PORT++; P = spawn(process.argv[2], [path.join(__dirname, '../app/service.js')], { env: Object.assign({ SB_PORT: String(PORT) }, env), stdio: ['ignore', 'inherit', 'inherit'] }); for (let i = 0; i < 40; i++) { await sleep(100); try { await js('/status'); return; } catch (e) {} } };
const until = async (f, s) => { for (let i = 0; i < s * 5; i++) { const x = await f(); if (x) return x; await sleep(200); } return null; };
const size = d => { let n = 0; try { fs.readdirSync(d).forEach(f => { const p = path.join(d, f); try { const s = fs.statSync(p); n += s.isDirectory() ? size(p) : s.size; } catch (e) {} }); } catch (e) {} return n; };
(async () => {
  const film = crypto.randomBytes(240e6), F = path.join(dir, 'film.mkv'); fs.writeFileSync(F, film);
  const tr = new Tracker({ udp: true, http: false, ws: false, stats: false }); tr.udp6 = null; tr.listen(0, '127.0.0.1'); await sleep(300); const turl = encodeURIComponent('udp://127.0.0.1:' + (tr.udp4 || tr.udp).address().port);
  const tor = await new Promise((r, j) => create(F, { pieceLength: 1048576, announceList: [[decodeURIComponent(turl)]] }, (e, t) => e ? j(e) : r(t)));
  const seeds = []; for (let i = 0; i < 3; i++) { const e = ts(tor, { path: dir, tmp: path.join(dir, 's' + i), dht: false, uploads: 10 }); seeds.push(e); await new Promise(r => e.on('ready', r)); await new Promise(r => e.listen(0, r)); }
  const ih = seeds[0].infoHash, play = `/play/${ih}/0`, usb = path.join(dir, 'usb'), mine = path.join(usb, 'stremio-claude-torrents'), open = `/open/${ih}/0?tr=${turl}`; fs.mkdirSync(usb); fs.writeFileSync(path.join(usb, 'fotos.zip'), 'de la familia'); await sleep(1200);
  const whole = b => b.length === film.length && b.equals(film);
  try {
    /* what a TV switched off mid-film left */
    fs.mkdirSync(path.join(mine, 't1-1'), { recursive: true }); fs.writeFileSync(path.join(mine, 't1-1', '5'), film.slice(0, 5e6)); fs.writeFileSync(path.join(mine, 'otra.txt'), 'x');
    await start({ SB_USB: usb }); let s = await js('/usb?on=0'); ok(s.found && !s.on && !fs.existsSync(path.join(mine, 't1-1')) && fs.existsSync(path.join(mine, 'otra.txt')), 'left-overs of a run cut short: gone, only ours'); fs.unlinkSync(path.join(mine, 'otra.txt'));
    await js(open); let h = await get(play, { Range: 'bytes=0-3000000' }); s = await js('/status'); ok(h.b.equals(film.slice(0, 3000001)) && !s.usb && !size(mine), 'not asked for: nothing on the drive'); await js('/stop');

    s = await js('/usb?on=1&free=30000000000'); ok(s.ok && s.on && s.cap === 8e9, 'asked for: 8 GB at most'); await js(open); const q = http.get({ host: '127.0.0.1', port: PORT, path: play, agent: false }), still = await new Promise(x => q.on('response', x)); still.pause();
    s = await until(async () => { const x = await js('/status'); return x.disk > 235e6 && x; }, 25); ok(s && s.usb && s.memory <= 105e6, 'paused, the film goes on downloading, all of it on the drive (' + (s && Math.round(s.disk / 1e6)) + ' MB, ' + (s && Math.round(s.memory / 1e6)) + ' in memory)'); const down = s ? s.down : 0; still.destroy();
    seeds.forEach(e => e.swarm.pause()); h = await get(play); ok(whole(h.b), 'the whole film from it, byte for byte'); h = await get(play, { Range: 'bytes=1000000-9000000' }); ok(h.b.equals(film.slice(1000000, 9000001)), 'and back to its start'); s = await js('/status'); ok(s.down - down < 5e6, 'nothing downloaded twice'); seeds.forEach(e => e.swarm.resume());
    await js('/stop'); ok(await until(() => !fs.existsSync(mine), 5) && fs.readFileSync(path.join(usb, 'fotos.zip'), 'utf8') === 'de la familia', 'closed: the drive as it was');

    /* a share smaller than the film: what was watched goes */
    await start({ SB_USB: usb, SB_USBCAP: '100000000' }); await js('/usb?on=1'); await js(open); let most = 0; const iv = setInterval(() => { most = Math.max(most, size(mine)); }, 100); h = await get(play); clearInterval(iv); ok(whole(h.b) && most > 5e7 && most < 135e6, 'a smaller share: the whole film, never far over it (' + Math.round(most / 1e6) + ' of 100 MB)');
    h = await get(play, { Range: 'bytes=2000000-6000000' }); ok(h.b.equals(film.slice(2000000, 6000001)), 'back to what was let go');

    /* pulled out mid-film */
    await start({ SB_USB: usb }); await js('/usb?on=1'); await js(open); let gone = 0; h = await get(play, {}, 0, n => { if (!gone && n > 60e6) { gone = 1; fs.rmSync(mine, { recursive: true, force: true }); } }); s = await js('/status'); ok(whole(h.b) && !s.usb && s.usbLost, 'pulled out mid-film: it goes on, from memory (' + s.usbLost + ')');
    s = await js('/status'); ok(s.memory <= 105e6, 'within its memory'); ok(P.exitCode === null, 'never crashed');

    /* a full drive */
    const small = path.join(dir, 'small'); fs.mkdirSync(small); if (spawnSync('mount', ['-t', 'tmpfs', '-o', 'size=60m', 'tmpfs', small]).status === 0) { try {
      await start({ SB_USB: small }); await js('/usb?on=1&free=30000000000'); await js(open); h = await get(play); s = await js('/status'); ok(whole(h.b) && s.usb, 'a drive that fills up before its time: the film goes on, with what fits'); ok(s.memory <= 125e6, 'and memory stays in bounds (' + Math.round(s.memory / 1e6) + ' MB)'); await kill(); await sleep(200);
      await start({ SB_USB: small }); ok(size(small) > 0, 'the TV switched off there'); await js('/usb?on=0'); ok(size(small) === 0, 'and opened again: clean');
      spawnSync('mount', ['-o', 'remount,ro', small]); s = await js('/usb?on=1'); ok(!s.ok && /EROFS|ENOENT/.test(s.error), 'one that cannot be written: not used, and why (' + s.error + ')');
    } finally { await kill(); spawnSync('umount', [small]); } } else console.log('skip a full drive (needs root)');

    /* which mounts are drives: never the TV's own flash */
    const mf = path.join(dir, 'mounts'), see = async (t, q) => { fs.writeFileSync(mf, t); await start({ SB_MOUNTS: mf }); return js('/usb?on=1' + (q || '')); };
    s = await see(`/dev/mmcblk0p20 ${usb} ext4 rw 0 0\n/dev/sda1 / ext4 rw 0 0\ntmpfs /tmp tmpfs rw 0 0\n`); ok(!s.found && !fs.existsSync(mine), 'the TV\'s own flash is no drive');
    s = await see(`/dev/mmcblk0p20 ${usb} ext4 rw 0 0\n`, '&dir=' + encodeURIComponent(usb)); ok(!s.ok && s.error === 'NOMOUNT' && !fs.existsSync(mine), 'not even when named');
    s = await see(`/dev/sda1 ${usb} vfat rw,nosuid 0 0\n`); ok(s.ok && s.on && s.dir === usb, 'a USB drive is'); s = await js('/usb?on=1&free=300000000'); ok(!s.ok && s.error === 'FULL', 'too little room on it');
  } catch (e) { fails++; console.log('FAIL', e); }
  await kill(); console.log(fails ? fails + ' failed' : 'all ok'); fs.rmSync(dir, { recursive: true, force: true }); process.exit(fails ? 1 : 0);
})();
