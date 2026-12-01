"""第三步之二：专名表（人名、地名、专有物名）。

种子：data/lexicon/name_seeds.txt（人工编写）。
推定：古人对仗中，专名几乎总与专名相对（贾谊—仲舒、巴峡—巫峡）。某个二字词在律诗中二联里
     与已知专名相对至少两次、且相对的词一半以上是专名，就记为专名，类别随多数；重复三轮。
输出：data/lexicon/names.tsv
用法：python3 tools/03b_names.py <输出根目录> <build目录>
"""
import sys, collections
out, build = sys.argv[1], sys.argv[2]
LEX = f'{out}/data/lexicon'
names = {}
for line in open(f'{LEX}/name_seeds.txt'):
    line = line.strip()
    if not line or line.startswith('#') or '：' not in line: continue
    k, ws = line.split('：', 1)
    for w in ws.split(): names.setdefault(w, collections.Counter())[k] += 100
seed = set(names)
FN = set('不无莫未非勿之乎也矣焉哉兮而且于以与其所亦又已更最皆俱')

by_poem = collections.defaultdict(dict)
for l in list(open(f'{build}/lines7.tsv'))[1:]:
    pid, idx, form, partner, orig, simp = l.rstrip('\n').split('\t')
    if form == 'L': by_poem[('7', pid)][int(idx)] = simp
for l in list(open(f'{build}/lines5.tsv'))[1:]:
    pid, idx, simp = l.rstrip('\n').split('\t')
    by_poem[('5', pid)][int(idx)] = simp
A = collections.defaultdict(collections.Counter)    # 词 -> 对面词计数
for (kind, pid), d in by_poem.items():
    if int(pid) % 50 == 0: continue
    spans = [(0, 2), (2, 4), (4, 6), (5, 7)] if kind == '7' else [(0, 2), (2, 4), (3, 5)]
    for a, b in ((2, 3), (4, 5)):
        if a in d and b in d and len(d[a]) == len(d[b]):
            for p0, p1 in spans:
                x, y = d[a][p0:p1], d[b][p0:p1]
                if x != y:
                    A[x][y] += 1; A[y][x] += 1

added = {}
for rnd in range(3):
    new = {}
    for w, cnt in A.items():
        if w in names or any(c in FN for c in w) or w[0] == w[1]: continue
        tot = sum(cnt.values())
        typ = collections.Counter()
        for v, n in cnt.items():
            if v in names:
                t = names[v].most_common(1)[0][0]
                typ[t] += n
        hit = sum(typ.values())
        if hit >= 2 and hit / tot >= 0.5:
            new[w] = (typ, hit, tot)
    if not new: break
    for w, (typ, hit, tot) in new.items():
        names[w] = collections.Counter({typ.most_common(1)[0][0]: hit})
        added[w] = (typ.most_common(1)[0][0], hit, tot, rnd + 1)
    print('round', rnd + 1, 'added', len(new))

with open(f'{LEX}/names.tsv', 'w') as f:
    f.write('词\t类别\t来源\t与专名相对次数\t相对总次数\n')
    for w in sorted(seed):
        f.write(f'{w}\t{names[w].most_common(1)[0][0]}\t种子\t\t\n')
    for w, (t, hit, tot, r) in sorted(added.items(), key=lambda x: -x[1][1]):
        f.write(f'{w}\t{t}\t推定{r}\t{hit}\t{tot}\n')
print('names', len(seed), '+', len(added))
