"""Builds ../operator.js: the rigged, clothed operator used by scene.js.

Source data: the CC0 MakeHuman assets in the npm package ara3d-data 1.4.0.
Usage: python3 build_operator.py <path to ara3d-data/assets>      (needs numpy, Pillow)
"""
import base64, gzip, io, json, struct, sys, pathlib
import numpy as np
from PIL import Image, ImageDraw, ImageFilter

A = pathlib.Path(sys.argv[1]); HEIGHT = 1.80

def pack(f):
    d = gzip.decompress((A / f).read_bytes()); n = struct.unpack('<I', d[4:8])[0]
    h = json.loads(d[8:8 + n]); t = dict(Uint32Array='<u4', Float32Array='<f4', Uint8Array='u1', Uint16Array='<u2')
    return h['meta'], {a['name']: np.frombuffer(d, t[a['type']], a['length'], 8 + n + a['offset']) for a in h['arrays']}

# ---- body shape ----
bm, ba = pack('base.pack'); tm, ta = pack('targets.pack')
P = ba['positions'].reshape(-1, 3).astype(float).copy()
def morph(name, k):
    off, cnt, s = tm['targets'][name]; ix = np.cumsum(ta['idx'][off:off + cnt].astype(int)) & 0xffff  # indices and values are delta-coded
    for a, c in enumerate('xyz'):
        v = ta[c + 'lo'][off:off + cnt].astype(int) | ta[c + 'hi'][off:off + cnt].astype(int) << 8
        P[ix, a] += k * s * np.cumsum(v).astype(np.uint16).astype(np.int16)
FACE = [('head/head-age-incr', .2), ('macrodetails/height/male-young-averagemuscle-averageweight-maxheight', .15)]
for name, k in [('macrodetails/caucasian-male-young', .5), ('macrodetails/caucasian-male-old', .5),
                ('macrodetails/universal-male-young-averagemuscle-averageweight', .3), ('macrodetails/universal-male-young-maxmuscle-averageweight', .25),
                ('macrodetails/universal-male-old-averagemuscle-averageweight', .45),
                *FACE]:
    morph(name, k)

# ---- skeleton: 163 bones reduced to the ones the scene poses ----
def short(b):
    s = b[-2:] if b[-2:] in ('.L', '.R') else ''; n = b[:-2] if s else b
    if n in ('root', 'spine05', 'pelvis'): return 'pelvis'
    if n in ('spine04', 'spine03'): return 'spine'
    if n in ('spine02', 'spine01', 'breast'): return 'chest'
    if n.startswith('neck'): return 'neck'
    if n in ('clavicle', 'shoulder01'): return 'clavicle' + s
    for a, z in (('upperarm', 'upperarm'), ('upperleg', 'thigh'), ('lowerleg', 'shin'), ('toe', 'toe')):
        if n.startswith(a): return z + s
    if n == 'lowerarm01': return 'forearm' + s
    if n == 'lowerarm02': return 'twist' + s
    if n == 'wrist' or n.startswith('metacarpal'): return 'hand' + s
    if n == 'foot' or n.startswith('finger'): return n + s
    return 'head'
PAR = dict(pelvis=None, spine='pelvis', chest='spine', neck='chest', head='neck')
SRC = dict(pelvis='spine05', spine='spine04', chest='spine02', neck='neck01', head='head')
for s in ('.L', '.R'):
    for c, p, h in (('clavicle', 'chest', 'clavicle'), ('upperarm', 'clavicle' + s, 'upperarm01'), ('forearm', 'upperarm' + s, 'lowerarm01'), ('twist', 'forearm' + s, 'lowerarm02'),
                    ('hand', 'twist' + s, 'wrist'), ('thigh', 'pelvis', 'upperleg01'), ('shin', 'thigh' + s, 'lowerleg01'), ('foot', 'shin' + s, 'foot'), ('toe', 'foot' + s, 'toe1-1')):
        PAR[c + s] = p; SRC[c + s] = h + s
    for f in '12345':
        for k in '123':
            PAR[f'finger{f}-{k}{s}'] = 'hand' + s if k == '1' else f'finger{f}-{int(k) - 1}{s}'; SRC[f'finger{f}-{k}{s}'] = f'finger{f}-{k}{s}'
names = list(PAR); ids = {n: i for i, n in enumerate(names)}
bones = {b['name']: b for b in bm['bones']}
joint = lambda n: P[bm['joints'][n]].mean(0)
W = np.zeros((len(P), len(names)))
remap = np.array([ids[short(b['name'])] for b in bm['bones']])
np.add.at(W, (np.repeat(np.arange(len(P)), np.diff(ba['wOff'].astype(int))), remap[ba['wBone']]), ba['wVal'])

F = ba['faceVerts'].reshape(-1, 4); used = np.unique(F)
S = HEIGHT / np.ptp(P[used, 1]); floor = P[used, 1].min()
world = lambda p: (p - [0, floor, 0]) * S

