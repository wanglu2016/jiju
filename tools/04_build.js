/* 第四步：生成网页用的数据（assets/db/）。
 * 用 assets/engine.js 分析每一句（律句型、节奏），按第二、四、六、七字平仄分片，
 * 网页查询时只需加载与之相对的那一片。
 * 用法：node tools/04_build.js <仓库根目录> <build目录>
 */
'use strict';
const fs = require('fs');
const path = require('path');
const [root, build] = process.argv.slice(2);
const J = require(path.join(root, 'assets/engine.js'));
const LEX = path.join(root, 'data/lexicon');
const OUT = path.join(root, 'assets/db');
const read = f => fs.readFileSync(f, 'utf8').split('\n').filter(Boolean);
const bmp = s => !/[\ud800-\udfff]/.test(s);

// ---------- 词典
const mrows = read(path.join(LEX, 'class_matrix.tsv')).map(l => l.split('\t'));
const classes = mrows[0].slice(1);
const K = classes.length;
const M = [];
mrows.slice(1).forEach(r => r.slice(1).forEach(x => M.push(+(+x).toFixed(2))));
const ci = {}; classes.forEach((c, i) => { ci[c] = i; });

const tone = new Map();
read(path.join(LEX, 'tones.tsv')).slice(1).forEach(l => { const [c, t] = l.split('\t'); tone.set(c, t.length === 1 ? t : 'X'); });
const marg = new Map();
read(path.join(LEX, 'marginals.tsv')).slice(1).forEach(l => { const [c, n] = l.split('\t'); marg.set(c, +n); });
const total = [...marg.values()].reduce((a, b) => a + b, 0);
const dist = new Map();
read(path.join(LEX, 'classes.tsv')).slice(1).forEach(l => {
  const [c, , , desc] = l.split('\t');
  if (!desc) return;
  const parts = desc.split(' ').map(x => { const m = x.match(/^(\D+)([\d.]+)$/); return [ci[m[1]], +m[2]]; });
  const z = parts.reduce((a, p) => a + p[1], 0);
  dist.set(c, parts.map(([i, p]) => `${i}:${(p / z).toFixed(2)}`).join(','));
});

const posd = read(path.join(LEX, 'classes_pos.tsv')).slice(1).map(l => {
  const [c, pos, , desc] = l.split('\t');
  if (!bmp(c)) return '';
  const parts = desc.split(' ').map(x => { const m = x.match(/^(\D+)([\d.]+)$/); return [ci[m[1]], +m[2]]; });
  const z = parts.reduce((a, p) => a + p[1], 0);
  return `${c}${pos}\t` + parts.map(([i, p]) => `${i}:${(p / z).toFixed(2)}`).join(',');
}).filter(Boolean);
const rows = read(path.join(build, 'lines7.tsv')).slice(1).map(l => l.split('\t'));
const tones = read(path.join(build, 'lines_tone.tsv'));
const corpusChars = new Set();
rows.forEach(r => { for (const ch of r[5]) corpusChars.add(ch); });
const charLines = [];
const charSet = new Set([...corpusChars, ...dist.keys()]);
for (const ch of charSet) {
  if (!bmp(ch)) continue;
  charLines.push(`${ch}\t${tone.get(ch) || 'X'}\t${marg.get(ch) || ''}\t${dist.get(ch) || ''}`);
}
const pairLines = read(path.join(LEX, 'pairs.tsv')).slice(1).map(l => l.split('\t'))
  .filter(([a, b]) => bmp(a + b)).map(([a, b, n]) => (a < b ? a + b : b + a) + '\t' + n);
const wordLines = read(path.join(LEX, 'words.tsv')).slice(1).map(l => l.split('\t'))
  .filter(([w]) => bmp(w) && w.length === 2).map(([w, h]) => w + '\t' + h);
const wpLines = read(path.join(LEX, 'word_pairs.tsv')).slice(1).map(l => l.split('\t'))
  .filter(([a, b]) => bmp(a + b) && a.length === 2 && b.length === 2).map(([a, b, n]) => (a < b ? a + b : b + a) + '\t' + n);
const nameLines = read(path.join(LEX, 'names.tsv')).slice(1).map(l => l.split('\t'))
  .filter(([w]) => bmp(w) && w.length === 2).map(([w, t]) => w + '\t' + t[0]);
const t2sLines = read(path.join(build, 't2s.tsv')).map(l => l.replace('\t', '')).filter(bmp);
const lex = { classes, M, total, posd: posd.join('\n'), chars: charLines.join('\n'), pairs: pairLines.join('\n'), words: wordLines.join('\n'), wpairs: wpLines.join('\n'), names: nameLines.join('\n'), t2s: t2sLines.join('\n') };
fs.mkdirSync(path.join(OUT, 'shard'), { recursive: true });
fs.mkdirSync(path.join(OUT, 'meta'), { recursive: true });
fs.writeFileSync(path.join(OUT, 'lex.js'), 'JIJU_DB.lex(' + JSON.stringify(lex) + ');\n');
J.init(lex);

