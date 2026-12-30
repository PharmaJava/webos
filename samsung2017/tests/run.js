/* The app in a real Chromium 47 (what a Samsung of 2017 has), with a pretend account, addons and player.
   node tests/run.js <chromium 47 binary> <folder for the screenshots>      (needs an X display: xvfb-run -s "-screen 0 1920x1200x24")
   PART=1 | 2: only the first person's checks | only the profiles' (to run both at once)
   LIVE=1: no checks, only screenshots with the real lists and pictures, to compare with the LG app */
'use strict';
const http = require('http'), fs = require('fs'), path = require('path'), { spawn } = require('child_process'), os = require('os');
const [bin, shots] = process.argv.slice(2), app = path.join(__dirname, '../app'), puts = [], asked = [], LIVE = !!process.env.LIVE;
const past = new Date(Date.now() - 864e5).toISOString();
const vids = [1, 2, 3].map(n => ({ id: 'tt9:1:' + n, season: 1, episode: n, name: 'Capítulo ' + n, released: past })).concat({ id: 'tt9:2:1', season: 2, episode: 1, name: 'Futuro', released: '2099-01-01T00:00:00Z' });
const man = (name, o) => ({ id: name, name, types: ['movie', 'series'], idPrefixes: ['tt'], ...o });
const ADDONS = [
  { transportUrl: 'https://cat.test/manifest.json', manifest: man('Catálogo', { resources: ['catalog', 'meta'], catalogs: [['movie', 'top'], ['series', 'top'], ['movie', 'empty'], ['movie', 'fail']].map(([type, id]) => ({ type, id, name: 'Popular', extra: [{ name: 'search' }, { name: 'skip' }] })) }) },
  { transportUrl: 'https://str.test/cfg/manifest.json', manifest: man('Fuentes', { resources: [{ name: 'stream', types: ['movie', 'series'], idPrefixes: ['tt'] }], catalogs: [] }) },
  { transportUrl: 'https://slow.test/manifest.json', manifest: man('Caído', { resources: ['stream'], catalogs: [] }) },
  { transportUrl: 'https://blk.test/manifest.json', manifest: man('Bloqueado', { resources: ['stream'], catalogs: [] }) },
  { transportUrl: 'https://sub.test/manifest.json', manifest: man('Subs', { resources: ['subtitles'], catalogs: [] }) }];