# ---- parts ----
def tris(F, U, sizes=None):
    out = []
    for i, (f, u) in enumerate(zip(F, U)):
        n = sizes[i] if sizes is not None else 4
        out.append([(f[0], u[0]), (f[1], u[1]), (f[2], u[2])])
        if n == 4 and f[3] != f[0]: out.append([(f[0], u[0]), (f[2], u[2]), (f[3], u[3])])
    return np.array(out)
def normals(p, t):
    n = np.zeros_like(p); a, b, c = (p[t[:, i, 0]] for i in range(3)); fn = np.cross(b - a, c - a)
    for i in range(3): np.add.at(n, t[:, i, 0], fn)
    return n / np.maximum(np.linalg.norm(n, axis=1, keepdims=True), 1e-12)
def fit(f):
    m, a = pack(f); r = a['refs'].reshape(-1, 3); w = a['weights'].reshape(-1, 3)
    sc = np.array([abs(P[s[0], i] - P[s[1], i]) / s[2] if s else 1 for i, s in enumerate(m['scale'])])
    p = (P[r] * w[..., None]).sum(1) + a['offsets'].reshape(-1, 3) * sc
    t = tris(a['faceVerts'].reshape(-1, 4), a['faceUVs'].reshape(-1, 4), a['faceSizes'])
    return world(p), (W[r] * w[..., None]).sum(1), t, a['uvs'].reshape(-1, 2), a['deleteVerts']
parts = {}
def part(name, p, w, t, uv, n=None):
    n = normals(p, t) if n is None else n
    key, inv = np.unique(t.reshape(-1, 2), axis=0, return_inverse=True); v = key[:, 0]
    w = np.maximum(w[v], 0); top = np.argsort(-w, 1)[:, :4]; ww = np.take_along_axis(w, top, 1); ww /= ww.sum(1, keepdims=True)
    q = np.round(ww * 255).astype(int); q[:, 0] += 255 - q.sum(1)
    b = lambda a, d: base64.b64encode(np.ascontiguousarray(a).astype(d).tobytes()).decode()
    parts[name] = dict(p=b(np.round(p[v] * 10000), '<i2'), n=b(np.round(n[v] * 127), 'i1'), u=b(np.clip(uv[key[:, 1]], 0, 1) * 65535, '<u2'),
                       j=b(top, 'u1'), w=b(q, 'u1'), i=b(inv.reshape(-1), '<u2'))
    print(name, len(v), 'verts', len(t), 'tris')

op, ow, ot, ouv, od = fit('proxies/outfit_male_casualsuit04.pack')
sp, sw, st, suv, sd = fit('proxies/shoes_shoes%s.pack' % '04')
hidden = np.zeros(len(P), bool); hidden[od] = hidden[sd] = True
bt = tris(F, ba['faceUVs'].reshape(-1, 4)); body = world(P); bn = normals(body, bt)
part('skin', body, W, bt[~hidden[bt[..., 0]].all(1)], ba['uvs'].reshape(-1, 2), bn)
part('clothes', op, ow, ot, ouv); part('shoes', sp, sw, st, suv)
for name, f in (('eyes', 'eyes_low-poly'), ('brows', 'eyebrows_eyebrow001'), ('lashes', 'eyelashes_eyelashes01'), ('hair', 'hair_short02')):
    p, w, t, uv, _ = fit(f'proxies/{f}.pack'); part(name, p, w, t, uv)

# ---- hi-vis vest: the torso panels of the T-shirt, puffed out, with a flat front/back projection ----
c = ouv[ot[..., 1]].mean(1); panel = (c[:, 0] < .7) & (1 - c[:, 1] < .4)
vt = ot[panel].copy(); on = normals(op, ot); vp = op + on * .012
front = c[panel][:, 0] > .37
if op[vt[front][:, :, 0]].mean((0, 1))[2] < op[vt[~front][:, :, 0]].mean((0, 1))[2]: front = ~front
Y0, Y1, XW = .92, 1.60, .34
vuv = np.concatenate([np.stack([(vp[:, 0] / XW + 1) / 4 + o, (vp[:, 1] - Y0) / (Y1 - Y0)], 1) for o in (0, .5)])
vt[..., 1] = vt[..., 0] + np.where(front, 0, len(vp))[:, None]
print('vest y', vp[vt[..., 0]][..., 1].min(), vp[vt[..., 0]][..., 1].max(), 'x', np.abs(vp[vt[..., 0]][..., 0]).max())
part('vest', vp, ow, vt, vuv)

# ---- textures ----
def uri(im, fmt, **k):
    b = io.BytesIO(); im.save(b, fmt, **k); return f'data:image/{fmt.lower()};base64,' + base64.b64encode(b.getvalue()).decode()
tex = lambda f, s: Image.open(A / 'textures' / f).resize((s, s), Image.LANCZOS)
g = np.asarray(tex('outfit_male_casualsuit04_solid.jpg', 1024).convert('L')).astype(float)
row = np.arange(1024)[:, None] < 1024 * .4
def dye(mask, col, contrast):
    m = np.median(g[mask & (g > 40)]); return np.clip(1 + (g / m - 1) * contrast, .3, 1.8)[..., None] * np.array(col)
