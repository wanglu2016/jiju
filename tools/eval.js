#!/usr/bin/env node
/* 回找测试：取留出（未参与统计）的律诗颔联、颈联上句作输入，看原配下句排第几。
 * 用法：node tools/eval.js [--严] [--全] [--n 300]
 */
'use strict';
const fs = require('fs'), path = require('path');
const { J, shard, DB } = require('./jiju.js');
const args = process.argv.slice(2);
const strict = args.includes('--严'), all = args.includes('--全');
const N = args.includes('--n') ? +args[args.indexOf('--n') + 1] : 300;
const build = process.env.JIJU_BUILD || path.join(__dirname, '../../build');
const rows = fs.readFileSync(path.join(build, 'lines7.tsv'), 'utf8').split('\n').slice(1).filter(Boolean).map(l => l.split('\t'));
const poems = new Map();
rows.forEach(r => { if (r[2] === 'L' && +r[0] % 50 === 0) { if (!poems.has(r[0])) poems.set(r[0], {}); poems.get(r[0])[+r[1]] = r[5]; } });
const subsets = all ? ['tang', 'songci', 'songshi'] : ['tang'];
function rec(simp) {
  for (const sub of ['tang', 'songci', 'songshi']) for (const sig of J.sigs(J.alternate(J.charTones(simp)))) { const r = J.findLine(simp, shard(sub + '_' + sig), sub); if (r) return r; }
  return null;
}
if (process.env.P) Object.assign(J.params, JSON.parse(process.env.P));
const ranks = []; let tested = 0;
for (const [pid, d] of poems) {
  if (tested >= N) break;
  for (const [a, b] of [[2, 3], [4, 5]]) {
    if (!d[a] || !d[b]) continue;
    const ra = rec(d[a]), rb = rec(d[b]);
    if (!ra || !rb) continue;
    if (!all && ra.subset !== 'tang') continue;
    if (!all && rb.subset !== 'tang') continue;
    tested++;
    const q = J.queryFromRecord(ra);
    const out = [];
    for (const role of J.roles(q)) {
      const qq = Object.assign({}, q, { role });
      for (const sub of subsets) for (const sig of J.partnerSigs(q.t, role, q.types)) J.rankLines(qq, shard(sub + '_' + sig), sub, { strict, allowSamePoem: true }, out, 1000);
    }
    const res = J.finish(out, 1000);
    const k = res.findIndex(x => x.r.s === d[b]);
    ranks.push(k < 0 ? Infinity : k + 1);
  }
}
const at = n => (100 * ranks.filter(r => r <= n).length / ranks.length).toFixed(1) + '%';
console.log(`测试 ${ranks.length} 联（${all ? '唐宋全部' : '唐'}，${strict ? '严' : '宽'}）`);
console.log(`前1 ${at(1)}  前10 ${at(10)}  前50 ${at(50)}  前200 ${at(200)}  前1000 ${at(1000)}  未通过筛选 ${(100 * ranks.filter(r => r === Infinity).length / ranks.length).toFixed(1)}%`);