if (LIVE) ADDONS[0] = { transportUrl: 'https://v3-cinemeta.strem.io/manifest.json', manifest: { id: 'c', name: 'Cinemeta', types: ['movie', 'series'], idPrefixes: ['tt'], resources: ['catalog', 'meta'], catalogs: ['movie', 'series'].map(type => ({ type, id: 'top', name: 'Popular', extra: [{ name: 'search' }, { name: 'skip' }] })) } };
const LIB = { tt5: { _id: 'tt5', name: 'A medias', type: 'movie', removed: false, temp: false, _mtime: past, extraKept: 7, state: { timeOffset: 600000, duration: 6000000, video_id: 'tt5', watched: 'keepme' } } };
let hold = 0, reads = 0, jwDown = 0; const jw = []; const eng = { up: 0, n: 0, got: [] };
function answer(u, body) {
  const p = new URL(u), q = decodeURIComponent(p.pathname), h = p.host;
  if (h === 'link.stremio.com') return q.endsWith('create') ? { code: 'AB12', link: u, qrcode: 'https://img.test/qr' } : ++reads > 1 ? { result: { authKey: 'K' } } : { result: null, error: { code: 101 } };
  if (h === 'api.strem.io') { const m = q.split('/').pop();
    if (m === 'addonCollectionGet') return { result: { addons: ADDONS } };
    if (m === 'datastoreGet') return { result: body.all ? Object.values(LIB) : body.ids.map(i => LIB[i]).filter(Boolean) };
    if (m === 'datastorePut') { puts.push(body.changes[0]); LIB[body.changes[0]._id] = body.changes[0]; return { result: { success: true } }; }
    return { result: { email: 'ana.perez@x.test' } }; }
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
  if (h === 'apis.justwatch.com' && body) { if (jwDown) return null; const Q = body.query, node = (k, t, i, o) => ({ node: { objectType: t, content: { title: k + ' ' + i, shortDescription: 'Texto en español', originalReleaseYear: 2020, runtime: 90, ageCertification: '7', genres: [{ shortName: 'fml' }, { shortName: 'ani' }], posterUrl: '/p/' + i + '/{profile}/x.{format}', backdrops: [{ backdropUrl: '/b/' + i + '/{profile}/x.{format}' }], externalIds: { imdbId: 'tt' + i }, scoring: { imdbScore: 7.5 }, ...o } } });
    /* always the good and the bad together, whatever was asked: the app has to leave the bad out by itself */
    const T = /objectTypes?:\[?SHOW/.test(Q) ? 'SHOW' : 'MOVIE', g = l => ({ genres: l.map(shortName => ({ shortName })) }), all = [1, 2, 3, 4, 5, 6, 7].map(i => node('Infantil', T, 600 + i)).concat([node('Adulta', T, 701, { ageCertification: '18', ...g(['trl']) }), node('Adulta', T, 702, { ageCertification: '16' }), node('Adulta', T, 703, { ageCertification: null }), node('Adulta', T, 704, g(['fml', 'ani', 'hrr'])), node('Adulta', T, 705, g(['cmy']))]);
    jw.push(Q); const k = /streamingCharts/.test(Q) ? 'streamingCharts' : 'popularTitles'; if (/newTitles/.test(Q)) return { data: { d0: { edges: all } } }; return { data: { [k]: { edges: /offset:[1-9]/.test(Q) ? [] : all } } }; }
  if (h === 'v3-cinemeta.strem.io') return { metas: [{ id: 'tt801', type: 'movie', name: 'Familiar', genres: ['Family', 'Animation'] }, { id: 'tt804', type: 'movie', name: 'Adulta 804', genres: ['Family', 'Drama'] }, { id: 'tt802', type: 'movie', name: 'Adulta 802', genres: ['Family', 'Horror'] }, { id: 'tt803', type: 'movie', name: 'Adulta 803' }] };
  if (h === 'www.cloudflare.com') return 'loc=ES';
  if (h === 'sub.test') return { subtitles: [{ id: 1, lang: 'eng', url: 'https://sub.test/en.srt' }, { id: 2, lang: 'spa', url: 'https://sub.test/es.srt' }] };
  return null;
}
const FAKE = `window.SB_FWD=function(u){return /^http/.test(u)?'/fwd?u='+encodeURIComponent(u):u};window.tizen={ApplicationControl:function(o){this.o=o},tvinputdevice:{registerKey:function(){}},application:{getCurrentApplication:function(){return{appInfo:{packageId:'StrClaud17'}}},launchAppControl:function(c,id){var x=new XMLHttpRequest();x.open('GET','/launch?id='+id);x.send()}}};window.webapis={productinfo:{getRealModel:function(){return'UE55MU6405'}},avplay:(function(){
var L,t=0,d=3600000,run=0,o={log:[],state:'NONE'};function lg(){o.log.push([].slice.call(arguments).join(' '))}
setInterval(function(){if(run){t+=500;L.oncurrentplaytime(t);if(t>=d){run=0;L.onstreamcompleted()}}},500);
o.jump=function(x){t=x};o.open=function(u){lg('open',u);o.url=u;o.state='IDLE';t=0};o.setListener=function(l){L=l};o.setDisplayRect=o.setDisplayMethod=function(){};o.setStreamingProperty=function(a,b){lg(a,b)};
o.prepareAsync=function(ok,ko){L.onbufferingstart();setTimeout(function(){if(/redir$/.test(o.url)&&o.failOnce!==0){o.failOnce--;if(o.failOnce>=0){ko({name:'PLAYER_ERROR_CONNECTION_FAILED'});return}}o.state='READY';L.onbufferingcomplete();ok()},200)};o.failOnce=0;
o.getDuration=function(){return d};o.seekTo=function(x,ok){lg('seek',x);setTimeout(function(){t=x;ok()},o.slow||100)};o.play=function(){lg('play');run=1};o.pause=function(){lg('pause');run=0};o.stop=function(){run=0};o.close=function(){run=0};o.suspend=o.restore=function(){};
o.getTotalTrackInfo=function(){return[{index:0,type:'VIDEO',extra_info:'{}'},{index:1,type:'AUDIO',extra_info:'{"language":"spa","fourCC":"AC3","channels":6}'},{index:2,type:'AUDIO',extra_info:'{"language":"eng"}'},{index:3,type:'TEXT',extra_info:'{"track_lang":"spa"}'}]};
o.setSelectTrack=function(a,b){lg('track',a,b)};o.setSilentSubtitle=function(){};o.sub=function(x){L.onsubtitlechange('2000',x)};return o})()};`;
const PNG = fs.readFileSync(path.join(app, 'icon.png'));
const srv = http.createServer((q, r) => {
  const u = new URL(q.url, 'http://x'); let b = ''; q.on('data', d => b += d); q.on('end', async () => {
    if (u.pathname === '/fwd') { const t = u.searchParams.get('u'); asked.push(t); if (LIVE && !/\.test\/|stremio\.com|api\.strem\.io|127\.0\.0\.1/.test(t)) return live(t, q.method, b, r);
      if (/img\.test|metahub|images\.justwatch|image\.tmdb/.test(t)) { if (/logo/.test(t)) { r.statusCode = 404; return r.end(); } r.setHeader('Content-Type', 'image/png'); return r.end(PNG); }
      if (/\.srt$/.test(t)) return r.end('1\r\n00:00:01,000 --> 00:50:00,000\r\n<i>Hola</i> a todos\r\n');
      if (/v\.test/.test(t)) { r.statusCode = 206; return r.end('xx'); }
      if (/^https:\/\/blk\.test/.test(t)) return q.socket.destroy();
      if (/slow\.test/.test(t)) { r.statusCode = 500; return r.end(); }
      if (hold && /datastoreGet/.test(t) && /"all":false/.test(b)) await sleep(hold); const a = answer(t, b ? JSON.parse(b) : null); if (!a) { r.statusCode = 404; return r.end(); } return r.end(typeof a === 'string' ? a : JSON.stringify(a)); }
    if (u.pathname === '/launch') { eng.id = u.searchParams.get('id'); eng.up = 1; return r.end(); }
    if (u.pathname.includes('WEBAPIS')) return r.end(FAKE);
    const f = path.join(app, u.pathname === '/' ? 'index.html' : path.basename(u.pathname)); if (!fs.existsSync(f)) { r.statusCode = 404; return r.end(); }
    r.setHeader('Content-Security-Policy', "default-src * data: blob:; script-src 'self'; style-src 'self'; object-src *"); /* what Tizen puts on a packaged app: no <style> written by the page */
    r.setHeader('Content-Type', { html: 'text/html', css: 'text/css', js: 'text/javascript', png: 'image/png', woff2: 'font/woff2' }[f.split('.').pop()]); r.end(fs.readFileSync(f)); });
});
/* the real answers, kept in the system's temporary folder so a second run is quick */
function live(t, method, b, r) {
  const dir = path.join(os.tmpdir(), 'sb17-live'), f = path.join(dir, require('crypto').createHash('sha1').update(t + b).digest('hex')); fs.mkdirSync(dir, { recursive: true });
  const send = () => { r.setHeader('Access-Control-Allow-Origin', '*'); if (!fs.existsSync(f)) { r.statusCode = 404; return r.end(); } r.end(fs.readFileSync(f)); }; if (fs.existsSync(f)) return send();
  const a = ['-sfL', '-m', '20', '-o', f, t]; if (b) a.push('-H', 'Content-Type: application/json', '-d', b); spawn('curl', a, { stdio: 'ignore' }).on('exit', c => { if (c) try { fs.unlinkSync(f); } catch (e) {} send(); });
}
const sleep = ms => new Promise(r => setTimeout(r, ms)); let fails = 0, n = 0;
function ok(c, t) { n++; if (!c) fails++; console.log((c ? 'ok   ' : 'FAIL ') + t); }
async function look(key, shot, ev, nav, until, sleep, k) {
  await sleep(7500); await shot('l1-quien'); await key(k.OK, 9000); await shot('l2-inicio'); await key(k.D, 3500); await shot('l3-plataformas'); await key(k.OK, 9000); await shot('l4-netflix'); await key(k.D, 200); await key(k.D, 5000); await shot('l5-netflix2'); await key(k.R, 200); await key(k.OK, 7000); await shot('l6-ficha'); await key(k.OK, 2500); await shot('l7-fuentes'); await key(k.B, 300);
  await nav('Series'); await sleep(7000); await shot('l8-series'); await nav('Descubrir'); await sleep(5000); await shot('l9-descubrir');
}
srv.listen(0, async () => {
  const prof = fs.mkdtempSync(path.join(os.tmpdir(), 'cr47-')), port = 9000 + Math.floor(Math.random() * 900);
  const ch = spawn(bin, ['--no-sandbox', '--disable-gpu', '--no-first-run', '--test-type', '--user-data-dir=' + prof, '--remote-debugging-port=' + port, '--window-size=1920,1141', '--window-position=0,0', 'http://localhost:' + srv.address().port + '/'], { stdio: 'ignore' });
  let ws, id = 0; const wait = {};
  try {
    let tabs; for (let i = 0; i < 40 && !tabs; i++) { await sleep(300); try { tabs = (await (await fetch('http://localhost:' + port + '/json')).json()).filter(t => t.type === 'page' && /localhost/.test(t.url)); if (!tabs.length) tabs = null; } catch (e) {} }
    ws = new WebSocket(tabs[0].webSocketDebuggerUrl); await new Promise(r => ws.onopen = r); ws.onmessage = m => { const j = JSON.parse(m.data); if (wait[j.id]) wait[j.id](j.result || j); };
    const cdp = (method, params) => new Promise(r => { wait[++id] = r; ws.send(JSON.stringify({ id, method, params: params || {} })); });
    const ev = async e => (await cdp('Runtime.evaluate', { expression: e, returnByValue: true })).result.value;
    const key = async (c, t) => { await ev(`(function(){var e=document.createEvent('Event');e.initEvent('keydown',true,true);e.keyCode=${c};(document.activeElement||document.body).dispatchEvent(e)})()`); await sleep(t || 60); const m = await ev(MARK); if (m) unmarked[m] = 1; };
    /* where one is must be plain to see (0.4.0's marks were in a <style> the TV drops): without its focus the thing has to look
       different in colour, border or shadow; being a little larger is not enough */
    const unmarked = {}, MARK = `(function(){var s=SB.state(),P=s.P;s=s.stack[s.stack.length-1];var e=s&&s.focus;if(!e||!document.contains(e)||P&&!s.menu&&!s.bar1||!e.offsetWidth||e.style.backgroundImage||/def f/.test(e.className)&&!e.textContent)return '';
      function look(){return [e].concat([].slice.call(e.querySelectorAll('.c,.card,.face,.add,.d'))).map(function(x){var c=getComputedStyle(x);return [c.backgroundImage,c.backgroundColor,c.borderTopColor,c.boxShadow].join()}).join('|')}
      var a=look();e.classList.remove('focus');var b=look();e.classList.add('focus');return a===b?e.className+' '+e.textContent.slice(0,20):''})()`;
    const shot = async f => { await sleep(350); fs.writeFileSync(path.join(shots, f + '.png'), Buffer.from((await cdp('Page.captureScreenshot')).data, 'base64')); };
    const cur = () => ev(`(function(){var s=SB.state().stack;s=s[s.length-1];return s.focus?s.focus.textContent:''})()`), txt = () => ev('document.body.innerText'), log = () => ev('webapis.avplay.log.join("|")');
    const U = 38, D = 40, L = 37, R = 39, OK = 13, B = 10009;
    /* up to the bar, then along it to the page called t (or the icon number t) */
    const nav = async t => { for (let i = 0; i < 30 && !await ev(`!!SB.state().stack.slice(-1)[0].focus&&!!SB.state().stack.slice(-1)[0].focus.parentNode.classList.contains('top')`); i++) await key(U, 15); for (let i = 0; i < 9; i++) await key(L, 10); if (typeof t === 'number') for (let i = 0; i < t; i++) await key(R, 15); else for (let i = 0; i < 9 && await cur() !== t; i++) await key(R, 15); await key(OK, 900); };
    const until = async (t, dir, n) => { for (let i = 0; i < (n || 30) && !t.test(await cur()); i++) await key(dir, 60); return t.test(await cur()); };
    const rowT = () => ev(`(function(){var s=SB.state().stack;s=s[s.length-1];var g=s.focus;while(g&&!(g.classList&&g.classList.contains('g')))g=g.parentNode;return g&&g._box?g._box[0].textContent:''})()`);
    /* every word that ever comes on the screen while a child is there */
    await ev(`window.SEEN='';window.SRC=[];new MutationObserver(function(l){l.forEach(function(m){Array.prototype.forEach.call(m.addedNodes,function(n){window.SEEN+=' '+n.textContent;if(n.src)SRC.push(n.src)})})}).observe(document.body,{childList:true,subtree:true})`);
    const sz = await ev('innerWidth+"x"+innerHeight'); ok(sz === '1920x1080', 'the size of the TV (' + sz + ')'); const U_ = await ev('navigator.userAgent'); console.log(U_);
    if (LIVE) { await look(key, shot, ev, nav, until, sleep, { U, D, L, R, OK, B }); throw 'live'; }
    let p, ov; const PART = process.env.PART; await sleep(900); ok(/AB12/.test(await txt()), 'the sign-in code is shown'); await shot('1-login');
    await sleep(6300); let t = await txt(); ok(/¿Quién está viendo\?/.test(t) && /Ana/.test(t) && /Añadir/.test(t), 'asks who is watching, the first one named after the account'); ok(/Ana/.test(await cur()), 'on the last one used'); await shot('2-quien');
    /* ---- the account's own person ---- */
    await key(OK, 2500); t = await txt(); ok(/Seguir viendo/.test(t) && /Plataformas/.test(t) && /Popular · Series/.test(t), 'Home: continue watching, platforms, the addons\' rows'); ok(/A medias/.test(await cur()), 'starts on Continue watching'); ok(!/Cargando/.test(t), 'a failed or empty catalog leaves no row behind'); await shot('3-home');
    ok(await ev(`document.fonts.check('600 20px Inter')`) , 'the app\'s own letter is loaded');
    if (PART !== '2') {
    await key(D); ok(/Netflix/.test(await cur()), 'the platforms of this country'); await shot('3b-plataformas'); await key(OK, 1500); t = await txt(); ok(/Top 10 series en España hoy/.test(t) && /Infantil 601/.test(t) && /Adulta 701/.test(t) && jw.some(q => /streamingCharts/.test(q) && /"nfx"/.test(q)), 'a platform\'s page, with its Top 10'); await shot('3c-netflix');
    for (let i = 0; i < 6; i++) await key(D, 250); ok(await ev(`document.querySelectorAll('.rowt').length`) > 8, 'more rows as one goes down'); await key(B, 300); ok(/Netflix/.test(await cur()), 'Back returns to the platform it came from');
    await key(D); for (let i = 0; i < 21; i++) await key(R, 15); ok(/Ver más/.test(await cur()), 'the row ends in See more'); await key(OK, 600); await key(D); ok(/movie 6/.test(await cur()), 'the grid moves by rows'); await shot('4-cuadricula');
    for (let i = 0; i < 9; i++) await key(D, 120); ok(await ev(`document.querySelectorAll('.grid .f').length`) >= 60, 'the grid loads more'); await key(B); ok(/Ver más/.test(await cur()), 'Back returns to where it was');
    for (const [p, w] of [['Películas', /Tendencias|Popular/], ['Anime', /Crunchyroll|anime/i], ['Descubrir', /Ciencia ficción/], ['Biblioteca', /Seguir viendo/], ['Series', /Popular · Series/]]) { await nav(p); ok(w.test(await txt()), 'the page ' + p); await shot('p-' + p); }
    ok(/series 0|Serie/.test(await cur()), 'a page starts on its first row'); await key(OK, 700);
    t = await txt(); ok(/Serie <b>9<\/b>/.test(t), 'a series page, names never read as HTML'); ok(/Reproducir T1 E1/.test(await cur()), 'offers the first episode'); await shot('5-serie');
    await key(D); await key(D); await key(R); ok(/2\. Capítulo 2/.test(await cur()), 'the episodes'); await shot('5b-episodios'); await key(OK, 900);
    t = await txt(); ok(/Bloqueado/.test(t) && eng.got.some(u => /blk\.test/.test(u)), 'an addon that is blocked answers through WARP'); ok(/El mejor para esta TV/.test(await cur()) && /1080p/.test(await cur()), 'the best source is first and focused'); ok(/AV1: esta TV/.test(t) && /casi nadie/.test(t) && /1 semillas/.test(t) && /sin respuesta: Caído/.test(t), 'warnings: AV1, a dead torrent, an addon that is down'); await shot('6-fuentes');
    await key(U); await key(R); await key(OK, 200); ok(!/1080p Castellano/.test(await ev(`document.querySelector('.panel').innerText`)), 'the 4K filter'); await key(L); await key(OK, 200); await key(D);
    await ev('webapis.avplay.failOnce=1'); await key(OK, 1800); ok((await log()).split('open').length === 3 && await ev('SB.state().P.ready'), 'a failed open is tried once more and plays');
    await ev('webapis.avplay.jump(20000)'); await sleep(700); await key(R, 10); await key(R, 10); await key(R, 1000); ok(/seek 5\d\d00/.test(await log()), 'three presses make one seek of 30 s'); await ev('webapis.avplay.slow=1500'); await key(R, 800); await key(R, 3500); ok(!/seek 0(\||$)/.test(await log()) && await ev('SB.state().P.pos>50000'), 'and one more while it loads does not go back to the start'); await ev('webapis.avplay.slow=100');
    /* the film is behind the page (0.3.0 had sound and no picture): nothing over the middle of the screen may be opaque */
    const over = `(function(){var o=[];[[960,300],[300,300],[1700,500],[960,600]].forEach(function(p){document.elementsFromPoint(p[0],p[1]).concat(document.body,document.documentElement).forEach(function(e){if(e.id==='av')return;var c=getComputedStyle(e);if(!/^(transparent|rgba\\(0, 0, 0, 0\\))$/.test(c.backgroundColor)||e.tagName==='IMG')o.push(e.tagName+'#'+e.id+' '+c.backgroundColor)})});return o.join(',')||'none'})()`; ov = await ev(over); ok(ov === 'none', 'nothing covers the picture (' + ov + ')'); await shot('7-player');
    await sleep(5000); ok(await ev(`document.getElementById('osd').classList.contains('hide')`), 'the controls go away by themselves');
    await key(D, 150); await until(/^$/, L, 1); await shot('7b-botones'); await key(R); await key(R); await key(R); await key(R); await key(R); await key(OK, 200); ok(/Español · AC3/.test(await txt()), 'the audio tracks'); await shot('7c-audio'); await key(D); await key(OK); ok(/track AUDIO 2/.test(await log()), 'changes the audio');
    await key(L); await key(OK, 150); ok(/Desactivados/.test(await cur()), 'the subtitles'); await key(D); await key(D); ok(/^Español$/.test(await cur()), 'Spanish before the others'); await key(OK, 500); ok(await ev(`document.getElementById('sub').textContent`) === 'Hola a todos', 'a subtitle file is drawn, without its tags'); await key(U); await sleep(5000); await shot('8-sub'); ok((await ev(over)) === 'none', 'and still nothing covers the picture');
    await key(OK, 150); ok(/pause$/.test(await log()) && /EN PAUSA/.test(await txt()), 'pauses'); await shot('8b-pausa'); p = puts[puts.length - 1]; ok(p && p._id === 'tt9' && p.state.video_id === 'tt9:1:2' && p.state.timeOffset > 40000 && p.temp && p.removed, 'the position goes to the account'); await key(OK);
    await key(B, 400); ok(/Continuar T1 E2 en/.test(await cur()), 'Stop returns to the page, to go on from there');
    await key(OK, 900); await key(OK, 900); ok(/seek \d+\|play$/.test(await log()), 'goes on from the position'); await ev('webapis.avplay.jump(3599000)'); await sleep(2200); p = puts[puts.length - 1]; ok(p.state.video_id === 'tt9:1:3' && p.state.timeOffset === 1, 'the end moves the account to the next episode'); ok(/T1 E3/.test(await txt()), 'and offers its sources');
    ok(eng.id === 'StrClaud17.Engine', 'the engine is started by its id'); await key(D); await key(D); ok(/Torrent/.test(await cur()) && /1080p/.test(await cur()), 'a good torrent comes second'); await key(OK, 1300); ok(/7 conectados · 2,4 MB\/s/.test(await txt()), 'says how the torrent goes while it starts'); await shot('6b-torrent'); await sleep(3500);
    ok(/open http:\/\/127\.0\.0\.1:11499\/play\/abcdef0123456789abcdef0123456789abcdef01\/2/.test(await log()) && await ev('SB.state().P.ready'), 'then the player opens it from the engine'); ok(/tr=udp/.test(eng.open) && /f=e\.mkv/.test(eng.open), 'with its trackers and its file name');
    await key(D); await key(R); await key(R); await key(OK, 900); ok(eng.stopped, 'another source: the download stops'); ok(/El mejor para esta TV/.test(await cur()), 'and the list is back');
    await ev('webapis.avplay.failOnce=2;webapis.avplay.log=[]'); await key(OK, 4000); ok(/open http:\/\/127\.0\.0\.1:11499\/get\?u=http%3A%2F%2Fv\.test%2Fredir/.test(await log()) && await ev('SB.state().P.ready'), 'a film that does not open directly plays through WARP'); await key(B, 400); await key(B);
    await nav('Inicio'); await sleep(900); await until(/A medias/, R, 5); await key(OK, 600); ok(/Continuar en 10:00/.test(await cur()), 'the half-seen film goes on at 10:00'); await key(R); await key(R); await key(OK, 300); p = LIB.tt5; ok(p.removed && p.extraKept === 7 && p.state.watched === 'keepme', 'the library change keeps everything else of the item'); await key(B);
    /* ---- search, settings ---- */
    await nav(1); await key(R); for (let i = 0; i < 1; i++) await key(OK); await shot('9-buscar'); await ev(`SB.state().stack.slice(-1)[0].type('encon')`); await sleep(900); ok(/Encontrada/.test(await ev(`document.querySelector('.sright').textContent`)), 'search'); for (let i = 0; i < 6; i++) await key(R); ok(/Infantil|Encontrada|Adulta/.test(await cur()), 'from the letters to the posters'); await shot('9b-resultados'); await key(L); for (let i = 0; i < 4; i++) await key(L, 20); ok((await cur()).length === 1, 'and back to the letters');
    await nav(0); ok(/Reproducir la mejor fuente directamente/.test(await txt()), 'settings'); await shot('10-ajustes'); await key(R); await key(OK); ok(await ev(`localStorage.auto`) === 'true', 'plays the best by itself, if asked to'); await key(B); await key(D); await shot('10b-warp'); await key(D); await shot('10c-torrents'); await key(D); await shot('10d-cuenta'); await key(D); await key(D); await key(R); await key(OK, 2200);
    t = await txt(); ok(/UE55MU6405/.test(t) && /Addon Fuentes: bien/.test(t) && /Motor de torrents: bien/.test(t) && /Cloudflare WARP: bien .*sale por ES/.test(t) && /Bloqueado: bien por Cloudflare/.test(t), 'the connection check'); await shot('11-comprobar'); await key(B, 300);
    await nav('Series'); await sleep(500); await key(OK, 700); await ev('webapis.avplay.log=[]'); await key(OK, 2500); ok(/open http:\/\/v\.test\/redir/.test(await log()) && await ev('SB.state().P.ready'), 'Play goes straight to the best one'); await key(B, 400); await ev(`localStorage.auto='false'`); await key(B);
    }
    if (PART !== '1') {
    /* ---- a child ---- */
    await nav('Biblioteca'); await key(U); await key(R); await key(R); await key(OK, 500); ok(/¿Quién está viendo\?/.test(await txt()), 'the face on the bar asks who is watching'); await key(R); ok(/Añadir/.test(await cur()), 'add a person'); await key(OK, 300); await shot('12-perfil'); await key(OK, 200);
    for (const c of ['L', 'E', 'O']) { await ev(`Array.prototype.filter.call(document.querySelectorAll('.kbd .f'),function(e){return e.textContent==='${c}'})[0]._go()`); } ok(/Leo/.test(await txt()), 'the name, with our letters'); await shot('12b-nombre'); await until(/Guardar/, D, 9); await key(OK, 200);
    ok(await until(/Perfil infantil/, D, 12), 'can be a child\'s'); await key(OK, 200); ok(/PERFIL INFANTIL/.test(await txt()), 'it is a child\'s'); await shot('12c-infantil'); await until(/Crear perfil/, D, 5); await key(OK, 500); ok(/Leo/.test(await txt()) && await ev('SB.state().people.list.length') === 2, 'made'); await shot('13-quien'); await until(/Ana/, L, 3); await key(OK, 2000); await key(D); await key(D); await key(OK, 700); await key(R); hold = 3000; await key(OK, 100); await key(B, 200); await nav('Biblioteca'); await key(U); await key(R); await key(R); await key(OK, 300); const put0 = puts.length;
    await key(R); ok(/Leo/.test(await cur()), 'Leo'); await ev(`window.SEEN='';window.SRC=[]`); jw.length = 0; await key(OK, 4000); hold = 0; ok(await ev('Object.keys(SB.state().lib).length') === 0, 'a film being saved on the first profile does not land on the child\'s'); t = await txt(); ok(/Películas infantiles populares/.test(t) && /Infantil 601/.test(t), 'a child\'s Home'); ok(!/Descubrir|Anime/.test(t) && !/Seguir viendo/.test(t), 'without Discover, Anime or what others watch'); await shot('14-infantil');
    for (let i = 0; i < 14; i++) await key(D, 200); for (const x of ['Películas', 'Series']) { await nav(x); await sleep(600); for (let i = 0; i < 10; i++) await key(D, 150); ok(/Infantil|Toy|Bluey|\w/.test(await cur()) && await rowT(), 'child: ' + x); } await shot('14b-series');
    await nav('Inicio'); await sleep(600); await until(/Netflix/, D, 3) || await until(/Netflix/, U, 5); await key(OK, 1200); ok(/Películas para niños en Netflix/.test(await txt()), 'child: a platform'); await shot('14c-netflix'); for (let i = 0; i < 6; i++) await key(D, 150); await key(B, 300);
    jwDown = 1; await nav('Películas'); await sleep(900); for (let i = 0; i < 8; i++) await key(D, 150); ok(/Familiar/.test(await txt()), 'child: JustWatch down, Cinemeta instead'); jwDown = 0;
    await nav(0); await ev(`SB.state().stack.slice(-1)[0].type('toy')`); await sleep(900); t = await ev(`document.querySelector('.sright').textContent`); ok(/Toy Story/.test(t) && !/Encontrada/.test(t), 'child: search'); await shot('14d-buscar'); ok(!asked.slice(-30).some(u => /search=/.test(u)), 'child: the addons are not searched');
    ok(jw.length > 10 && jw.filter(q => !/searchQuery/.test(q)).every(q => /genres:\["fml"\]/.test(q) && /excludeGenres/.test(q)), 'child: only family titles are asked for');
    ok(!/Adulta|movie \d|series \d|A medias/.test(await ev('SEEN')), 'child: nothing for adults came on the screen in all that'); ok(!(await ev('SRC')).some(u => /%2F70\d%2F|tt70\d|tt80[23]/.test(u)), 'nor its pictures');
    await nav('Inicio'); await sleep(700); await until(/Infantil/, D, 4); await key(OK, 700); await key(OK, 1200); await key(OK, 1200); await ev('webapis.avplay.jump(300000)'); await sleep(900); await key(B, 500); ok(puts.length === put0 && !asked.slice(-40).some(u => /datastorePut/.test(u)), 'what the child watches stays out of the account'); await nav('Inicio'); await sleep(700); ok(/Seguir viendo/.test(await txt()) && /Infantil/.test(await cur()), 'and is in the child\'s own Continue watching');
    /* ---- codes ---- */
    await key(U); await until(/xx/, R, 9); await key(OK, 500); await key(D); await key(OK, 300); ok(/Editar perfiles/.test(await txt()), 'edit'); await until(/Ana/, U, 1); await until(/Ana/, L, 3); await key(OK, 300); await until(/PIN/, D, 12); await key(OK, 200); for (const w of [1, 2]) { for (const c of [49, 50, 51, 52]) await key(c); await sleep(400); } ok(/Con PIN/.test(await txt()), 'a code for the first person'); const stored = await ev('localStorage.prof'); ok(!/1234/.test(stored), 'kept scrambled'); await until(/Listo/, D, 4); await key(OK, 300); await key(D); await key(OK, 300); await shot('15-candado');
    await until(/Ana/, L, 3); await key(OK, 300); for (const c of [49, 49, 49, 49]) await key(c); await sleep(300); ok(/PIN incorrecto/.test(await txt()), 'a wrong code'); await shot('15b-pin'); await key(B, 200); await until(/Añadir/, R, 4); await key(OK, 300); ok(/PIN de Ana/.test(await txt()), 'and nobody makes or changes a profile without it'); await key(B, 200);
    await cdp('Page.reload'); await sleep(3500); ok(/¿Quién está viendo\?/.test(await txt()), 'a new start asks again'); await until(/Ana/, L, 3); await key(B, 300); ok(/¿Quién está viendo\?/.test(await txt()), 'Back does not get round the code'); await key(OK, 300); for (const c of [49, 50, 51, 52]) await key(c); await sleep(2500); ok(/Seguir viendo|Plataformas/.test(await txt()) && /Descubrir/.test(await txt()) && !/Infantil 60/.test(await rowT()), 'the right code opens it, with everything loaded again');
    }
    ok(!Object.keys(unmarked).length, 'one always sees where one is (' + (Object.keys(unmarked).slice(0, 6).join('; ') || 'everywhere') + ')');
    ok(await ev(`(function(){var c=getComputedStyle(document.getElementById('av'));return c.opacity+c.clip})()`) === '0rect(0px 0px 0px 0px)', 'the player\'s own mark in the middle of the screen is not drawn');
    ok(!/Error:/.test(await ev(`document.getElementById('toast').textContent`)), 'no script error');
    ok(!asked.some(u => /^http:\/\/(?!v\.test|127\.0\.0\.1)/.test(u)) && !eng.got.some(u => /api\.strem\.io/.test(u)), 'nothing of the account leaves unencrypted');
  } catch (e) { if (e !== 'live') { fails++; console.log('FAIL', e); } }
  console.log(fails ? fails + ' failed of ' + n : 'all ok (' + n + ')'); ch.kill(); srv.close(); try { fs.rmSync(prof, { recursive: true, force: true }); } catch (e) {} process.exit(fails ? 1 : 0);
});
