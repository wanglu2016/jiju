"""第二步：字调与每句平仄。

字调来自《广韵》（tshet-uinh，MIT）：平声为平，上去入为仄；一字兼有平仄两读记为两读。
简体字的字调取其所有繁体来源字调的并集。
每句平仄：先逐字查表，两读字再用“格律反推”消歧：
  1. 律诗/绝句中，同联上下句第二、四、六字平仄相反；对句第七字为韵脚（平）。
  2. 近体与词的七字句，第二、四、六字平仄交替。
输出：data/lexicon/tones.tsv、build/lines_tone.tsv
用法：python3 tools/02_tones.py <输出根目录> <build目录>
"""
import sys, collections
import opencc
from tshet_uinh import 資料

out, build = sys.argv[1], sys.argv[2]
t2s = opencc.OpenCC('t2s').convert

tone = collections.defaultdict(set)
for d in 資料.iter音韻地位():
    pz = 'P' if d.聲 == '平' else 'Z'
    for r in 資料.query音韻地位(d):
        tone[r.字頭].add(pz)
trad = dict(tone)
for ch, s in trad.items():
    sc = t2s(ch)
    if len(sc) == 1 and sc != ch:
        tone[sc] |= s

def code(s):
    return 'X' if len(s) != 1 else next(iter(s))

with open(f'{out}/data/lexicon/tones.tsv', 'w') as f:
    f.write('字\t调\n')
    for ch in sorted(tone):
        f.write(f'{ch}\t{"".join(sorted(tone[ch]))}\n')

def char_tone(ch, alt):
    if ch in trad: return code(trad[ch])
    if ch in tone: return code(tone[ch])
    if alt in tone: return code(tone[alt])
    return 'X'

OPP = {'P': 'Z', 'Z': 'P'}
rows = [l.rstrip('\n').split('\t') for l in open(f'{build}/lines7.tsv')][1:]
T = []
for pid, idx, form, partner, orig, simp in rows:
    src = simp if form == 'C' else orig
    T.append([char_tone(c, s) for c, s in zip(src, simp)])
unknown_before = sum(t.count('X') for t in T)

# 同一首诗的句子索引
by_poem = collections.defaultdict(dict)
for k, (pid, idx, *_rest) in enumerate(rows):
    by_poem[pid][int(idx)] = k

def alternate(t):
    """第二、四、六字交替（律句）：用已知字推未知字；已知字自相矛盾则不动。"""
    pos = [1, 3, 5]
    known = [(p, t[p]) for p in pos if t[p] != 'X']
    if not known or len(known) == 3: return
    p0, v0 = known[0]
    want = {p: (v0 if (p - p0) % 4 == 0 else OPP[v0]) for p in pos}
    if any(want[p] != v for p, v in known): return
    for p in pos:
        if t[p] == 'X': t[p] = want[p]

for rnd in range(2):
    for k, (pid, idx, form, partner, orig, simp) in enumerate(rows):
        t = T[k]
        if form in 'JLP':
            pk = by_poem[pid].get(int(partner))
            if pk is not None:
                u = T[pk]
                for p in (1, 3, 5):
                    if t[p] == 'X' and u[p] != 'X': t[p] = OPP[u[p]]
            if t[6] == 'X':
                t[6] = 'P' if int(idx) % 2 == 1 else ('Z' if int(idx) > 0 else 'X')
        if form in 'JLPC':
            alternate(t)

with open(f'{build}/lines_tone.tsv', 'w') as f:
    for t in T: f.write(''.join(t) + '\n')
print('chars', len(tone), 'unknown positions before', unknown_before, 'after', sum(t.count('X') for t in T))
