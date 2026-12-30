/* The app in a real Chromium 47 (what a Samsung of 2017 has), with a pretend account, addons and player.
   node tests/run.js <chromium 47 binary> <folder for the screenshots>      (needs an X display: xvfb-run) */
'use strict';
const http = require('http'), fs = require('fs'), path = require('path'), { spawn } = require('child_process'), os = require('os');
const [bin, shots] = process.argv.slice(2), app = path.join(__dirname, '../app'), puts = [], asked = [];
const past = new Date(Date.now() - 864e5).toISOString();
const vids = [1, 2, 3].map(n => ({ id: 'tt9:1:' + n, season: 1, episode: n, name: 'Capítulo ' + n, released: past })).concat({ id: 'tt9:2:1', season: 2, episode: 1, name: 'Futuro', released: '2099-01-01T00:00:00Z' });
const man = (name, o) => ({ id: name, name, types: ['movie', 'series'], idPrefixes: ['tt'], ...o });
const ADDONS = [
  { transportUrl: 'https://cat.test/manifest.json', manifest: man('Catálogo', { resources: ['catalog', 'meta'], catalogs: [['movie', 'top'], ['series', 'top'], ['movie', 'empty'], ['movie', 'fail']].map(([type, id]) => ({ type, id, name: 'Popular', extra: [{ name: 'search' }, { name: 'skip' }] })) }) },
  { transportUrl: 'https://str.test/cfg/manifest.json', manifest: man('Fuentes', { resources: [{ name: 'stream', types: ['movie', 'series'], idPrefixes: ['tt'] }], catalogs: [] }) },
  { transportUrl: 'https://slow.test/manifest.json', manifest: man('Caído', { resources: ['stream'], catalogs: [] }) },
  { transportUrl: 'https://blk.test/manifest.json', manifest: man('Bloqueado', { resources: ['stream'], catalogs: [] }) },
  { transportUrl: 'https://sub.test/manifest.json', manifest: man('Subs', { resources: ['subtitles'], catalogs: [] }) }];
