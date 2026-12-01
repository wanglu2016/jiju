"""辅助数据：名句表（唐诗三百首、千家诗、宋词三百首中的七言句）与繁→简字表。
用法：python3 tools/01b_aux.py <chinese-poetry 目录> <build目录>
"""
import json, re, sys
import opencc
src, build = sys.argv[1], sys.argv[2]
t2s = opencc.OpenCC('t2s').convert
SPLIT = re.compile(r'[，。？！；：、,.?!;:\s「」『』“”‘’《》〈〉—…·（）()]+')
lines = set()
authors = set()
def auth(a):
    a = re.sub(r'^[（(].*?[）)]', '', a or '').strip()
    if a: authors.add(a); authors.add(t2s(a))
def take(paras):
    flat = []
    for x in paras:
        if isinstance(x, str): flat.append(x)
        else: take(x.get('paragraphs', []))
    for s in SPLIT.split(''.join(flat)):
        if len(s) == 7: lines.add(t2s(s))
for p in json.load(open(f'{src}/全唐诗/唐诗三百首.json')): take(p['paragraphs']); auth(p.get('author'))
for p in json.load(open(f'{src}/宋词/宋词三百首.json')): take(p['paragraphs']); auth(p.get('author'))
q = json.load(open(f'{src}/蒙学/qianjiashi.json'))
for sec in q['content']:
    for p in sec['content']: take(p['paragraphs']); auth(p.get('author'))
open(f'{build}/anthology.txt', 'w').write('\n'.join(sorted(lines)) + '\n')
open(f'{build}/famous_authors.txt', 'w').write('\n'.join(sorted(authors)) + '\n')
chars = set()
for l in list(open(f'{build}/lines7.tsv'))[1:]:
    chars.update(l.rstrip('\n').split('\t')[4])
with open(f'{build}/t2s.tsv', 'w') as f:
    for c in sorted(chars):
        s = t2s(c)
        if len(s) == 1 and s != c: f.write(f'{c}\t{s}\n')
print('anthology lines', len(lines))
