"""第三步：从古人对仗中统计“谁对谁”，推出每字的门类分布，并统计二字词。

对仗样本：七律、五律的颔联与颈联，上下句逐位对齐（同字不计）。
留出：pid % 50 == 0 的诗不参与统计，留作回找测试。
门类：class_seeds.txt 为种子；其余字按“常与哪些门类的字相对”逐轮推定（只做计数与加权平均）。
输出 data/lexicon/：pairs.tsv  marginals.tsv  classes.tsv  class_matrix.tsv  words.tsv
用法：python3 tools/03_stats.py <输出根目录> <build目录>
"""
import sys, collections, math

out, build = sys.argv[1], sys.argv[2]
LEX = f'{out}/data/lexicon'
CLASSES = []
seeds = {}
for line in open(f'{LEX}/class_seeds.txt'):
    line = line.strip()
    if not line or line.startswith('#'): continue
    k, chars = line.split('：', 1)
    CLASSES.append(k)
    for ch in chars:
        seeds.setdefault(ch, set()).add(k)
K = len(CLASSES)
CI = {k: i for i, k in enumerate(CLASSES)}

def holdout(pid): return int(pid) % 50 == 0

rows7 = [l.rstrip('\n').split('\t') for l in open(f'{build}/lines7.tsv')][1:]
# ---- 二字词：常落在一二、三四位（节奏单位内）而很少跨节奏点
H = collections.Counter(); S = collections.Counter()
for pid, idx, form, partner, orig, s in rows7:
    H[s[0:2]] += 1; H[s[2:4]] += 1
    S[s[1:3]] += 1; S[s[3:5]] += 1
for l in list(open(f'{build}/lines5.tsv'))[1:]:
    s = l.rstrip('\n').split('\t')[2]
    H[s[0:2]] += 1
with open(f'{LEX}/words.tsv', 'w') as f:
    f.write('词\t节奏内\t跨节奏\n')
    n = 0
    for w, h in H.most_common():
        if h < 3: break
        if h >= 2 * S[w] or w[0] == w[1]:
            f.write(f'{w}\t{h}\t{S[w]}\n'); n += 1
print('words', n)
WORDS = set(l.split('\t')[0] for l in open(f'{LEX}/words.tsv') if '\t' in l)

# ---- 对齐统计
C = collections.defaultdict(collections.Counter)
CP = collections.defaultdict(collections.Counter)
WP = collections.Counter()   # (字, 位置) -> 对面字计数；五言第 j 字记作七言第 j+2 字
by_poem = collections.defaultdict(dict)
for pid, idx, form, partner, orig, simp in rows7:
    if form == 'L': by_poem[('7', pid)][int(idx)] = simp
for l in list(open(f'{build}/lines5.tsv'))[1:]:
    pid, idx, simp = l.rstrip('\n').split('\t')
    by_poem[('5', pid)][int(idx)] = simp
npairs = 0
for (kind, pid), d in by_poem.items():
    if holdout(pid): continue
    for a, b in ((2, 3), (4, 5)):
        if a in d and b in d and len(d[a]) == len(d[b]):
            npairs += 1
            off = 0 if kind == '7' else 2
            for i, (x, y) in enumerate(zip(d[a], d[b])):
                if x != y:
                    C[x][y] += 1; C[y][x] += 1
                    CP[(x, i + off)][y] += 1; CP[(y, i + off)][x] += 1
            ua, ub = d[a], d[b]
            spans = [(0, 2), (2, 4), (4, 6), (5, 7)] if kind == '7' else [(0, 2), (2, 4), (3, 5)]
            for p0, p1 in spans:
                wa, wb = ua[p0:p1], ub[p0:p1]
                if wa != wb and wa in WORDS and wb in WORDS:
                    WP[(wa, wb) if wa < wb else (wb, wa)] += 1
marg = {a: sum(c.values()) for a, c in C.items()}
total = sum(marg.values())
print('aligned couplets', npairs, 'chars', len(C), 'total', total)

# ---- 门类推定
dist = {}
for ch, ks in seeds.items():
    v = [0.0] * K
    for k in ks: v[CI[k]] = 1 / len(ks)
    dist[ch] = v
