const $=id=>document.getElementById(id);
const node=(type,txt,cls)=>{const n=document.createElement(type);if(txt!==undefined)n.textContent=txt;if(cls)n.className=cls;return n;};
const worker=new Worker(new URL('./worker.mjs',import.meta.url),{type:'module'});
let mode='pair',id=0,page=0,last=null;
const values={pair:'神女生涯原是梦',pattern:'中平中仄中平平 5=副 6-7=动宾'};
function run(){
  const opt={mode,input:$('input').value};
  for(const key of ['scope','side','rank','hard','prefer','override'])opt[key]=$(key).value.trim();
  for(const key of ['strict','noRepeat','otherAuthor'])opt[key]=$(key).checked;
  ++id;last=null;page=0;$('count').textContent=opt.scope==='all'?'正在检索扩展库…':'正在检索…';
  $('analysis').replaceChildren();$('cards').replaceChildren();$('more').hidden=true;
  worker.postMessage({id,opt});
}
function change(next,submit=true){
  values[mode]=$('input').value;mode=next;
  for(const key of ['pair','pattern'])$(key).setAttribute('aria-pressed',key===mode);
  $('input').value=values[mode];$('prompt').textContent=mode==='pair'?'输入七字出句，或描述出句的模式':'输入想找的七字句模式';
  $('resultTitle').textContent=mode==='pair'?'候选对句':'符合模式的原句';
  for(const n of document.querySelectorAll('.paironly'))n.hidden=mode!=='pair';
  $('examples').replaceChildren(node('small','试一试'));
  const examples=mode==='pair'?['神女生涯原是梦','落花时节又逢君','万里悲秋常作客']:['中平中仄中平平 5=副 6-7=动宾','中仄中平中中仄','1-2=人物 5=字「原」','5-6=叠字'];
  for(const e of examples){
    const b=node('button',e);b.type='button';b.onclick=()=>{$('input').value=e;run();};$('examples').append(b);
  }
  if(submit)run();
}
function paint(){
  const {result,manifest}=last;
  for(const item of result.items.slice(page,page+10)){
    const section=node('article',undefined,'card');
    section.append(node('h3',item.original),node('p',item.work.author+'《'+item.work.title+'》 · '+item.book));
    const why=[];
    if(mode==='pair'){
      why.push(item.hits+' 处反声');
      if(item.miss.length)why.push('同声位 '+item.miss.join('、'));
      if(item.unknown.length)why.push('待读位 '+item.unknown.join('、'));
      if(item.link)why.push(item.link);
    }
    why.push(...item.notes.slice(0,3));if(item.soft)why.push('命中偏好 '+item.soft+' 项');
    section.append(node('p',item.tones+'　'+why.join(' · ')));
    const d=node('details');d.append(node('summary','看原文与依据'));
    const ctx=item.work.paragraphs;
    const body=node('div');
    for(const [i,line] of ctx.entries()){
      const p=node('p',line);if(i===item.paragraph)p.style.color='var(--ink)';body.append(p);
    }
    if(item.notes.length)body.append(node('p',item.notes.join('；')));
    const url='https://github.com/chinese-poetry/chinese-poetry/blob/'+manifest.revision+'/'+manifest.sources[item.work.source].split('/').map(encodeURIComponent).join('/');
    const a=node('a','上游底本 ↗');a.href=url;a.target='_blank';a.rel='noopener';
    body.append(a);d.append(body);section.append(d);$('cards').append(section);
  }
  page+=10;$('more').hidden=page>=result.items.length;
}
worker.onmessage=({data})=>{
  if(data.id!==id)return;
  if(data.error){$('count').textContent='';$('analysis').textContent=data.error;return;}
  last=data;const {result,size,tags}=data;
  $('count').textContent='在 '+size.toLocaleString()+' 句中找到 '+result.total.toLocaleString()+' 句'+(result.total>120?' · 列前 120 句':'');
  const a=$('analysis');
  if(mode==='pair'){
    a.append(node('div',(result.direction==='upper'?'输入作上联':'输入作下联')+' · '+result.tones+'　'+result.tokens.join('／')));
    if(result.sourceWork)a.append(node('div','出句见 '+result.sourceWork.author+'《'+result.sourceWork.title+'》'));
    if(result.original.length)a.append(node('div','原作邻句　'+result.original.map(x=>x.text).join('／')));
  }
  if(!result.total)a.append(node('p','没有命中。可放宽一个位置、取消严格反声，或扩大搜索范围。'));
  $('tags').textContent='可查词类及结构 · '+tags.join('、');
  paint();
};
worker.onerror=()=>{$('count').textContent='载入失败，请刷新页面重试。';};
$('pair').onclick=()=>change('pair');$('pattern').onclick=()=>change('pattern');
$('search').onsubmit=e=>{e.preventDefault();run();};$('more').onclick=paint;
for(const key of ['scope','side','rank','strict','noRepeat','otherAuthor'])$(key).onchange=run;
change('pair',false);run();
