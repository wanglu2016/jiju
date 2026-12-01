#!/usr/bin/env node
/* 命令行版集句机（读取 assets/db 的全部数据）
 * 用法：node tools/jiju.js 神女生涯原是梦 [--严] [--集唐] [--不同作者] [--查句] [--n 20]
 */
'use strict';
const fs = require('fs'), path = require('path'), vm = require('vm');
const ROOT = path.join(__dirname, '..');
const J = require(path.join(ROOT, 'assets/engine.js'));
const DB = { shards: {}, metas: {}, authors: [] };
const ctx = { JIJU_DB: {
  lex: x => J.init(x), shard: (k, s) => { DB.shards[k] = s.split('\n'); }, meta: (k, s) => { DB.metas[k] = s.split('\n'); },
  authors: s => { DB.authors = s.split('\n'); }, manifest: m => { DB.manifest = m; } } };
vm.createContext(ctx);
const load = f => vm.runInContext(fs.readFileSync(path.join(ROOT, 'assets/db', f), 'utf8'), ctx);
load('lex.js'); load('authors.js'); load('manifest.js');
const shard = k => { if (!DB.shards[k]) { if (!fs.existsSync(path.join(ROOT, 'assets/db/shard', k + '.js'))) return []; load('shard/' + k + '.js'); } return DB.shards[k]; };
const meta = pid => { const k = Math.floor(pid / DB.manifest.chunk); if (!DB.metas[k]) load('meta/m' + k + '.js'); const [a, title, dk] = DB.metas[k][pid % DB.manifest.chunk].split('\t'); return { author: DB.authors[parseInt(a, 36)], title, dk }; };

function search(input, opts) {
  const subsets = opts.tangOnly ? ['tang'] : ['tang', 'songci', 'songshi'];
  const top = opts.n || 20;
  if (opts.mode === 'find' || !J.isPlainLine(input)) {
    const pat = J.parsePattern(input);
    if (opts.mode === 'find') {
      const q = J.patternQuery(pat); const out = [];
      for (const sub of subsets) for (const sig of J.sigs(q.t)) J.rankLines(q, shard(sub + '_' + sig), sub, Object.assign({ pattern: pat }, opts), out, top);
      return { q, out: J.finish(out, top) };
    }
    const q = J.patternQuery(pat);
    return pairSearch(q, subsets, opts, top);
  }
  const simp = J.toSimp(input.trim());
  let q = null;
  const own = J.sigs(J.alternate(J.charTones(simp)));
  for (const sub of ['tang', 'songci', 'songshi']) {
    for (const sig of own) { const r = J.findLine(simp, shard(sub + '_' + sig), sub); if (r) { q = J.queryFromRecord(r); break; } }
    if (q) break;
  }
  if (!q) q = J.queryFromText(simp);
  return pairSearch(q, subsets, opts, top);
}
function pairSearch(q, subsets, opts, top) {
  const out = [];
  for (const role of J.roles(q)) {
    const qq = Object.assign({}, q, { role });
    for (const sub of subsets) for (const sig of J.partnerSigs(q.t, role, q.types)) J.rankLines(qq, shard(sub + '_' + sig), sub, opts, out, top);
  }
  return { q, out: J.finish(out, top) };
}
module.exports = { search, meta, J, DB, shard };

if (require.main === module) {
  const args = process.argv.slice(2);
  const opts = { strict: args.includes('--严'), tangOnly: args.includes('--集唐'), diffAuthor: args.includes('--不同作者'), mode: args.includes('--查句') ? 'find' : 'pair' };
  const ni = args.indexOf('--n'); if (ni >= 0) opts.n = +args[ni + 1];
  const input = args.filter((a, i) => !a.startsWith('--') && args[i - 1] !== '--n').join(' ');
  const t0 = Date.now();
  const { q, out } = search(input, opts);
  console.log(`输入：${q.s}  平仄：${q.t.split('').map(c => J.TONE_CH[c]).join('')}  律型：${J.typeNames(q.types).join('/') || '非律句'}  尾：${J.TAIL[q.tail || 0]}  ${q.fromCorpus ? '（语料中有此句）' : ''}`);
  out.forEach(({ r, res }, i) => {
    const m = meta(r.pids[0]);
    const tags = res.per.map(p => p.lab).join('');
    console.log(`${String(i + 1).padStart(2)}. ${r.s}  ${res.score.toFixed(1)} ${res.grade} [${tags}] ${res.lawPair ? '律联' : ''} —— ${m.author}《${m.title}》${m.dk}${r.pids.length > 1 ? ' 等' + r.pids.length + '处' : ''} ${res.notes.join(' ')}`);
  });
  console.log(`用时 ${Date.now() - t0} ms`);
}
