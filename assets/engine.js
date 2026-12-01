/* 集句 · 匹配引擎
 * 只做查表与计算：平仄、律句型、节奏、门类相容度、古人对仗统计。浏览器与 Node 共用。
 */
(function (root) {
  'use strict';
  const J = {};
  const TYPE_NAMES = ['A', 'A拗', 'B', 'C', 'C拗', 'D', 'D救', 'D对救'];
  const TPL = [
    ['.Z.PPZZ'], ['.ZPPZPZ'], ['.P.ZZPP'], ['.P.ZPPZ'],
    ['.P.ZPZZ', '.P.ZZZZ'], ['.ZPPZZP'], ['.ZZPPZP'], ['.ZPPPZP'],
  ];
  const BIT = { A: 1, A1: 2, B: 4, C: 8, C1: 16, D: 32, D1: 64, D2: 128 };
  const OPP = { P: 'Z', Z: 'P', X: 'X' };
  const TONE_CH = { P: '平', Z: '仄', X: '◎' };
  J.TYPE_NAMES = TYPE_NAMES; J.TONE_CH = TONE_CH;

  // ---------- 词典
  let L = null;
  J.ready = () => !!L;
  J.init = function (lex) {
    const K = lex.classes.length;
    const ci = {}; lex.classes.forEach((c, i) => { ci[c] = i; });
    const GROUP = { 名物: ['天文', '时令', '地理', '宫室', '器物', '服食', '文史', '草木', '鸟兽', '形体', '人物', '人事'] };
    const grp = new Array(K).fill(0);           // 0 实 1 活 2 虚
    ['动作', '性状'].forEach(c => { grp[ci[c]] = 1; });
    ['否定', '副词', '介连', '助词'].forEach(c => { grp[ci[c]] = 2; });
    const chars = new Map();
    for (const line of lex.chars.split('\n')) {
      if (!line) continue;
      const [ch, t, n, d] = line.split('\t');
      let dist = null;
      if (d) { dist = new Float32Array(K); for (const kv of d.split(',')) { const [k, p] = kv.split(':'); dist[+k] = +p; } }
      chars.set(ch, { t, n: +n || 0, d: dist });
    }
    const pairs = new Map();
    for (const line of lex.pairs.split('\n')) { if (line) pairs.set(line.slice(0, 2), +line.slice(3)); }
    const words = new Map();
    for (const line of lex.words.split('\n')) { if (line) words.set(line.slice(0, 2), +line.slice(3)); }
    const posd = new Map();
    for (const line of (lex.posd || '').split('\n')) {
      if (!line) continue;
      const [key, d] = line.split('\t'); const v = new Float32Array(K);
      for (const kv of d.split(',')) { const [k, p] = kv.split(':'); v[+k] = +p; }
      posd.set(key, v);
    }
    const wpairs = new Map(); const wmarg = new Map(); let wtotal = 0;
    for (const line of (lex.wpairs || '').split('\n')) {
      if (!line) continue;
      const n = +line.slice(5); wpairs.set(line.slice(0, 4), n);
      wmarg.set(line.slice(0, 2), (wmarg.get(line.slice(0, 2)) || 0) + n);
      wmarg.set(line.slice(2, 4), (wmarg.get(line.slice(2, 4)) || 0) + n); wtotal += 2 * n;
    }
    const names = new Map();
    for (const line of (lex.names || '').split('\n')) { if (line) names.set(line.slice(0, 2), line.slice(3)); }
    const t2s = new Map();
    for (const line of (lex.t2s || '').split('\n')) { if (line) t2s.set(line[0], line[1]); }
    L = { K, classes: lex.classes, ci, grp, M: lex.M, chars, posd, pairs, words, wpairs, wmarg, wtotal, names, t2s, total: lex.total, GROUP };
    L.fnIdx = ['否定', '副词', '介连'].map(c => ci[c]);
    return J;
  };

  J.toSimp = s => Array.from(s).map(c => L.t2s.get(c) || c).join('');
  const cinfo = ch => L.chars.get(ch);
  J.charInfo = cinfo;
  const distAt = (ch, i) => L.posd.get(ch + i) || ((L.chars.get(ch) || {}).d) || null;
  J.distAt = distAt;
  J.classOf = function (ch, pos) {
    const d = pos === undefined ? (cinfo(ch) || {}).d : distAt(ch, pos); if (!d) return [];
    return Array.from(d).map((p, i) => [L.classes[i], p]).filter(x => x[1] >= 0.15).sort((a, b) => b[1] - a[1]);
  };

  // ---------- 声律
  function matchTpl(tpl, t) {
    for (let i = 0; i < 7; i++) { const c = tpl[i]; if (c !== '.' && t[i] !== 'X' && t[i] !== c) return false; }
    return true;
  }
  J.types = function (t) {
    let b = 0;
    TPL.forEach((alts, i) => { if (alts.some(p => matchTpl(p, t))) b |= (1 << i); });
    return b;
  };
  J.typeNames = b => TYPE_NAMES.filter((_, i) => b & (1 << i));
  /** 律句交替：第二、四、六字平仄交替，用已知推未知 */
  J.alternate = function (t) {
    t = t.split('');
    const pos = [1, 3, 5];
    const known = pos.filter(p => t[p] !== 'X');
    if (!known.length || known.length === 3) return t.join('');
    const p0 = known[0], v0 = t[p0];
    const want = p => ((p - p0) % 4 === 0 ? v0 : OPP[v0]);
    if (known.some(p => t[p] !== want(p))) return t.join('');
    pos.forEach(p => { if (t[p] === 'X') t[p] = want(p); });
    return t.join('');
  };
  J.charTones = function (s) {
    return Array.from(s).map(ch => { const c = cinfo(ch); return c ? c.t : 'X'; }).join('');
  };
  /** 依 2/4/6/7 字平仄分片 */
  J.sigs = function (t) {
    let out = [''];
    for (const p of [1, 3, 5, 6]) {
      const opts = t[p] === 'X' ? ['P', 'Z'] : [t[p]];
      out = out.flatMap(s => opts.map(o => s + o));
    }
    return out;
  };
  J.partnerSigs = function (t, role, types) {
    // role: 'upper' → 求下联（平收）；'lower' → 求上联（仄收）
    const m = t.split('').map(c => OPP[c]);
    m[6] = role === 'upper' ? 'P' : 'Z';
    const out = new Set(J.sigs(m.join('')));
    // 拗救：特拗（A拗）配 B、待救拗（C拗）配对句救（D对救）时，第六字上下同声
    types = types || J.types(t);
    const same = () => { const x = m.slice(); x[5] = t[5]; J.sigs(x.join('')).forEach(s => out.add(s)); };
    if (role === 'upper' && (types & (BIT.A1 | BIT.C1))) same();
    if (role === 'lower' && (types & (BIT.B | BIT.D2))) same();
    return [...out];
  };

  // ---------- 节奏
  const W = w => L.words.get(w) || 0;
  J.isWord = w => w[0] === w[1] || W(w) > 0;
  J.tail = function (s) {          // 0 未定 1 二一 2 一二
    const c4 = s[4], c5 = s[5], c6 = s[6];
    if (c4 === c5) return 1;
    if (c5 === c6) return 2;
    const h56 = W(c4 + c5), h67 = W(c5 + c6);
    const d4 = distAt(c4, 4);
    const fn4 = d4 ? L.fnIdx.reduce((a, i) => a + d4[i], 0) : 0;
    if (fn4 >= 0.5 && !(h56 >= 50 && h56 >= 5 * h67)) return 2;
    if (h56 >= 3 && h56 >= 2 * h67) return 1;
    if (h67 >= 3 && h67 >= 2 * h56) return 2;
    return 0;
  };
  J.TAIL = ['未定', '二一', '一二'];
  J.head = s => J.isWord(s.slice(0, 2));
  J.mid = s => J.isWord(s.slice(2, 4));
  function doubles(s) { const r = []; for (let i = 0; i < 6; i++) if (s[i] === s[i + 1]) r.push(i); return r.join(','); }
  function repeats(s) {
    const r = []; for (let i = 0; i < 7; i++) for (let j = i + 2; j < 7; j++) if (s[i] === s[j]) r.push(i + '-' + j);
    return r.join(',');
  }

  /** 专名：返回 [[起始位, 类别], …]，类别为 人/地/物 */
  const NAME_T = { 人: '人名', 地: '地名', 物: '物名', '*': '专名' };
  J.NAME_T = NAME_T;
  J.nameSpans = function (s) {
    const out = [];
    for (const p of [0, 2, 4, 5]) {
      const t = L.names.get(s.slice(p, p + 2));
      if (!t) continue;
      if (p === 5 && out.length && out[out.length - 1][0] === 4) continue;
      out.push([p, t]);
    }
    return out;
  };
  const namesOf = x => (x._names || (x._names = (x.pattern ? x.names || [] : J.nameSpans(x.s))));
  J.namesOf = namesOf;
  J.repText = function (s, rep) {
    if (!rep) return '';
    const NUM = '一二三四五六七';
    return rep.split(',').map(pr => { const [i, j] = pr.split('-').map(Number); return `${s[i]}（第${NUM[i]}、${NUM[j]}字）`; }).join('；');
  };

  /** 分析一句（语料外的句子，或语料记录） */
  J.analyze = function (simp, tones) {
    const t = tones || J.alternate(J.charTones(simp));
    return {
      s: simp, t, types: J.types(t), tail: J.tail(simp), head: J.head(simp), mid: J.mid(simp),
      dbl: doubles(simp), rep: repeats(simp),
      d: Array.from(simp).map((ch, i) => distAt(ch, i)),
    };
  };
  J.flags = a => a.types | (a.tail << 8) | ((a.head ? 1 : 0) << 10);

  /** 解析分片记录：简体\t繁体差异\t平仄\t标志\t作者\t诗id… */
  J.parseRecord = function (line, subset) {
    const f = line.split('\t');
    const fl = parseInt(f[3], 36);
    const s = f[0];
    return {
      s, diff: f[1], t: f[2], types: fl & 255, tail: (fl >> 8) & 3, head: !!((fl >> 10) & 1),
      fame: (fl >> 11) & 3, famous: !!((fl >> 13) & 1), mid: J.mid(s), dbl: doubles(s), rep: repeats(s),
      author: parseInt(f[4], 36), pids: f[5].split(',').map(x => parseInt(x, 36)), subset,
      d: null,
    };
  };
  J.orig = function (r) {          // 还原原文（繁体）
    if (!r.diff) return r.s;
    const a = r.s.split('');
    for (let i = 0; i < r.diff.length; i += 2) a[+r.diff[i]] = r.diff[i + 1];
    return a.join('');
  };
  function dists(r) { if (!r.d) r.d = Array.from(r.s).map((ch, i) => distAt(ch, i)); return r.d; }

  // ---------- 相容度
  function prior(da, db) {
    if (!da || !db) return 1;
    const K = L.K, M = L.M; let s = 0;
    for (let i = 0; i < K; i++) { const a = da[i]; if (a < 0.01) continue; for (let j = 0; j < K; j++) { const b = db[j]; if (b >= 0.01) s += a * b * M[i * K + j]; } }
    return s;
  }
  function dot(da, db) { if (!da || !db) return 0; let s = 0; for (let i = 0; i < L.K; i++) s += da[i] * db[i]; return s; }
  function grpDot(da, db) {
    if (!da || !db) return 0;
    const g1 = [0, 0, 0], g2 = [0, 0, 0];
    for (let i = 0; i < L.K; i++) { g1[L.grp[i]] += da[i]; g2[L.grp[i]] += db[i]; }
    return g1[0] * g2[0] + g1[1] * g2[1] + g1[2] * g2[2];
  }
  const P = J.params = { K0: 2, lo: 3, span: 8, fame: 3, famous: 3, lab工: 1, lab宽: 1, lab失: 6, tailOK: 6, tailBad: 12, law: 5 };
  /** 两字（或模式槽）的相容度：返回 {s 0~1, lab 工/邻/宽/失, L 提升度} */
  J.charPair = function (a, b, da, db) {
    if (a && b && a === b) return { s: 0, lab: '同', L: 0 };
    const pr = prior(da, db);
    let lift = pr;
    const ia = a && cinfo(a), ib = b && cinfo(b);
    if (ia && ib && ia.n && ib.n) {
      const E = ia.n * ib.n / L.total;
      const key = a < b ? a + b : b + a;
      const n = L.pairs.get(key) || 0;
      lift = (n + P.K0 * pr) / (E + P.K0);
    }
    const s = Math.max(0, Math.min(1, (Math.log2(Math.max(lift, 1e-6)) + P.lo) / P.span));
    let lab;
    if (!da || !db) lab = lift >= 1.5 ? '邻' : '宽';
    else if (dot(da, db) >= 0.3) lab = '工';
    else if (lift >= 1.5) lab = '邻';
    else if (grpDot(da, db) >= 0.4 && lift >= 0.35) lab = '宽';
    else lab = '失';
    return { s, lab, L: lift };
  };

  function weights(tail, head) {
    const w = [0.8, 1, 0.8, 1, 1, 1, 1.3];
    if (!head) { w[0] = 1; }
    if (tail === 1) { w[4] = 0.8; w[5] = 1; }
    if (tail === 2) { w[4] = 1; w[5] = 0.8; }
    return w;
  }

  function mostlyFn(d) { if (!d) return false; let x = 0; for (let i = 0; i < L.K; i++) if (L.grp[i] === 2) x += d[i]; return x >= 0.5; }
  function isModifier(i, q, c) {
    return (i === 0 && q.head && c.head) || (i === 2 && q.mid && c.mid) || (i === 4 && q.tail === 1 && c.tail === 1);
  }
  /** 两律句能否构成律联（严） */
  function lawful(up, low) {
    return ((up & (BIT.A | BIT.A1)) && (low & BIT.B)) ||
      ((up & BIT.C) && (low & (BIT.D | BIT.D1 | BIT.D2))) ||
      ((up & BIT.C1) && (low & BIT.D2));
  }

  /**
   * 给候选句打分。q：查询（analyze 结果或模式），c：候选记录。
   * opts.strict 严/宽；返回 null 表示不合格。
   */
  J.score = function (q, c, opts) {
    const strict = !!opts.strict;
    const qs = q.s, cs = c.s;
    // 声律：上下联角色、二四六相反（分片已保证，此处复核 ◎）
    const role = q.role;
    const up = role === 'upper' ? q.types : c.types, low = role === 'upper' ? c.types : q.types;
    const ao = ((up & BIT.A1) && (low & BIT.B)) || ((up & BIT.C1) && (low & BIT.D2));
    for (const p of [1, 3, 5]) if (q.t[p] !== 'X' && c.t[p] !== 'X' && q.t[p] === c.t[p] && !(p === 5 && ao)) return null;
    const lawPair = !!lawful(up, low);
    if (strict && !lawPair) return null;
    // 叠字位置一致
    if (q.dbl !== c.dbl) return null;
    // 重字
    let pen = 0; const notes = [];
    if (qs && cs) {
      for (let i = 0; i < 7; i++) {
        if (!qs[i] || qs[i] === '＊') continue;
        if (qs[i] === cs[i]) return null;
        if (cs.includes(qs[i])) {
          if (strict) return null;
          pen += 8; notes.push('重字“' + qs[i] + '”');
        }
      }
    }
    // 句中重字：一句有重字，另一句须在同样位置重字（两向都要求）
    if (q.rep !== undefined && q.rep !== c.rep) return null;
    // 结构（三字尾放到逐位相容之后判断）
    let st = 0;
    if (q.head !== undefined && q.head !== null) st += (q.head === c.head) ? 2 : -4;
    if (q.mid !== undefined && q.mid !== null) st += (q.mid === c.mid) ? 1 : -3;
    // 逐位相容
    const w = weights(c.tail || q.tail, c.head);
    const cd = dists(c);
    let sum = 0, wsum = 0; const cnt = { 工: 0, 邻: 0, 宽: 0, 失: 0, 任: 0 }; const per = [];
    for (let i = 0; i < 7; i++) {
      const qch = qs && qs[i] !== '＊' ? qs[i] : null;
      let r;
      if (!qch && !q.d[i]) r = { s: 0.5, lab: '任', L: 1 };
      else r = J.charPair(qch, cs[i], q.d[i], cd[i]);
      if (r.lab === '同') return null;
      // 定语位从宽：两句此处都是二字词的首字时，名、动、形作定语可以互对
      if (r.lab === '失' && isModifier(i, q, c) && !mostlyFn(q.d[i]) && !mostlyFn(cd[i])) r = { s: Math.max(r.s, 0.3), lab: '宽', L: r.L, mod: true };
      cnt[r.lab]++; per.push(r);
      sum += w[i] * r.s; wsum += w[i];
    }
    // 词对词：两句同位都是二字词时，查古人对仗中这两个词相对的次数
    let wb = 0; const wpairsHit = [];
    if (qs && !q.pattern) {
      const spans = [];
      if (q.head && c.head) spans.push(0);
      if (q.mid && c.mid) spans.push(2);
      if (q.tail === 1 && c.tail === 1) spans.push(4);
      if (q.tail === 2 && c.tail === 2) spans.push(5);
      for (const p of spans) {
        const a = qs.slice(p, p + 2), b = cs.slice(p, p + 2);
        const n = L.wpairs.get(a < b ? a + b : b + a) || 0;
        if (n >= 2) {
          wb += Math.min(8, 2 + 1.5 * Math.log2(n)); wpairsHit.push(a + '—' + b);
          for (const i of [p, p + 1]) if (per[i].lab === '失' || per[i].lab === '宽') { cnt[per[i].lab]--; per[i] = Object.assign({}, per[i], { lab: '邻', word: true }); cnt.邻++; }
        }
      }
    }
    // 专名对专名：人名、地名、专有物名互对；同类为工，异类为邻
    let nb = 0; const nameHit = [];
    const qn = namesOf(q), cn = namesOf(c);
    const relabel = (i, lab, t) => { cnt[per[i].lab]--; per[i] = Object.assign({}, per[i], { lab, nameT: t }); cnt[lab]++; };
    for (const [p, t] of qn) {
      const m = cn.find(x => x[0] === p);
      if (m) {
        const same = t === '*' || m[1] === t;
        nb += same ? 10 : 6;
        for (const i of [p, p + 1]) relabel(i, same ? '工' : (per[i].lab === '工' ? '工' : '邻'), m[1]);
        nameHit.push((qs && qs[p] !== '＊' ? qs.slice(p, p + 2) : NAME_T[t]) + '—' + cs.slice(p, p + 2));
      } else {
        if (strict) return null;
        pen += 8; notes.push('“' + (qs && qs[p] !== '＊' ? qs.slice(p, p + 2) : NAME_T[t]) + '”未对专名');
      }
    }
    for (const [p] of cn) {
      if (qn.some(x => x[0] === p)) continue;
      if (strict && !q.pattern) return null;
      pen += 5; notes.push('“' + cs.slice(p, p + 2) + '”为专名，' + (q.pattern ? '模式此处未要求' : '出句此处不是专名'));
    }
    if (cnt.失 > (strict ? 1 : 2)) return null;
    if (strict && cnt.宽 > 3) return null;
    // 三字尾：节奏相同加分；不同但三字逐位都工、邻者，视为同构
    if (q.tail && c.tail) {
      if (q.tail === c.tail) st += P.tailOK;
      else if (![4, 5, 6].every(i => per[i].lab === '工' || per[i].lab === '邻')) {
        if (strict) return null; st -= P.tailBad; notes.push('三字尾节奏不同');
      }
    }
    // 声律加分
    let tone = 0;
    if (lawPair) tone += P.law;
    const plain = (up & (BIT.A | BIT.C)) && (low & (BIT.B | BIT.D));
    if (lawPair && plain && [0, 2, 4].every(p => q.t[p] === 'X' || c.t[p] === 'X' || q.t[p] !== c.t[p])) tone += 3;
    const fame = (c.fame || 0) * P.fame + (c.famous ? P.famous : 0);
    const labs = cnt.工 * P.lab工 - cnt.宽 * P.lab宽 - cnt.失 * P.lab失;
    const score = 100 * sum / wsum + st + tone + fame + labs + wb + nb - pen;
    const grade = (cnt.失 === 0 && cnt.宽 === 0 && cnt.工 >= 4) ? '工对' : (cnt.失 === 0 && cnt.宽 <= 1) ? '邻对' : '宽对';
    return { score, grade, cnt, per, lawPair, notes, words: wpairsHit, names: nameHit };
  };

  // ---------- 模式
  const ALIAS = {
    名: ['天文', '时令', '地理', '宫室', '器物', '服食', '文史', '草木', '鸟兽', '形体', '人物', '人事'],
    动: ['动作'], 形: ['性状'], 活: ['动作', '性状'], 数: ['数目'], 色: ['颜色'], 方: ['方位'], 代: ['代词'],
    副: ['否定', '副词'], 介: ['介连'], 连: ['介连'], 助: ['助词'], 虚: ['否定', '副词', '介连', '助词'],
    人伦: ['人物'], 衣饰: ['服食'], 饮食: ['服食'], 文具: ['文史'], 文学: ['文史'], 鸟兽虫鱼: ['鸟兽'], 草木花果: ['草木'],
    否: ['否定'],
  };
  ALIAS.实 = ALIAS.名.concat(['方位', '数目', '颜色', '代词']);
  const TONE_TOK = { 平: 'P', 仄: 'Z', 中: 'X' };
  const NAME_TOK = { 人名: '人', 地名: '地', 物名: '物', 专名: '*' };
  function classDist(names) {
    const d = new Float32Array(L.K); names.forEach(n => { d[L.ci[n]] = 1 / names.length; }); return d;
  }
  function tokenize(str) {
    const toks = []; const a = Array.from(str);
    for (let i = 0; i < a.length; i++) {
      const c = a[i];
      if (/\s/.test(c)) continue;
      if (c === '「') { let j = a.indexOf('」', i); if (j < 0) j = a.length; toks.push({ lit: a.slice(i + 1, j).join('') }); i = j; continue; }
      if (c === '（' || c === '(') { let j = i + 1; while (j < a.length && a[j] !== '）' && a[j] !== ')') j++; toks.push({ sub: a.slice(i + 1, j).join('') }); i = j; continue; }
      if ('〔[【'.includes(c)) { toks.push({ open: 1 }); continue; }
      if ('〕]】'.includes(c)) { toks.push({ close: 1 }); continue; }
      if (c === '｜' || c === '|') { toks.push({ bar: 1 }); continue; }
      if (c === '／' || c === '/') { toks.push({ stack: 1 }); continue; }
      const two = c + (a[i + 1] || '');
      const four = a.slice(i, i + 4).join('');
      if (NAME_TOK[two]) { toks.push({ name: NAME_TOK[two] }); i += 1; continue; }
      if (L.ci[four] !== undefined || ALIAS[four]) { toks.push({ cls: four }); i += 3; continue; }
      if (L.ci[two] !== undefined || ALIAS[two]) { toks.push({ cls: two }); i += 1; continue; }
      if (c === '＊' || c === '*' || c === '？' || c === '?') { toks.push({ any: 1 }); continue; }
      if (TONE_TOK[c]) { toks.push({ tone: TONE_TOK[c] }); continue; }
      if (ALIAS[c]) { toks.push({ cls: c }); continue; }
      if (c === '叠') { toks.push({ dbl: 1 }); continue; }
      toks.push({ lit: c });
    }
    return toks;
  }
  /** 解析一行模式为 7 个槽 */
  function parseRow(str) {
    const slots = []; let cur = null; let stack = false; const opens = []; const spans = [];
    const newSlot = () => { cur = {}; slots.push(cur); };
    for (const t of tokenize(str)) {
      if (t.open) { opens.push(slots.length); continue; }
      if (t.close) { const s = opens.pop(); if (s !== undefined) spans.push([s, slots.length]); continue; }
      if (t.bar) { cur = null; continue; }
      if (t.stack) { stack = true; continue; }
      if (t.sub) { if (cur) { const n = t.sub; cur.cls = ALIAS[n] || (L.ci[n] !== undefined ? [n] : cur.cls); } continue; }
      if (!stack || !cur) newSlot();
      stack = false;
      if (t.name) { cur.name = t.name; cur.nameStart = true; newSlot(); cur.name = t.name; continue; }
      if (t.lit) { for (const ch of Array.from(t.lit)) { if (cur.ch) newSlot(); cur.ch = J.toSimp(ch); } }
      else if (t.tone) cur.tone = t.tone;
      else if (t.cls) cur.cls = ALIAS[t.cls] || [t.cls];
      else if (t.dbl) cur.dbl = 1;
    }
    let tail = 0;
    for (const [a, b] of spans) { if (a === 4 && b === 6) tail = 1; if (a === 5 && b === 7) tail = 2; }
    return { slots, tail };
  }
  /** 解析模式：支持一行混写，或多行“声：/类：/字：”分层书写 */
  J.parsePattern = function (str) {
    const slots = Array.from({ length: 7 }, () => ({}));
    let tail = 0; let n = 0;
    for (let row of str.split(/\n|；|;/)) {
      row = row.trim(); if (!row) continue;
      row = row.replace(/^(求对|查句)\s*/, '').replace(/^(声|类|门|字|构|式)\s*[：:=＝]\s*/, '');
      const p = parseRow(row);
      if (p.tail) tail = p.tail;
      p.slots.slice(0, 7).forEach((s, i) => Object.assign(slots[i], s));
      n = Math.max(n, p.slots.length);
    }
    return { slots, tail, n };
  };
  /** 把模式变成“查询” */
  J.patternQuery = function (pat) {
    let t = '', s = '';
    const d = [];
    pat.slots.forEach(sl => {
      let tone = sl.tone || 'X';
      if (sl.ch) { const c = cinfo(sl.ch); if (c && tone === 'X') tone = c.t; }
      t += tone; s += sl.ch || '＊';
      d.push(sl.cls ? classDist(sl.cls) : (sl.ch ? distAt(sl.ch, d.length) : null));
    });
    const names = [];
    pat.slots.forEach((sl, i) => { if (sl.nameStart) names.push([i, sl.name]); });
    return { s, t, types: J.types(t), tail: pat.tail, head: null, mid: null, dbl: '', rep: undefined, d, pattern: true, names };
  };
  J.matchPattern = function (pat, r) {
    for (let i = 0; i < 7; i++) {
      const sl = pat.slots[i]; if (!sl) continue;
      if (sl.ch && r.s[i] !== sl.ch) return false;
      if (sl.tone && sl.tone !== 'X' && r.t[i] !== 'X' && r.t[i] !== sl.tone) return false;
      if (sl.cls) { const c = cinfo(r.s[i]); if (!c || !c.d) return false; let p = 0; sl.cls.forEach(n => { p += c.d[L.ci[n]]; }); if (p < 0.3) return false; }
      if (sl.dbl && !(r.s[i] === r.s[i + 1] || r.s[i] === r.s[i - 1])) return false;
      if (sl.nameStart && !namesOf(r).some(x => x[0] === i && (sl.name === '*' || x[1] === sl.name))) return false;
    }
    if (pat.tail && r.tail && pat.tail !== r.tail) return false;
    return true;
  };
  J.isPlainLine = str => /^[㐀-鿿豈-﫿]{7}$/.test(str.trim());


  // ---------- 检索
  J.roles = q => (q.t[6] === 'Z' ? ['upper'] : q.t[6] === 'P' ? ['lower'] : ['upper', 'lower']);
  J.queryFromRecord = function (r) {
    return Object.assign({}, r, { d: dists(r), pidSet: new Set(r.pids), fromCorpus: true });
  };
  J.queryFromText = function (simp) {
    const a = J.analyze(simp); a.pidSet = new Set(); a.fromCorpus = false; return a;
  };
  /** 在分片原始行中找某句 */
  J.findLine = function (simp, lines, subset) {
    const pre = simp + '\t';
    for (const l of lines) if (l.startsWith(pre)) return J.parseRecord(l, subset);
    return null;
  };
  /**
   * 对一个分片的原始行逐一筛选、打分，结果并入 out（数组），只保留前 top 名。
   * mode: 'pair' 求对 | 'find' 查句
   */
  J.rankLines = function (q, lines, subset, opts, out, top) {
    const strict = !!opts.strict;
    for (const l of lines) {
      const tab = l.indexOf('\t');
      const s = l.slice(0, tab);
      if (opts.mode === 'find') {
        const r = J.parseRecord(l, subset);
        if (!J.matchPattern(opts.pattern, r)) continue;
        out.push({ r, res: { score: (r.fame || 0) * 10 + (r.types ? 5 : 0), grade: '', cnt: {}, per: [], notes: [] } });
        continue;
      }
      if (s === q.s) continue;
      const r = J.parseRecord(l, subset);
      if (!opts.allowSamePoem && q.pidSet && r.pids.some(p => q.pidSet.has(p))) continue;
      if (opts.diffAuthor && q.author !== undefined && r.author === q.author) continue;
      if (strict && !r.types) continue;
      const res = J.score(q, r, opts);
      if (!res) continue;
      out.push({ r, res });
    }
    if (out.length > top * 3) { out.sort((a, b) => b.res.score - a.res.score); out.length = top; }
    return out;
  };
  J.finish = function (out, top) { out.sort((a, b) => b.res.score - a.res.score); return out.slice(0, top); };

  if (typeof module !== 'undefined' && module.exports) module.exports = J;
  else root.JIJU_ENGINE = J;
})(typeof window !== 'undefined' ? window : globalThis);
