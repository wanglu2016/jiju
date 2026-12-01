"""第一步：从 chinese-poetry 读入唐诗、宋诗、宋词，整理成语料表。

输入：chinese-poetry 仓库目录（含 全唐诗/ 与 宋词/）
输出：
  data/corpus/poems_*.tsv   每首诗一行：id 朝代 体 作者 题 正文（原文，保留标点）
  build/lines7.tsv          每个七言句一行（供后续步骤使用）
  build/lines5.tsv          五律的句子（只用于统计对仗）
用法：python3 tools/01_corpus.py <chinese-poetry 目录> <输出根目录> [build目录]
"""
import json, glob, re, sys, os
import opencc

src, out = sys.argv[1], sys.argv[2]
build = sys.argv[3] if len(sys.argv) > 3 else f'{out}/build'
t2s = opencc.OpenCC('t2s').convert
HAN = re.compile(r'^[㐀-䶿一-鿿豈-﫿\U00020000-\U0003134f]+$')
NOTE = re.compile(r'[（(【\[〔{].*?[）)】\]〕}]')
SPLIT = re.compile(r'[，。？！；：、,.?!;:\s「」『』“”‘’《》〈〉—…·]+')

def clean(s):
    return NOTE.sub('', s).replace('　', '')

def segments(text):
    return [s for s in SPLIT.split(clean(text)) if s]

poems = []   # (dyn, kind, author, title, text)
for f in sorted(glob.glob(f'{src}/全唐诗/poet.tang.*.json'), key=lambda x: int(x.split('.')[-2])):
    for p in json.load(open(f)):
        poems.append(('唐', '诗', p.get('author', ''), p.get('title', ''), '\n'.join(p['paragraphs'])))
for f in sorted(glob.glob(f'{src}/全唐诗/poet.song.*.json'), key=lambda x: int(x.split('.')[-2])):
    for p in json.load(open(f)):
        poems.append(('宋', '诗', p.get('author', ''), p.get('title', ''), '\n'.join(p['paragraphs'])))
for f in sorted([g for g in glob.glob(f'{src}/宋词/ci.song.*.json') if re.match(r'.*ci\.song\.\d+\.json$', g)], key=lambda x: int(x.split('.')[-2])):
    for p in json.load(open(f)):
        poems.append(('宋', '词', p.get('author', ''), p.get('rhythmic', ''), '\n'.join(p['paragraphs'])))

os.makedirs(f'{out}/data/corpus', exist_ok=True)
os.makedirs(build, exist_ok=True)
def tsv(s):
    return s.replace('\t', ' ').replace('\r', '')

files = {}
def poem_file(dyn, kind, pid):
    if dyn == '唐': name = 'poems_tang.tsv'
    elif kind == '词': name = 'poems_songci.tsv'
    else: name = f'poems_songshi_{pid // 100000}.tsv'
    if name not in files:
        files[name] = open(f'{out}/data/corpus/{name}', 'w')
        files[name].write('id\t朝代\t体\t作者\t题\t正文\n')
    return files[name]

L7 = open(f'{build}/lines7.tsv', 'w')
L5 = open(f'{build}/lines5.tsv', 'w')
L7.write('pid\tidx\tform\tpartner\torig\tsimp\n')
L5.write('pid\tidx\tsimp\n')
n7 = 0
for pid, (dyn, kind, author, title, text) in enumerate(poems):
    poem_file(dyn, kind, pid).write(f'{pid}\t{dyn}\t{kind}\t{tsv(author)}\t{tsv(title)}\t{tsv(text).replace(chr(10), "|")}\n')
    segs = segments(text)
    lens = [len(s) for s in segs]
    if kind == '词': form = 'C'
    elif segs and all(l == 7 for l in lens):
        form = 'J' if len(segs) == 4 else 'L' if len(segs) == 8 else 'P' if len(segs) % 2 == 0 else 'G'
    else: form = 'G'
    if segs and all(l == 5 for l in lens) and len(segs) == 8 and kind == '诗':
        for i, s in enumerate(segs):
            if HAN.match(s): L5.write(f'{pid}\t{i}\t{t2s(s)}\n')
    for i, s in enumerate(segs):
        if len(s) != 7 or not HAN.match(s): continue
        partner = -1
        if form in 'JLP':
            partner = i + 1 if i % 2 == 0 else i - 1
        L7.write(f'{pid}\t{i}\t{form}\t{partner}\t{s}\t{t2s(s)}\n')
        n7 += 1
for f in files.values(): f.close()
print('poems', len(poems), 'lines7', n7)