full = np.broadcast_to(row, g.shape)
cl = np.where(full[..., None], dye(full, (38, 42, 47), 1.2), dye(~full, (44, 52, 66), 1.1))
clothes = Image.fromarray(np.clip(cl, 0, 255).astype('u1'))

W2, H2 = 1024, 1024; vest = Image.new('RGB', (W2, H2), (222, 240, 40)); d = ImageDraw.Draw(vest); alpha = Image.new('L', (W2, H2), 255); da = ImageDraw.Draw(alpha)
yy = lambda y: H2 * (1 - (y - Y0) / (Y1 - Y0)); xx = lambda x, back: W2 * ((x / XW + 1) / 4 + (.5 if back else 0))
rng = np.random.default_rng(1)
for y in (1.08, 1.21):
    d.rectangle([0, yy(y + .032), W2, yy(y - .032)], fill=(236, 226, 60)); d.rectangle([0, yy(y + .025), W2, yy(y - .025)], fill=(205, 210, 212))
for b in (0, 1):
    for s in (-1, 1): d.rectangle(sorted([xx(s * .115 - .025, b), xx(s * .115 + .025, b)])[:1] + [0] + sorted([xx(s * .115 - .025, b), xx(s * .115 + .025, b)])[1:] + [yy(1.235)], fill=(205, 210, 212))
d.rectangle([xx(-.006, 0), 0, xx(.006, 0), H2], fill=(60, 64, 60))
for s in (-1, 1): d.rectangle(sorted([xx(s * .06, 0), xx(s * .15, 0)])[:1] + [yy(1.05)] + sorted([xx(s * .06, 0), xx(s * .15, 0)])[1:] + [yy(1.045)], fill=(170, 186, 24))
da.polygon([(xx(-.10, 0), 0), (xx(-.085, 0), yy(1.50)), (xx(0, 0), yy(1.32)), (xx(.085, 0), yy(1.50)), (xx(.10, 0), 0)], fill=0)
da.polygon([(xx(-.095, 1), 0), (xx(-.08, 1), yy(1.505)), (xx(0, 1), yy(1.485)), (xx(.08, 1), yy(1.505)), (xx(.095, 1), 0)], fill=0)
vest.putalpha(alpha)

# stubble: jaw and upper-lip skin, minus the lips themselves
skin = tex('skin_middleage_caucasian_male.jpg', 1024).convert('RGB'); m = Image.new('L', skin.size); dm = ImageDraw.Draw(m)
face = np.array([b['name'] == 'jaw' or b['name'].startswith('oris') for b in bm['bones']])
jw = np.zeros(len(P)); np.add.at(jw, np.repeat(np.arange(len(P)), np.diff(ba['wOff'].astype(int))), face[ba['wBone']] * ba['wVal'])
bu = ba['uvs'].reshape(-1, 2)
for t in bt:
    k = jw[t[:, 0]].mean()
    if k > .05 and body[t[:, 0], 2].mean() > .02: dm.polygon([(u * 1024, (1 - v) * 1024) for u, v in bu[t[:, 1]]], fill=int(255 * min(1, k * 1.4)))
a = np.asarray(skin).astype(float); red = np.clip((a[..., 0] - a[..., 1] - 62) / 25, 0, 1)
k = np.asarray(m.filter(ImageFilter.GaussianBlur(9))) / 255 * (1 - red) * (.34 + .3 * rng.random(m.size))
skin = Image.fromarray((a * (1 - k[..., None]) + np.array([74, 60, 54]) * k[..., None]).astype('u1'))
shoes = tex('outfit_shoes04.jpg', 512).convert('RGB'); ImageDraw.Draw(shoes).rectangle([424, 0, 512, 140], fill=(22, 22, 24))  # dark socks

out = dict(height=HEIGHT, bones=[dict(name=n, parent=PAR[n], head=[round(float(x), 4) for x in world(joint(bones[SRC[n]]['head']))]) for n in names], parts=parts,
    tex=dict(skin=uri(skin, 'JPEG', quality=88), clothes=uri(clothes, 'JPEG', quality=85),
             folds=uri(tex('outfit_male_casualsuit04_normal.jpg', 1024).convert('RGB'), 'JPEG', quality=85), shoes=uri(shoes, 'JPEG', quality=85),
             eyes=uri(tex('eyes_brown.png', 256), 'PNG'), brows=uri(tex('eyebrows_eyebrow001.png', 256), 'PNG'), lashes=uri(tex('eyelashes_eyelashes01.png', 256), 'PNG'),
             hair=uri(tex('hair_short02.png', 512), 'PNG'), vest=uri(vest, 'PNG')))
f = pathlib.Path(__file__).parent.parent / 'operator.js'
f.write_text('// Generated by tools/build_operator.py from CC0 MakeHuman data. Do not edit.\nwindow.OPERATOR = ' + json.dumps(out) + ';\n')
print('operator.js', f.stat().st_size // 1024, 'KB')
