/* 集句 · 网页逻辑：按需加载数据分片，调用 engine.js 检索并展示 */
(function () {
  'use strict';
  const J = window.JIJU_ENGINE;
  const $ = s => document.querySelector(s);
  const $$ = s => Array.from(document.querySelectorAll(s));
  const state = { mode: 'pair', strict: false, busy: false };
  const DB = { shards: {}, metas: {}, authors: null, manifest: null };
  window.JIJU_DB = {
    lex: x => J.init(x),
    authors: s => { DB.authors = s.split('\n'); },
    manifest: m => { DB.manifest = m; },
    shard: (k, s) => { DB.shards[k] = s ? s.split('\n') : []; },
    meta: (k, s) => { DB.metas[k] = s.split('\n'); },
  };
  const SUBSET = { tang: '唐诗', songshi: '宋诗', songci: '宋词' };
  const tick = () => new Promise(r => setTimeout(r, 0));
  const esc = s => String(s).replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
  const status = (t, err) => { const el = $('#status'); el.textContent = t || ''; el.classList.toggle('err', !!err); };

  function loadScript(src) {
    return new Promise((res, rej) => {
      const el = document.createElement('script');
      el.src = src; el.async = true;
      el.onload = () => { el.remove(); res(); };
      el.onerror = () => { el.remove(); rej(new Error('数据加载失败：' + src)); };
      document.head.appendChild(el);
    });
  }
  async function ensureBase() {
    if (!J.ready()) { status('载入字典……'); await loadScript('assets/db/lex.js'); }
    if (!DB.manifest) await loadScript('assets/db/manifest.js');
    if (!DB.authors) await loadScript('assets/db/authors.js');
  }
  async function shard(key) {
    if (DB.shards[key]) return DB.shards[key];
    const m = DB.manifest.shards[key];
    if (!m) { DB.shards[key] = []; return []; }
    const [sub] = key.split('_');
    status(`载入${SUBSET[sub]}分片（${m.n.toLocaleString()} 句，${(m.kb / 1024).toFixed(1)} MB）……`);
    await loadScript(`assets/db/shard/${key}.js`);
    return DB.shards[key] || [];
  }
  async function metas(pids) {
    const need = [...new Set(pids.map(p => Math.floor(p / DB.manifest.chunk)))].filter(k => !DB.metas[k]);
    await Promise.all(need.map(k => loadScript(`assets/db/meta/m${k}.js`)));
  }
  function meta(pid) {
    const k = Math.floor(pid / DB.manifest.chunk);
    const row = (DB.metas[k] || [])[pid % DB.manifest.chunk];
    if (!row) return { author: '', title: '', dk: '' };
    const [a, title, dk] = row.split('\t');
    return { author: DB.authors[parseInt(a, 36)] || '', title, dk };
  }

  // ---------- 检索
  async function findInCorpus(simp, subsets) {
    const own = J.sigs(J.alternate(J.charTones(simp)));
    for (const sub of subsets) {
      for (const sig of own) {
        const r = J.findLine(simp, await shard(sub + '_' + sig), sub);
        if (r) return r;
      }
    }
    return null;
  }
  async function run() {
    if (state.busy) return;
    const input = $('#q').value.trim();
    if (!input) { status('请先输入一句七言诗或一个模式。'); return; }
    state.busy = true; $('#go').disabled = true;
    const t0 = performance.now();
    try {
      await ensureBase();
      const tangOnly = $('#tang').checked;
      const subsets = tangOnly ? ['tang'] : ['tang', 'songci', 'songshi'];
      const opts = { strict: state.strict, diffAuthor: $('#diffAuthor').checked, mode: state.mode };
      const TOP = 60;
      let q; const out = [];
      if (state.mode === 'find') {
        const pat = J.parsePattern(input);
        q = J.patternQuery(pat); opts.pattern = pat;
        for (const sub of subsets) for (const sig of J.sigs(q.t)) { J.rankLines(q, await shard(sub + '_' + sig), sub, opts, out, TOP); await tick(); }
      } else {
        if (J.isPlainLine(input)) {
          const simp = J.toSimp(input);
          const r = await findInCorpus(simp, tangOnly ? ['tang', 'songci'] : ['tang', 'songci', 'songshi']);
          q = r ? J.queryFromRecord(r) : J.queryFromText(simp);
        } else {
          const pat = J.parsePattern(input);
          if (pat.n < 7) throw new Error('模式不足七位：请每一位写一个条件（可用＊表示任意）。');
          q = J.patternQuery(pat);
        }
        for (const role of J.roles(q)) {
          const qq = Object.assign({}, q, { role });
          for (const sub of subsets) for (const sig of J.partnerSigs(q.t, role, q.types)) {
            J.rankLines(qq, await shard(sub + '_' + sig), sub, opts, out, TOP); await tick();
          }
        }
      }
      const res = J.finish(out, TOP);
      status('整理出处……');
      await metas(res.flatMap(x => x.r.pids.slice(0, 1)).concat(q.pids ? q.pids.slice(0, 1) : []));
      renderAnalysis(q, input);
      renderResults(q, res);
      const ms = Math.round(performance.now() - t0);
      status(res.length ? `找到 ${res.length} 条（${ms} 毫秒）。` : (state.strict ? '没有找到。可以改用“宽”，或关闭“集唐”扩大范围。' : '没有找到。可以关闭“集唐”扩大范围。'));
      writeHash();
    } catch (e) {
      status(e.message || String(e), true);
    } finally {
      state.busy = false; $('#go').disabled = false;
    }
  }

  // ---------- 展示
  const showText = r => ($('#trad').checked && r.diff !== undefined ? J.orig(r) : r.s);
  function sourceLine(r) {
    const m = meta(r.pids[0]);
    const more = r.pids.length > 1 ? `<span class="more">另见 ${r.pids.length - 1} 处</span>` : '';
    return `<span class="dyn">${esc(m.dk || SUBSET[r.subset] || '')}</span> ${esc(m.author)}${m.title ? '《' + esc(m.title) + '》' : ''}${more}`;
  }
  function renderAnalysis(q, input) {
    const el = $('#analysis');
    const chars = Array.from(q.s);
    const qn = J.namesOf(q);
    const nameAt = i => { const m = qn.find(x => i === x[0] || i === x[0] + 1); return m ? J.NAME_T[m[1]] : ''; };
    const cells = chars.map((ch, i) => {
      const cls = q.d[i] ? J.classOf(ch === '＊' ? '' : ch, i)[0] : null;
      const pc = nameAt(i) || (q.pattern ? patternLabel(i) : (cls ? cls[0] : ''));
      return `<div class="cell"><span class="ch">${esc(ch)}</span><span class="tn t-${q.t[i]}">${J.TONE_CH[q.t[i]]}</span><span class="cl">${esc(pc)}</span></div>`;
    }).join('');
    function patternLabel(i) { const sl = J.parsePattern(input).slots[i] || {}; return sl.cls ? (sl.cls.length > 3 ? '名' : sl.cls.join('/')) : ''; }
    const types = J.typeNames(q.types);
    const role = state.mode === 'find' ? '查句' : (q.t[6] === 'Z' ? '上联（仄收），求下联' : q.t[6] === 'P' ? '下联（平收），求上联' : '句脚两读，上下联都求');
    let src = '';
    if (q.fromCorpus) src = `<p class="src">出处：${sourceLine(q)}</p>`;
    else if (!q.pattern) src = '<p class="src muted">语料中未找到此句，按字推定平仄（◎为两读未定）。</p>';
    const extra = [];
    if (qn.length) extra.push('专名：' + qn.map(([p, t]) => (q.pattern ? '第' + '一二三四五六七'[p] + '、' + '一二三四五六七'[p + 1] + '字' : q.s.slice(p, p + 2)) + '（' + J.NAME_T[t] + '）').join('、') + '，对句同位也须是专名');
    if (q.rep) extra.push('句中重字：' + J.repText(q.s, q.rep) + '，对句须在同样位置重字');
    el.innerHTML = `<div class="cells">${cells}</div>
      <p class="facts"><span>${esc(role)}</span><span>律型：${types.length ? types.join('／') : '非律句'}</span><span>三字尾：${J.TAIL[q.tail || 0]}</span></p>
      ${extra.map(x => `<p class="facts rule">${esc(x)}</p>`).join('')}${src}`;
    el.hidden = false;
  }
  function renderResults(q, res) {
    const box = $('#results');
    if (!res.length) { box.innerHTML = ''; return; }
    box.innerHTML = res.map((x, k) => resultHTML(q, x, k)).join('');
  }
  function resultHTML(q, { r, res }, k) {
    const find = state.mode === 'find';
    const qText = q.fromCorpus ? showText(q) : q.s;
    const cText = showText(r);
    const upperIsQ = q.t[6] === 'Z' || (q.t[6] === 'X' && r.t[6] === 'P');
    const lines = find ? [cText] : (upperIsQ ? [qText, cText] : [cText, qText]);
    const badges = find ? '' : `<span class="grade g-${res.grade}">${res.grade}</span>${res.lawPair ? '<span class="tag">律联</span>' : ''}<span class="score">${res.score.toFixed(1)}</span>`;
    const couplet = lines.map((t, i) => `<div class="line ${(!find && ((i === 0) === upperIsQ)) ? 'q' : 'c'}">${esc(t)}</div>`).join('');
    let detail = '';
    if (!find) {
      const qa = Array.from(q.s), ca = Array.from(r.s);
      const cols = qa.map((ch, i) => {
        const p = res.per[i] || {};
        const qName = J.namesOf(q).find(x => i === x[0] || i === x[0] + 1);
        const qc = qName ? J.NAME_T[qName[1]] : (ch !== '＊' ? (J.classOf(ch, i)[0] || [''])[0] : '');
        const cc = p.nameT ? J.NAME_T[p.nameT] : (J.classOf(ca[i], i)[0] || [''])[0];
        return `<td><div class="pc">${esc(ch)}</div><div class="pt t-${q.t[i]}">${J.TONE_CH[q.t[i]]}</div><div class="pk">${esc(qc)}</div>
          <div class="lab l-${p.lab}">${esc(p.lab || '')}</div>
          <div class="pk">${esc(cc)}</div><div class="pt t-${r.t[i]}">${J.TONE_CH[r.t[i]]}</div><div class="pc">${esc(ca[i])}</div></td>`;
      }).join('');
      const notes = [];
      if (res.names && res.names.length) notes.push('专名相对：' + res.names.join('、'));
      if (q.rep && q.rep === r.rep) notes.push('句中重字相应：' + J.repText(q.s, q.rep) + ' ↔ ' + J.repText(r.s, r.rep));
      if (res.words && res.words.length) notes.push('古人常对：' + res.words.join('、'));
      notes.push(...res.notes);
      detail = `<details class="per"><summary>逐位对照</summary><table><tr>${cols}</tr></table>${notes.length ? `<p class="notes">${esc(notes.join('；'))}</p>` : ''}</details>`;
    }
    const copy = esc(lines.join('\n'));
    return `<article class="item"><div class="rank">${k + 1}</div><div class="body">
      <div class="couplet">${couplet}</div>
      <div class="meta">${badges}<span class="source">${sourceLine(r)}</span><button type="button" class="copy" data-copy="${copy}">复制</button></div>
      ${detail}</div></article>`;
  }

  // ---------- 交互
  function setSeg(attr, val) {
    $$(`[data-${attr}]`).forEach(b => b.setAttribute('aria-checked', String(b.dataset[attr] === String(val))));
  }
  $$('[data-mode]').forEach(b => b.addEventListener('click', () => { state.mode = b.dataset.mode; setSeg('mode', state.mode); placeholder(); }));
  $$('[data-strict]').forEach(b => b.addEventListener('click', () => { state.strict = b.dataset.strict === '1'; setSeg('strict', b.dataset.strict); }));
  function placeholder() {
    $('#q').placeholder = state.mode === 'find' ? '输入模式，如：中仄中平平仄仄，或 落花时节＊＊＊' : '输入一句七言诗，如：神女生涯原是梦';
  }
  $('#go').addEventListener('click', run);
  $('#q').addEventListener('keydown', e => { if (e.key === 'Enter' && !e.shiftKey && !e.isComposing) { e.preventDefault(); run(); } });
  $('#q').addEventListener('input', autosize);
  function autosize() { const t = $('#q'); t.style.height = 'auto'; t.style.height = t.scrollHeight + 'px'; }
  $$('.ex').forEach(b => b.addEventListener('click', () => {
    $('#q').value = b.dataset.q; state.mode = b.dataset.mode || 'pair'; setSeg('mode', state.mode); placeholder(); autosize(); run();
  }));
  $('#trad').addEventListener('change', () => { if ($('#results').innerHTML) run(); });
  $('#results').addEventListener('click', e => {
    const b = e.target.closest('.copy'); if (!b) return;
    const text = b.dataset.copy;
    const done = () => { b.textContent = '已复制'; setTimeout(() => { b.textContent = '复制'; }, 1500); };
    if (navigator.clipboard && window.isSecureContext) navigator.clipboard.writeText(text).then(done, done);
    else { const ta = document.createElement('textarea'); ta.value = text; document.body.appendChild(ta); ta.select(); try { document.execCommand('copy'); } catch (_) { /* 忽略 */ } ta.remove(); done(); }
  });
  function writeHash() {
    const p = new URLSearchParams({ q: $('#q').value.trim(), m: state.mode, s: state.strict ? '1' : '0', t: $('#tang').checked ? '1' : '0' });
    history.replaceState(null, '', '#' + p.toString());
  }
  function readHash() {
    if (!location.hash) return false;
    const p = new URLSearchParams(location.hash.slice(1));
    if (!p.get('q')) return false;
    $('#q').value = p.get('q');
    state.mode = p.get('m') === 'find' ? 'find' : 'pair'; setSeg('mode', state.mode);
    state.strict = p.get('s') === '1'; setSeg('strict', state.strict ? '1' : '0');
    $('#tang').checked = p.get('t') !== '0';
    placeholder(); autosize();
    return true;
  }
  if (readHash()) run();
})();
