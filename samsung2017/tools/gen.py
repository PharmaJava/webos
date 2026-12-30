#!/usr/bin/env python3
"""Writes what this app takes from the native one: app/data.js (children's titles, the platforms' rows in Spanish, icons) and
app/inter-*.woff2 (Inter, cut down to Latin at four fixed weights: Chromium 47 knows no variable fonts).
python3 samsung2017/tools/gen.py      (needs: pip install fonttools brotli)
app/faces.png (the 16 faces of the profiles, 6 a row, 240 px each) was taken from the native app's own drawing (src/ui/face.c)."""
import glob, json, os, re
R = os.path.join(os.path.dirname(os.path.abspath(__file__)), '../..'); A = os.path.join(R, 'samsung2017/app')
rd = lambda p: open(os.path.join(R, p), encoding='utf-8').read()
T = {}
for f in sorted(glob.glob(os.path.join(R, 'assets/i18n/es*.json'))):
    d = json.load(open(f, encoding='utf-8'))
    T.update({k: v for k, v in d.items() if isinstance(v, str)})
kids, plat = rd('src/core/kids.c'), rd('src/core/platforms.c')
known = re.findall(r'\{ "(tt\d+)", ([01]), "((?:[^"\\]|\\.)*)", "(\d+)" \}', kids)
rows = {}
for look, body in re.findall(r'static const LookRow L_(\w+)\[\] = \{(.*?)\{ 0, 0, 0, 0 \} \};', plat, re.S):
    rows[look] = [[T.get(t, t), 'top' if k == 'nf' else k, o, '' if g == '-' else g] for t, k, o, g in re.findall(r'\{ "([^"]+)", "(\w+)", \'(\w)\', "([^"]+)" \}', body)]
rows['NETFLIX'][0][0], rows['NETFLIX'][1][0] = 'Top 10 series en {c} hoy', 'Top 10 películas en {c} hoy'
pkg = dict(re.findall(r'\{ (\d+), "(\w+)" \}', rd('src/core/jwrank.c').split('PK[] =')[1].split('};')[0]))
theme = {i: [p, a, n, k] for i, p, a, n, k in re.findall(r'\{ (\d+),\s+0x(\w{6}), 0x\w{6}, 0x(\w{6}), \d, "([^"]+)",\s+\w+,\s+LOOK_(\w+)', plat)}
off = re.findall(r'\{ (\d+), "(\w+)", "([^"]+)", "(/\w+\.jpg)" \}', plat)
plats = [{'id': int(i), 'code': c, 'jw': pkg[i], 'name': theme[i][2], 'logo': l, 'page': '#' + theme[i][0], 'acc': '#' + theme[i][1], 'rows': theme[i][3]} for i, c, n, l in off]
has = {r: c.split(',') for r, c in re.findall(r'\{ "([A-Z]{2})", "([a-z0-9,]+)" \}', plat)}
where = {i: T.get(n, n) for i, _, n in re.findall(r'\{ "([A-Z]{2})", "([\w-]+)", "([^"]+)" \}', rd('src/core/jwrank.c'))}
ic = {}
for f in glob.glob(os.path.join(R, 'assets/icons*.json')): ic.update(json.load(open(f, encoding='utf-8')))
want = 'play restart plus check minus star close set_play set_net set_addon set_acct chip_search chip_set backspace p_play p_pause p_src p_cc p_aud p_eps info set_logs'.split()
icons = {k: ic[k] for k in want if k in ic}
with open(os.path.join(A, 'data.js'), 'w', encoding='utf-8') as f:
    f.write('/* written by tools/gen.py from the native app: do not edit */\nwindow.SBD = ' + json.dumps({'known': [[i, int(s), n.replace('\\"', '"'), y] for i, s, n, y in known], 'rows': rows, 'plats': plats, 'has': has, 'where': where, 'icons': icons}, ensure_ascii=False, separators=(',', ':')) + ';\n')
print(len(known), 'children\'s titles;', len(plats), 'platforms;', {k: len(v) for k, v in rows.items()}, 'icons missing:', [k for k in want if k not in ic])
from fontTools.ttLib import TTFont
from fontTools.varLib import instancer
from fontTools import subset
for w in (400, 500, 600, 700):
    f = TTFont(os.path.join(R, 'assets/fonts/InterVariable.ttf')); ax = {a.axisTag: a.defaultValue for a in f['fvar'].axes}; ax['wght'] = w
    if 'opsz' in ax: ax['opsz'] = 24
    f = instancer.instantiateVariableFont(f, ax); o = subset.Options(); o.flavor = 'woff2'; o.layout_features = ['kern', 'liga', 'calt', 'ccmp', 'locl', 'mark']
    s = subset.Subsetter(o); s.populate(unicodes=list(range(0x20, 0x180)) + [0x2013, 0x2014, 0x2018, 0x2019, 0x201c, 0x201d, 0x2022, 0x2026, 0x20ac, 0x2122, 0x2190, 0x2192, 0xb7]); s.subset(f); f.flavor = 'woff2'
    p = os.path.join(A, 'inter-%d.woff2' % w); f.save(p); print(os.path.basename(p), os.path.getsize(p))