seed_dist = {ch: list(v) for ch, v in dist.items()}
for rnd in range(8):
    new = {}
    for a, cnt in C.items():
        if marg[a] < 3 and a not in seeds: continue
        e = [0.0] * K
        for b, n in cnt.items():
            vb = dist.get(b)
            if vb:
                for i in range(K): e[i] += n * vb[i]
        s = sum(e)
        if a in seeds:
            prior = seed_dist[a]
            if s > 0:
                e = [e[i] / s if prior[i] > 0 else 0 for i in range(K)]
                e = [0.9 * e[i] + 0.1 * prior[i] for i in range(K)]
            else:
                e = prior
        else:
            if s == 0: continue
            e = [x / s for x in e]
        z = sum(e)
        new[a] = [x / z for x in e]
    for ch in seeds:
        if ch not in new: new[ch] = seed_dist[ch]
    dist = new

# ---- 门类相容矩阵（提升度）
M = [[0.0] * K for _ in range(K)]
for a, cnt in C.items():
    va = dist.get(a)
    if not va: continue
    for b, n in cnt.items():
        vb = dist.get(b)
        if not vb: continue
        for i in range(K):
            if va[i] < 0.02: continue
            for j in range(K):
                M[i][j] += n * va[i] * vb[j]
row = [sum(r) for r in M]; tot = sum(row)
lift = [[(M[i][j] * tot / (row[i] * row[j])) if row[i] and row[j] else 0 for j in range(K)] for i in range(K)]

with open(f'{LEX}/class_matrix.tsv', 'w') as f:
    f.write('门类\t' + '\t'.join(CLASSES) + '\n')
    for i in range(K):
        f.write(CLASSES[i] + '\t' + '\t'.join(f'{x:.3f}' for x in lift[i]) + '\n')
with open(f'{LEX}/classes.tsv', 'w') as f:
    f.write('字\t对齐次数\t种子\t门类分布\n')
    for ch in sorted(dist, key=lambda c: -marg.get(c, 0)):
        v = dist[ch]
        top = sorted(range(K), key=lambda i: -v[i])
        desc = ' '.join(f'{CLASSES[i]}{v[i]:.2f}' for i in top if v[i] >= 0.05)
        f.write(f'{ch}\t{marg.get(ch, 0)}\t{"".join(sorted(seeds.get(ch, [])))}\t{desc}\n')
# ---- 分位门类：同一字在不同位置常有不同词性（如“原”在第五字多作副词）
npos = 0
with open(f'{LEX}/classes_pos.tsv', 'w') as f:
    f.write('字\t位\t次数\t门类分布\n')
    for (ch, pos), cnt in sorted(CP.items(), key=lambda x: (-sum(x[1].values()))):
        n = sum(cnt.values())
        g = dist.get(ch)
        if n < 8 or not g: continue
        e = [0.0] * K
        for b, m in cnt.items():
            vb = dist.get(b)
            if vb:
                for i in range(K): e[i] += m * vb[i]
        z = sum(e)
        if not z: continue
        e = [x / z for x in e]
        if ch in seeds:   # 种子字只在其种子门类之间重新分配
            pr = seed_dist[ch]
            e2 = [e[i] if pr[i] > 0 else 0 for i in range(K)]
            if sum(e2) > 0.2: e = e2
        mix = [(n * e[i] + 5 * g[i]) / (n + 5) for i in range(K)]
        zz = sum(mix); mix = [x / zz for x in mix]
        if sum(abs(mix[i] - g[i]) for i in range(K)) < 0.3: continue
        top = sorted(range(K), key=lambda i: -mix[i])
        f.write(f'{ch}\t{pos}\t{n}\t' + ' '.join(f'{CLASSES[i]}{mix[i]:.2f}' for i in top if mix[i] >= 0.05) + '\n')
        npos += 1
print('positional overrides', npos)
with open(f'{LEX}/pairs.tsv', 'w') as f:
    f.write('甲\t乙\t次数\n')
    n = 0
    for a in sorted(C):
        for b, c in C[a].items():
            if a < b and c >= 2:
                f.write(f'{a}\t{b}\t{c}\n'); n += 1
print('pairs>=2', n)
with open(f'{LEX}/marginals.tsv', 'w') as f:
    f.write('字\t对齐次数\n')
    for a in sorted(marg, key=lambda c: -marg[c]): f.write(f'{a}\t{marg[a]}\n')


with open(f'{LEX}/word_pairs.tsv', 'w') as f:
    f.write('甲\t乙\t次数\n')
    n = 0
    for (a, b), c in WP.most_common():
        if c < 2: break
        f.write(f'{a}\t{b}\t{c}\n'); n += 1
print('word pairs>=2', n)