const LIB = { tt5: { _id: 'tt5', name: 'A medias', type: 'movie', removed: false, temp: false, _mtime: past, extraKept: 7, state: { timeOffset: 600000, duration: 6000000, video_id: 'tt5', watched: 'keepme' } } };
let reads = 0; const eng = { up: 0, n: 0, got: [] };
function answer(u, body) {
  const p = new URL(u), q = decodeURIComponent(p.pathname), h = p.host;
  if (h === 'link.stremio.com') return q.endsWith('create') ? { code: 'AB12', link: u, qrcode: 'https://img.test/qr' } : ++reads > 1 ? { result: { authKey: 'K' } } : { result: null, error: { code: 101 } };
  if (h === 'api.strem.io') { const m = q.split('/').pop();
    if (m === 'addonCollectionGet') return { result: { addons: ADDONS } };
    if (m === 'datastoreGet') return { result: body.all ? Object.values(LIB) : body.ids.map(i => LIB[i]).filter(Boolean) };
    if (m === 'datastorePut') { puts.push(body.changes[0]); LIB[body.changes[0]._id] = body.changes[0]; return { result: { success: true } }; }
    return { result: { email: 'prueba' } }; }
  if (h === 'cat.test') {
    if (q.startsWith('/catalog')) { const t = q.split('/')[2]; if (/empty/.test(q)) return { metas: [] }; if (/fail/.test(q)) return null;
      if (/search=/.test(q)) return { metas: t === 'movie' ? [{ id: 'tt77', type: t, name: 'Encontrada' }] : [] }; const k = +(/skip=(\d+)/.exec(q) || [0, 0])[1];
      return { metas: k > 60 ? [] : Array.from({ length: 30 }, (_, i) => ({ id: t === 'series' && !i ? 'tt9' : 'tt' + (100 + k + i), type: t, name: t + ' ' + (k + i), poster: i % 5 ? 'https://img.test/p' + i : '' })) }; }
    const [, , type, id] = q.replace('.json', '').split('/'); return { meta: { id, type, name: id === 'tt9' ? 'Serie <b>9</b>' : 'Película', description: 'Descripción. '.repeat(30), releaseInfo: '2020', videos: id === 'tt9' ? vids : [] } }; }
  if (h === 'str.test') return { streams: [
    { name: 'A 4k', title: 'Peli 2160p AV1 10 GB', url: 'http://v.test/av1' }, { name: 'B', title: 'Peli 2160p HEVC 60 GB', url: 'http://v.test/huge' },
    { name: '[RD+] C', title: 'Peli 1080p Castellano 6 GB', url: 'http://v.test/redir' }, { name: 'T', title: 'torrent 1080p', infoHash: 'ABCDEF0123456789ABCDEF0123456789ABCDEF01', fileIdx: 2, sources: ['tracker:udp://t.test:1/announce', 'dht:x'], behaviorHints: { filename: 'e.mkv' } }, { name: 'T0', title: 'muerto 1080p 👤 1 💾 2 GB', infoHash: 'BBCDEF0123456789ABCDEF0123456789ABCDEF01' }, { name: 'Y', ytId: 'x' }] };
  if (h === '127.0.0.1:11499' && eng.up && q.startsWith('/warp')) { eng.warp = 1; eng.sent = body; return { state: 'on', account: body && body.priv ? undefined : { priv: 'x', peer: 'y', endpoint: 'e:1', v4: '1' } }; }
  if (h === '127.0.0.1:11499' && q === '/get') { if (!eng.warp) return null; const to = p.searchParams.get('u'); eng.got.push(to); return /trace/.test(to) ? 'warp=on\nloc=ES' : (/blk\.test/.test(to) ? { streams: [{ name: 'Z', title: '480p', url: 'http://v.test/z' }] } : answer(to, body)); }
  if (h === '127.0.0.1:11499') { if (!eng.up) return null; if (q.startsWith('/open')) { eng.open = u; eng.n = 0; } if (q === '/stop') eng.stopped = 1; eng.n++; return { version: '0.2.0', node: 'v4.4.3', open: true, peers: eng.n > 1 ? 7 : 0, meta: eng.n > 1, speed: 2400000, ready: eng.n > 3 }; }
  if (h === 'sub.test') return { subtitles: [{ id: 1, lang: 'eng', url: 'https://sub.test/en.srt' }, { id: 2, lang: 'spa', url: 'https://sub.test/es.srt' }] };
  return null;
}
const FAKE = `window.SB_FWD=function(u){return /^http/.test(u)?'/fwd?u='+encodeURIComponent(u):u};window.tizen={ApplicationControl:function(o){this.o=o},tvinputdevice:{registerKey:function(){}},application:{getCurrentApplication:function(){return{appInfo:{packageId:'StrClaud17'}}},launchAppControl:function(c,id){var x=new XMLHttpRequest();x.open('GET','/launch?id='+id);x.send()}}};window.webapis={productinfo:{getRealModel:function(){return'UE55MU6405'}},avplay:(function(){
var L,t=0,d=3600000,run=0,o={log:[],state:'NONE'};function lg(){o.log.push([].slice.call(arguments).join(' '))}
setInterval(function(){if(run){t+=500;L.oncurrentplaytime(t);if(t>=d){run=0;L.onstreamcompleted()}}},500);
o.jump=function(x){t=x};o.open=function(u){lg('open',u);o.url=u;o.state='IDLE';t=0};o.setListener=function(l){L=l};o.setDisplayRect=o.setDisplayMethod=function(){};o.setStreamingProperty=function(a,b){lg(a,b)};
o.prepareAsync=function(ok,ko){L.onbufferingstart();setTimeout(function(){if(/redir$/.test(o.url)&&o.failOnce!==0){o.failOnce--;if(o.failOnce>=0){ko({name:'PLAYER_ERROR_CONNECTION_FAILED'});return}}o.state='READY';L.onbufferingcomplete();ok()},200)};o.failOnce=0;
o.getDuration=function(){return d};o.seekTo=function(x,ok){lg('seek',x);setTimeout(function(){t=x;ok()},100)};o.play=function(){lg('play');run=1};o.pause=function(){lg('pause');run=0};o.stop=function(){run=0};o.close=function(){run=0};o.suspend=o.restore=function(){};
o.getTotalTrackInfo=function(){return[{index:0,type:'VIDEO',extra_info:'{}'},{index:1,type:'AUDIO',extra_info:'{"language":"spa","fourCC":"AC3","channels":6}'},{index:2,type:'AUDIO',extra_info:'{"language":"eng"}'},{index:3,type:'TEXT',extra_info:'{"track_lang":"spa"}'}]};
o.setSelectTrack=function(a,b){lg('track',a,b)};o.setSilentSubtitle=function(){};o.sub=function(x){L.onsubtitlechange('2000',x)};return o})()};`;
const PNG = fs.readFileSync(path.join(app, 'icon.png'));
const srv = http.createServer((q, r) => {
  const u = new URL(q.url, 'http://x'); let b = ''; q.on('data', d => b += d); q.on('end', () => {
    if (u.pathname === '/fwd') { const t = u.searchParams.get('u'); asked.push(t);
      if (/img\.test|metahub/.test(t)) { r.setHeader('Content-Type', 'image/png'); return r.end(PNG); }
      if (/\.srt$/.test(t)) return r.end('1\r\n00:00:01,000 --> 00:50:00,000\r\n<i>Hola</i> a todos\r\n');
      if (/v\.test/.test(t)) { r.statusCode = 206; return r.end('xx'); }
      if (/^https:\/\/blk\.test/.test(t)) return q.socket.destroy();
      if (/slow\.test/.test(t)) { r.statusCode = 500; return r.end(); }
      const a = answer(t, b ? JSON.parse(b) : null); if (!a) { r.statusCode = 404; return r.end(); } return r.end(typeof a === 'string' ? a : JSON.stringify(a)); }
    if (u.pathname === '/launch') { eng.id = u.searchParams.get('id'); eng.up = 1; return r.end(); }
    if (u.pathname.includes('WEBAPIS')) return r.end(FAKE);
    const f = path.join(app, u.pathname === '/' ? 'index.html' : path.basename(u.pathname)); if (!fs.existsSync(f)) { r.statusCode = 404; return r.end(); }
    r.setHeader('Content-Type', { html: 'text/html', css: 'text/css', js: 'text/javascript', png: 'image/png' }[f.split('.').pop()]); r.end(fs.readFileSync(f)); });
});
const sleep = ms => new Promise(r => setTimeout(r, ms)); let fails = 0, n = 0;
function ok(c, t) { n++; if (!c) fails++; console.log((c ? 'ok   ' : 'FAIL ') + t); }
srv.listen(0, async () => {
  const prof = fs.mkdtempSync(path.join(os.tmpdir(), 'cr47-')), port = 9000 + Math.floor(Math.random() * 900);
  const ch = spawn(bin, ['--no-sandbox', '--disable-gpu', '--no-first-run', '--user-data-dir=' + prof, '--remote-debugging-port=' + port, '--window-size=1920,1080', '--window-position=0,0', '--kiosk', 'http://localhost:' + srv.address().port + '/'], { stdio: 'ignore' });
  let ws, id = 0; const wait = {};
  try {
    let tabs; for (let i = 0; i < 40 && !tabs; i++) { await sleep(300); try { tabs = (await (await fetch('http://localhost:' + port + '/json')).json()).filter(t => t.type === 'page' && /localhost/.test(t.url)); if (!tabs.length) tabs = null; } catch (e) {} }
    ws = new WebSocket(tabs[0].webSocketDebuggerUrl); await new Promise(r => ws.onopen = r); ws.onmessage = m => { const j = JSON.parse(m.data); if (wait[j.id]) wait[j.id](j.result || j); };
    const cdp = (method, params) => new Promise(r => { wait[++id] = r; ws.send(JSON.stringify({ id, method, params: params || {} })); });
    const ev = async e => (await cdp('Runtime.evaluate', { expression: e, returnByValue: true })).result.value;
    const key = async (c, t) => { await ev(`(function(){var e=document.createEvent('Event');e.initEvent('keydown',true,true);e.keyCode=${c};(document.activeElement||document.body).dispatchEvent(e)})()`); await sleep(t || 60); };
    const shot = async f => { await sleep(350); fs.writeFileSync(path.join(shots, f + '.png'), Buffer.from((await cdp('Page.captureScreenshot')).data, 'base64')); };
    const cur = () => ev(`(function(){var s=SB.state().stack;s=s[s.length-1];return s.focus?s.focus.textContent:''})()`), txt = () => ev('document.body.innerText'), log = () => ev('webapis.avplay.log.join("|")');
    const U = 38, D = 40, L = 37, R = 39, OK = 13, B = 10009;
    console.log(await ev('navigator.userAgent'));
    await sleep(900); ok(/AB12/.test(await txt()), 'the sign-in code is shown'); await shot('1-login');
    await sleep(6500); let t = await txt(); ok(/Seguir viendo/.test(t) && /Popular · Series/.test(t), 'signed in, Home with its rows'); ok(!/Cargando/.test(t), 'a failed or empty catalog leaves no row behind'); ok(/A medias/.test(await cur()), 'starts on Continue watching'); await shot('2-home');
    await key(D); await key(D); for (let i = 0; i < 18; i++) await key(R, 20); ok(/Ver más/.test(await cur()), 'the row ends in See more'); await shot('3-row'); await key(OK, 500); await key(D); ok(/movie 7/.test(await cur()), 'the grid moves by rows');
    for (let i = 0; i < 9; i++) await key(D, 150); ok(await ev(`document.querySelectorAll('.grid .f').length`) >= 60, 'the grid loads more'); await key(B); ok(/Ver más/.test(await cur()), 'Back returns to where it was');
    await key(D); await key(U); await key(D); for (let i = 0; i < 20; i++) await key(L, 10); await key(OK, 500);
    t = await txt(); ok(/Serie <b>9<\/b>/.test(t), 'a series page, names never read as HTML'); ok(/Reproducir T1 E1/.test(await cur()), 'offers the first episode'); await shot('4-serie');
    await key(D); await key(D); await key(D); ok(/2\. Capítulo 2/.test(await cur()), 'the list of episodes'); await key(OK, 900);
    t = await txt(); ok(/Bloqueado/.test(t) && eng.got.length === 1, 'an addon that is blocked answers through WARP'); ok(/Recomendada/.test(await cur()) && /1080p/.test(await cur()), 'the recommended source is first and focused'); ok(/AV1: esta TV/.test(t) && /casi nadie/.test(t) && /Torrent \(1 compartiendo\)/.test(t) && /sin respuesta: Caído/.test(t), 'warnings: AV1, a dead torrent, an addon that is down'); await shot('5-fuentes');
    await ev('webapis.avplay.failOnce=1'); await key(OK, 1800); ok((await log()).split('open').length === 3 && await ev('SB.state().P.ready'), 'a failed open is tried once more and plays');
    await ev('webapis.avplay.jump(20000)'); await sleep(700); await key(R, 10); await key(R, 10); await key(R, 1000); ok(/seek 5\d\d00/.test(await log()), 'three presses make one seek of 30 s'); await shot('6-player');
    await key(D, 150); ok(/Español · AC3/.test(await txt()), 'the menu lists the audio tracks'); await shot('7-menu'); await key(D); await key(OK); ok(/track AUDIO 2/.test(await log()), 'changes the audio');
    await key(D, 100); await key(D); await key(D); await key(D); await key(D); ok(/^Español$/.test(await cur()), 'Spanish subtitles before the others'); await key(OK, 500); ok(await ev(`document.getElementById('sub').textContent`) === 'Hola a todos', 'a subtitle file is drawn, without its tags'); await sleep(4200); await shot('8-sub');
    await key(OK, 150); ok(/pause$/.test(await log()), 'pauses'); let p = puts[puts.length - 1]; ok(p && p._id === 'tt9' && p.state.video_id === 'tt9:1:2' && p.state.timeOffset > 40000 && p.temp && p.removed, 'the position goes to the account'); await key(OK);
    await key(B, 400); ok(/Continuar T1 E2 en/.test(await cur()), 'Stop returns to the page, to go on from there');
    await key(OK, 900); await key(OK, 900); ok(/seek \d+\|play$/.test(await log()), 'goes on from the position'); await ev('webapis.avplay.jump(3599000)'); await sleep(2200); p = puts[puts.length - 1]; ok(p.state.video_id === 'tt9:1:3' && p.state.timeOffset === 1, 'the end moves the account to the next episode'); ok(/T1 E3/.test(await txt()), 'and offers its sources');
    ok(eng.id === 'StrClaud17.Engine', 'the engine is started by its id'); await key(D); ok(/Torrent/.test(await cur()) && /1080p/.test(await cur()), 'a good torrent comes second'); await key(OK, 1300); ok(/7 conectados · 2,4 MB\/s/.test(await txt()), 'says how the torrent goes while it starts'); await shot('5b-torrent'); await sleep(3500);
    ok(/open http:\/\/127\.0\.0\.1:11499\/play\/abcdef0123456789abcdef0123456789abcdef01\/2/.test(await log()) && await ev('SB.state().P.ready'), 'then the player opens it from the engine'); ok(/tr=udp/.test(eng.open) && /f=e\.mkv/.test(eng.open), 'with its trackers and its file name'); await key(B, 500); ok(eng.stopped, 'leaving stops the download'); await sleep(200);
    await key(OK, 900); await ev('webapis.avplay.failOnce=2;webapis.avplay.log=[]'); await key(OK, 4000); ok(/open http:\/\/127\.0\.0\.1:11499\/get\?u=http%3A%2F%2Fv\.test%2Fredir/.test(await log()) && await ev('SB.state().P.ready'), 'a film that does not open directly plays through WARP'); await key(B, 400); await key(B); 
    for (let i = 0; i < 12; i++) await key(U, 20); await key(OK, 900); await key(D); await key(OK, 500); ok(/Continuar en 10:00/.test(await cur()), 'the half-seen film goes on at 10:00'); await key(R); await key(R); await key(OK, 300); p = LIB.tt5; ok(p.removed && p.extraKept === 7 && p.state.watched === 'keepme', 'the library change keeps everything else of the item'); await key(B);
    for (let i = 0; i < 12; i++) await key(U, 20); for (let i = 0; i < 3; i++) await key(R); await key(OK, 300); await key(OK); await ev(`document.activeElement.value='encon'`); await key(65376, 900); await key(D); ok(/Encontrada/.test(await cur()), 'search'); await shot('9-buscar');
    await key(U); await key(U); await key(R); await key(OK, 300); ok(/Usar un ordenador/.test(await txt()), 'settings'); await shot('9b-ajustes'); await key(D); await key(D); await key(D); await key(D); await key(OK, 1800); t = await txt(); ok(/UE55MU6405/.test(t) && /Addon Fuentes: bien/.test(t) && /Motor de torrents: bien/.test(t) && /Cloudflare WARP: bien .*sale por ES/.test(t) && /Bloqueado: bien por Cloudflare/.test(t), 'the connection check'); await shot('10-comprobar');
    ok(!/Error:/.test(await ev(`document.getElementById('toast').textContent`)), 'no script error');
    ok(!asked.some(u => /^http:\/\/(?!v\.test|127\.0\.0\.1)/.test(u)) && !eng.got.some(u => /api\.strem\.io/.test(u)), 'nothing of the account leaves unencrypted');
  } catch (e) { fails++; console.log('FAIL', e); }
  console.log(fails ? fails + ' failed of ' + n : 'all ok (' + n + ')'); ch.kill(); srv.close(); try { fs.rmSync(prof, { recursive: true, force: true }); } catch (e) {} process.exit(fails ? 1 : 0);
});