// ---------- 诗的元数据
const meta = [];   // pid -> [dynKind, author, title]
for (const f of fs.readdirSync(path.join(root, 'data/corpus')).filter(f => f.startsWith('poems_')).sort()) {
  read(path.join(root, 'data/corpus', f)).slice(1).forEach(l => {
    const [id, dyn, kind, author, title] = l.split('\t');
    meta[+id] = [dyn + kind, author, title];
  });
}
const authors = []; const aidx = new Map();
const authorId = a => { if (!aidx.has(a)) { aidx.set(a, authors.length); authors.push(a); } return aidx.get(a); };
const CHUNK = 5000;
for (let k = 0; k * CHUNK < meta.length; k++) {
  const lines = [];
  for (let pid = k * CHUNK; pid < Math.min(meta.length, (k + 1) * CHUNK); pid++) {
    const m = meta[pid] || ['', '', ''];
    lines.push(`${authorId(m[1]).toString(36)}\t${m[2]}\t${m[0]}`);
  }
  fs.writeFileSync(path.join(OUT, 'meta', `m${k}.js`), `JIJU_DB.meta(${k},${JSON.stringify(lines.join('\n'))});\n`);
}
fs.writeFileSync(path.join(OUT, 'authors.js'), `JIJU_DB.authors(${JSON.stringify(authors.join('\n'))});\n`);

// ---------- 句子
const anth = new Set(read(path.join(build, 'anthology.txt')));
const famous = new Set(read(path.join(build, 'famous_authors.txt')));
const isFamous = a => famous.has(a) || famous.has(J.toSimp(a));
const groups = new Map();
rows.forEach((r, i) => {
  const simp = r[5];
  if (!bmp(simp)) return;
  if (!groups.has(simp)) groups.set(simp, []);
  groups.get(simp).push(i);
});
const rank = i => { const dk = meta[+rows[i][0]][0]; return dk === '唐诗' ? 0 : dk === '宋诗' ? 1 : 2; };
const shards = new Map();
const stat = { lines: 0, tang: 0, songshi: 0, songci: 0 };
for (const [simp, idxs] of groups) {
  idxs.sort((a, b) => rank(a) - rank(b) || (+rows[a][0]) - (+rows[b][0]));
  const pi = idxs[0];
  const t = tones[pi].split('');
  for (const j of idxs.slice(1)) { const u = tones[j]; for (let p = 0; p < 7; p++) if (t[p] === 'X' && u[p] !== 'X') t[p] = u[p]; }
  const ts = t.join('');
  const pids = [...new Set(idxs.map(i => +rows[i][0]))];
  const subset = ['tang', 'songshi', 'songci'][rank(pi)];
  const fame = Math.min(3, (anth.has(simp) ? 2 : 0) + (pids.length >= 2 ? 1 : 0));
  const orig = rows[pi][4];
  let diff = '';
  for (let p = 0; p < 7; p++) if (orig[p] !== simp[p]) diff += p + orig[p];
  const a = J.analyze(simp, ts);
  const flags = J.flags(a) | (fame << 11) | ((isFamous(meta[pids[0]][1]) ? 1 : 0) << 13);
  const author = authorId(meta[pids[0]][1]);
  const rec = [simp, diff, ts, flags.toString(36), author.toString(36), pids.map(x => x.toString(36)).join(',')].join('\t');
  for (const sig of J.sigs(ts)) {
    const key = subset + '_' + sig;
    if (!shards.has(key)) shards.set(key, []);
    shards.get(key).push(rec);
  }
  stat.lines++; stat[subset]++;
}
const manifest = {};
for (const [key, recs] of shards) {
  const body = recs.join('\n');
  fs.writeFileSync(path.join(OUT, 'shard', key + '.js'), `JIJU_DB.shard(${JSON.stringify(key)},${JSON.stringify(body)});\n`);
  manifest[key] = { n: recs.length, kb: Math.round(Buffer.byteLength(body) / 1024) };
}
fs.writeFileSync(path.join(OUT, 'authors.js'), `JIJU_DB.authors(${JSON.stringify(authors.join('\n'))});\n`);
fs.writeFileSync(path.join(OUT, 'manifest.js'), `JIJU_DB.manifest(${JSON.stringify({ shards: manifest, chunk: CHUNK, stat })});\n`);
console.log(stat, 'shards', shards.size);
