import {makeEngine} from './engine.mjs';
async function read(path){
  const r=await fetch(path);
  if(!r.ok)throw Error('未能载入 '+path+'（'+r.status+'）');
  if(!path.endsWith('.gz'))return r.json();
  const data=await r.arrayBuffer();
  if(new Uint8Array(data)[0]!==31)return JSON.parse(new TextDecoder().decode(data));
  return new Response(new Blob([data]).stream().pipeThrough(new DecompressionStream('gzip'))).json();
}
const manifest=await read('data/manifest.json');
const defs=await Promise.all([read('data/dictionary.json.gz'),read('rules/lexicon.json'),read('rules/knowledge.json')]);
let engine=makeEngine(...defs), scope='';
async function select(next){
  if(scope===next)return;
  const fresh=makeEngine(...defs);
  for(const group of next==='all'?['core','tang','ci']:['core']){
    for(const file of manifest.groups[group].files)fresh.add(await read('data/'+file));
  }
  engine=fresh;scope=next;
}
let pending=Promise.resolve();
self.onmessage=({data})=>{
  pending=pending.then(async()=>{
    try{
      await select(data.opt.scope);
      const result=engine.search(data.opt);
      self.postMessage({id:data.id,result,size:engine.rows.length,tags:engine.tags,manifest});
    }catch(err){self.postMessage({id:data.id,error:err.message});}
  });
};
