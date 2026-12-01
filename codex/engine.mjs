// Pure search engine. All positions in the public query language are one-based.
export const SEVEN = /^\p{Script=Han}{7}$/u;
const TITLES = {tang300:'唐诗三百首',qian:'千家诗',ci300:'宋词三百首',guwen:'古文观止'};
export const volume = k => TITLES[k] || (k.startsWith('t') ? '全唐诗' : '宋词');
export function clauses(paragraph) {
  return paragraph.split(/[，。！？；：、,.!?;:\n]+/u).map(x=>x.trim().replace(/^[“”‘’「」『』《》"]+|[“”‘’「」『』《》"]+$/gu,'')).filter(Boolean);
}
const OPEN = new Set(['名','动','形','数','量','代']);
const CLOSED = new Set(['副','介','连','助']);
const POS = new Set([...OPEN,...CLOSED]);
const NUM = ['一','二','三','四','五','六','七'];
const arr = s=>Array.from(s);
const flip = s=>s==='平'?'仄':s==='仄'?'平':'？';
const binary = s=>!s?'？':s==='平'?'平':s.includes('平')?'？':'仄';
const nominal = tags=>tags.includes('名') || tags.includes('代') || tags.includes('名词性短语');
const expand = tags=>{
  const t=new Set(tags);
  for(const p of tags){
    if(OPEN.has(p)) t.add('实');
    if(CLOSED.has(p)) t.add('虚');
    if(p==='名'||p==='代') t.add('名词性短语');
  }
  return [...t];
};
export function makeEngine(dict,lexicon,rules) {
  const normalize = s=>arr(s.trim()).map(c=>dict.convert[c]||c).join('');
  const dictionary=new Map(), works=[], rows=[], byLine=new Map(), sourcesByLine=new Map();
  for(const [classes,words] of Object.entries(lexicon)){
    for(const word of words.split(/\s+/)){
      const readings=dictionary.get(word)||[];
      readings.push(expand(classes.split(' '))); dictionary.set(word,readings);
    }
  }
  for(const [w,tags] of Object.entries(rules.blocks)) dictionary.set(w,[expand(tags)]);
  const forms=new Map();
  for(const [w,readings] of dictionary){
    // Only shared properties of competing readings count as established.
    const tags=readings[0].filter(t=>readings.every(r=>r.includes(t)));
    forms.set(w,tags);
  }
  const maxWidth = Math.max(...[...forms.keys()].map(w=>arr(w).length));
  function toneInfo(text){
    const chars=arr(text), info=chars.map(c=>dict.sound[c]||'');
    for(let i=0;i<7;i++){
      for(let n=Math.min(4,7-i);n>1;n--){
        const reading=rules.tones[chars.slice(i,i+n).join('')];
        if(reading){for(let k=0;k<n;k++) info[i+k]=reading[k]; i+=n-1;break;}
      }
    }
    return info;
  }
  function add(records){
    for(const [source,idx,author,title,paragraphs] of records){
      const id=works.length;
      works.push({source,idx,author,title,paragraphs});
      for(let p=0;p<paragraphs.length;p++){
        for(const [offset,original] of clauses(paragraphs[p]).entries()){
          if(!SEVEN.test(original))continue;
          const text=normalize(original);
          const loc={id,p,offset,original};
          const refs=sourcesByLine.get(text);
          if(refs){refs.push(loc);continue;}
          const info=toneInfo(text);
          const row={text,chars:arr(text),info,tones:info.map(binary).join('')};
          rows.push(row);byLine.set(text,row);sourcesByLine.set(text,[loc]);
        }
      }
    }
  }
  function analyze(text){
    const chars=arr(text),tokens=[],spans=new Map();
    function put(i,j,tags){
      if(!tags.length)return;
      const k=i*8+j; const old=spans.get(k)||[];
      spans.set(k,[...new Set([...old,...tags])]);
    }
    // Stable lexical segmentation is independent of the line being paired.
    // Favor covering more letters with known compounds; ties prefer longer left words.
    const best=Array(8).fill(0), widths=Array(7).fill(1);
    for(let i=6;i>=0;i--){
      best[i]=best[i+1];
      for(let n=2;n<=Math.min(maxWidth,7-i);n++){
        if(!forms.has(chars.slice(i,i+n).join(''))) continue;
        const s=n*n+best[i+n]; if(s>=best[i]){best[i]=s;widths[i]=n;}
      }
    }
    for(let i=0;i<7;){
      const n=widths[i],w=chars.slice(i,i+n).join(''),tags=forms.get(w)||[];
      put(i,i+n,tags);tokens.push({i,end:i+n,w,tags});i+=n;
    }
    const edges=new Set([0,7,...tokens.map(t=>t.i)]);
    // Decompose only explicitly compositional lexemes.
    for(const t of tokens){
      if(['逢君','作客'].includes(t.w)){
        edges.add(t.i+1); put(t.i,t.i+1,forms.get(chars[t.i])||[]);
        put(t.i+1,t.end,forms.get(chars[t.i+1])||[]);
      }
    }
    for(const i of edges)for(const j of edges){
      if(i>=j)continue;
      const w=chars.slice(i,j).join('');
      if(rules.spans[w])put(i,j,rules.spans[w]);
      if(j===i+2&&chars[i]===chars[i+1])put(i,j,['叠字']);
    }
    // Bottom-up, bounded rules; phrase labels describe a possible reading.
    for(let n=2;n<=7;n++)for(let i=0;i+n<=7;i++){
      const j=i+n;
      for(let k=i+1;k<j;k++){
        const a=spans.get(i*8+k),b=spans.get(k*8+j);
        if(!a||!b)continue;
        if((nominal(a)||a.includes('形')) && nominal(b))put(i,j,['偏正','名词性短语']);
        if(a.includes('数') && b.includes('量'))put(i,j,['数量结构']);
        if(a.includes('动') && nominal(b) && !a.includes('判断'))put(i,j,['动宾','谓语']);
        if(a.includes('判断') && nominal(b))put(i,j,['判断结构','谓语']);
        if(a.includes('副') && (b.includes('动')||b.includes('形')||b.includes('谓语')))put(i,j,['状中','谓语']);
        if(nominal(a)&&b.includes('形'))put(i,j,['主谓']);
      }
    }
    return {tokens,spans};
  }
  const tagsKnown=new Set(['名词性短语','数量结构','偏正','动宾','状中','主谓','判断结构','谓语','叠字','实','虚']);
  for(const v of forms.values())for(const t of v)tagsKnown.add(t);
  for(const v of Object.values(rules.spans))for(const t of v)tagsKnown.add(t);
  function compile(input){
    const tests=[];let tones='';
    const clean=normalize(input).replace(/[　；;，,]+/gu,' ').replace(/[【】]/gu,'').replace(/\s*=\s*/gu,'=');
    for(const chunk of clean.split(/\s+/u).filter(Boolean)){
      const spec=chunk.replace(/^声=/u,'');
      if(/^[平仄中上下去入]{7}$/u.test(spec)&&!spec.includes('下')){
        if(tones)throw Error('每个模式只写一条声式。'); tones=spec;continue;
      }
      if(/^[名动形数量代副介连助虚实中]{7}$/u.test(chunk)){
        arr(chunk).forEach((tag,i)=>{if(tag!=='中') tests.push({i,j:i+1,tag});}); continue;
      }
      const m=chunk.match(/^([1-7])(?:[-–至:]([1-7]))?=(.+)$/u);
      if(!m)throw Error('无法识别「'+chunk+'」。可写 中平中仄中平平 5=副 6-7=动宾。');
      const i=+m[1]-1,j=+(m[2]||m[1]),tag=m[3];
      if(j<=i)throw Error('位置范围应从小到大。');
      const lit=tag.match(/^(?:字)?「(.+)」$/u);
      if(lit&&arr(lit[1]).length!==j-i)throw Error('字面条件与所选位置长度不同。');
      if(!lit&&!tagsKnown.has(tag))throw Error('未收录的类别「'+tag+'」。可在规则表中查看可用类别。');
      tests.push(lit?{i,j,literal:lit[1]}:{i,j,tag});
    }
    return {tones,tests};
  }
  function toneTest(spec,info){
    if(!spec)return true;
    return arr(spec).every((t,i)=>t==='中'||(t==='仄'?binary(info[i])==='仄':t==='平'?binary(info[i])==='平':t===info[i]));
  }
  function check(q,row,a){
    return toneTest(q.tones,row.info)&&q.tests.every(t=>t.literal
      ?row.chars.slice(t.i,t.j).join('')===t.literal
      :(a.spans.get(t.i*8+t.j)||[]).includes(t.tag));
  }
  function pairedTags(a,b){
    let points=0;const notes=[];
    for(const x of a.tokens){
      const y=b.tokens.find(t=>t.i===x.i&&t.end===x.end);
      if(!y||!x.tags.length||!y.tags.length)continue;
      const same=x.tags.filter(t=>y.tags.includes(t));
      const tax=same.find(t=>!['实','虚','名词性短语','背景',...POS].includes(t));
      const pos=same.find(t=>POS.has(t));
      const bothBackground=x.tags.includes('背景')&&y.tags.includes('背景');
      const relation=rules.pairs.includes(x.w+y.w)||rules.pairs.includes(y.w+x.w);
      const n=(x.end-x.i);
      if(x.w===y.w)continue;
      if(tax||pos||bothBackground||relation){
        const reason=relation?'惯常相对':tax?'同属'+tax:bothBackground?'时空背景候选':'同为'+pos;
        notes.push(x.w+'／'+y.w+'（'+reason+'）');
        points+=Math.min(n,2)*(relation?4:tax?3:bothBackground?2.2:1.5);
      }else if(x.tags.includes('名词性短语')&&y.tags.includes('名词性短语'))points+=n;
    }
    for(const [k,title] of [[4,'前四字'],[39,'后三字'],[47,'末二字']]){
      const tags=a.spans.get(k)||[],other=b.spans.get(k)||[];
      const type=['动宾','状中','判断结构','偏正','叠字','名词性短语','谓语'].find(t=>tags.includes(t)&&other.includes(t));
      if(type){points+=3;notes.push(title+'皆可作'+type);}
    }
    return {points,notes};
  }
  function connection(upper,lower,upperAnalysis,lowerAnalysis){
    function cue(text,analysis,word){
      if(!text.includes(word))return false;
      if(arr(word).length>1)return true;
      return analysis.tokens.some(t=>t.w===word || (t.w==='逢君'&&word==='逢'));
    }
    for(const rule of rules.connections){
      const x=rule.upper.find(w=>cue(upper,upperAnalysis,w)),y=rule.lower.find(w=>cue(lower,lowerAnalysis,w));
      if(x&&y){
        const start=lower.indexOf(y);
        if(/[未不莫难岂何]/u.test(lower.slice(Math.max(0,start-3),start)))continue;
        return rule.name+'（'+x+'／'+y+'）';
      }
    }
    return '';
  }
  function search(opt){
    const input=normalize(opt.input).replace(/[。！？；，、]+$/u,''),pair=opt.mode!=='pattern';
    if(!input)throw Error(pair?'请输入七字原句或出句模式。':'请输入候选句模式。');
    const literal=pair&&SEVEN.test(input)&&!/^([平仄中上去入]{7}|[名动形数量代副介连助虚实中]{7})$/u.test(input);
    const source=literal?analyze(input):{tokens:[],spans:new Map()};
    const srcPattern=pair&&!literal?compile(input):null;
    if(srcPattern)for(const t of srcPattern.tests){
      if(t.tag){const tags=expand([t.tag]);source.tokens.push({...t,end:t.j,w:t.tag,tags});source.spans.set(t.i*8+t.j,tags);}
      else{const tags=forms.get(t.literal)||[];source.tokens.push({...t,end:t.j,w:t.literal,tags});source.spans.set(t.i*8+t.j,tags);}
    }
    let srcTones=literal?toneInfo(input).map(binary).join(''):arr(srcPattern?.tones||'中中中中中中中').map(t=>t==='中'?'中':t==='平'?'平':'仄').join('');
    if(pair&&opt.override){
      if(!/^[平仄中]{7}$/u.test(opt.override))throw Error('出句声式须为七位平、仄或中。');
      srcTones=opt.override;
    }
    const direction=opt.side==='lower'?'lower':opt.side==='upper'?'upper':srcTones[6]==='平'?'lower':srcTones[6]==='仄'?'upper':'';
    if(pair&&!direction)throw Error('句脚未定，请指定输入作上联或下联。');
    const target=pair?compile(opt.hard||''):compile([input,opt.hard||''].join(' '));
    const prefer=compile(opt.prefer||'');
    const srcRefs=literal?sourcesByLine.get(input)||[]:[];
    const sameWorks=new Set(srcRefs.map(r=>r.id));
    const srcAuthors=new Set(srcRefs.map(r=>normalize(works[r.id].author).replace(/^.*[：）]/u,'')));
    const original=[];
    for(const r of srcRefs){
      const w=works[r.id],pp=clauses(w.paragraphs[r.p]);
      if(pp.length===2 && pp.every(s=>SEVEN.test(s)) && !['古文观止','宋词','宋词三百首'].includes(volume(w.source))){
        const partner=pp[1-r.offset];if(!original.some(x=>x.text===normalize(partner)))original.push({text:normalize(partner),source:w.title,author:w.author});
      }
    }
    const out=[];let total=0;
    for(const row of rows){
      if(pair&&row.text===input)continue;
      if(pair&&row.tones[6]!== (direction==='upper'?'平':'仄'))continue;
      if(!toneTest(target.tones,row.info))continue;
      const refs=sourcesByLine.get(row.text);
      if(pair&&opt.noRepeat&&row.chars.some(c=>input.includes(c))&&literal)continue;
      const eligible=refs.find(r=>(!opt.book||volume(works[r.id].source)===opt.book)&&(!pair||!sameWorks.has(r.id))&&(!pair||!opt.otherAuthor||!srcAuthors.has(normalize(works[r.id].author).replace(/^.*[：）]/u,''))));
      if(!eligible)continue;
      // A duplicate edition of the same poem cannot slip past the different-work filter.
      if(pair&&refs.some(r=>sameWorks.has(r.id)))continue;
      let hits=0,miss=[],unknown=[];
      if(pair){
        for(const i of [1,3,5,6]){
          if(srcTones[i]==='中')continue;
          if(srcTones[i]==='？'||row.tones[i]==='？')unknown.push(NUM[i]);
          else if(flip(srcTones[i])===row.tones[i])hits++;
          else miss.push(NUM[i]);
        }
        if(opt.strict&&(miss.length||unknown.length))continue;
      }
      const ana=analyze(row.text);
      if(!check(target,row,ana))continue;
      const soft=prefer.tests.filter(t=>check({tests:[t]},row,ana)).length+(prefer.tones&&toneTest(prefer.tones,row.info)?1:0);
      const local=pair?pairedTags(source,ana):{points:0,notes:[]};
      const link=pair&&literal?(direction==='upper'?connection(input,row.text,source,ana):connection(row.text,input,ana,source)):'';
      const overlap=pair&&literal?row.chars.filter(c=>input.includes(c)).length:0;
      const score=soft*12+hits*3-miss.length*2-unknown.length+local.points-overlap*2+(link?(opt.rank==='link'?22:3):0);
      total++;
      out.push({score,row,eligible,notes:local.notes,link,miss,unknown,hits,soft});
      // Bound memory, especially for a seven-wildcard whole-corpus query.
      if(out.length===320)out.sort((a,b)=>b.score-a.score).splice(120);
    }
    const items=out.sort((a,b)=>b.score-a.score).slice(0,120).map(x=>{
      const w=works[x.eligible.id],{row,eligible}=x;
      return {text:row.text,original:eligible.original,tones:row.tones,notes:x.notes,link:x.link,miss:x.miss,unknown:x.unknown,hits:x.hits,soft:x.soft,
        work:w,paragraph:eligible.p,book:volume(w.source),editions:sourcesByLine.get(row.text).length};
    });
    return {items,total,direction,tones:srcTones,tokens:source.tokens.map(t=>t.w),original,sourceWork:srcRefs.length?works[srcRefs[0].id]:null};
  }
  return {add,search,normalize,analyze,compile,toneInfo,rows,works,tags:[...tagsKnown].sort()};
}
