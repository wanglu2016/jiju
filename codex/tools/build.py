"""Build the offline corpus using pinned upstream snapshots. Python 3.10+."""
import argparse
import concurrent.futures
import gzip
import json
import re
import urllib.parse
import urllib.request
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
POETRY = "b8594f81a89752241442f2ce267d6f66f96704ee"
RHYME = "ff0e9c13fb037c43e0eaa5dc929c0fe4fa2ffb18"
OPENCC = "1a06fa49541db0e24bebd6a314e4500957b28ad2"
volumes = {"tang300":"蒙学/tangshisanbaishou.json","qian":"蒙学/qianjiashi.json",
           "ci300":"宋词/宋词三百首.json","guwen":"蒙学/guwenguanzhi.json"}
volumes.update({f"t{i}":f"全唐诗/poet.tang.{i}.json" for i in range(0,58000,1000)})
volumes.update({f"c{i}":f"宋词/ci.song.{i}.json" for i in range(0,22000,1000)})
parts = re.compile(r"[，。！？；：、,.!?;:\n]+")
seven = re.compile(r"[\u3400-\u9fff\U00020000-\U0002ffff]{7}")
def compact(obj):
    return json.dumps(obj,ensure_ascii=False,separators=(",",":"))
def dump(name, obj):
    raw = compact(obj).encode()
    (ROOT/"data"/name).write_bytes(gzip.compress(raw,compresslevel=8,mtime=0) if name.endswith(".gz") else raw)
def fetch(item):
    key,url = item
    path = cache/key
    if not path.exists():
        for attempt in range(3):
            try:
                path.write_bytes(urllib.request.urlopen(url,timeout=60).read())
                break
            except OSError:
                if attempt==2: raise
def raw(repo,rev,path):
    return f"https://raw.githubusercontent.com/{repo}/{rev}/"+urllib.parse.quote(path)
def flatten(obj):
    if isinstance(obj,list):
        for row in obj: yield from flatten(row)
    elif "paragraphs" in obj:
        if all(isinstance(p,str) for p in obj["paragraphs"]): yield obj
        else:
            for sub in obj["paragraphs"]:
                yield dict(obj,subchapter=obj["chapter"]+"·"+sub["subchapter"],paragraphs=sub["paragraphs"])
    else: yield from flatten(obj["content"])
def build():
    urls = {k:raw("chinese-poetry/chinese-poetry",POETRY,v) for k,v in volumes.items()}
    urls["TS"] = raw("BYVoid/OpenCC",OPENCC,"data/dictionary/TSCharacters.txt")
    urls["rhyme.json"] = raw("charlesix59/chinese_word_rhyme",RHYME,"data/Pingshui_Rhyme.json")
    with concurrent.futures.ThreadPoolExecutor(max_workers=8) as pool: list(pool.map(fetch,urls.items()))
    conv = {}
    for row in (cache/"TS").read_text().splitlines():
        if not row or row.startswith("#"): continue
        a,b = row.split("\t")[:2]; b=b.split()[0]
        if len(a)==len(b)==1 and a!=b: conv[a]=b
    norm = str.maketrans(conv)
    rhyme=json.loads((cache/"rhyme.json").read_bytes())
    sound={}
    for tone,groups in rhyme.items():
        for group,chars in groups.items():
            for ch in chars:
                if len(ch)==1:
                    ch=ch.translate(norm)
                    sound.setdefault(ch,set()).add("平" if "平" in tone else tone[0])
    dump("dictionary.json.gz",{"convert":conv,"sound":{k:"".join(sorted(v)) for k,v in sound.items()}})
    manifest={"revision":POETRY,"sources":volumes,"groups":{}}
    def export(group, keys):
        work_count=line_count=0
        files=[]; batch=[]; size=0
        def flush():
            fn=f"{group}-{len(files):02}.json.gz"
            dump(fn,batch); files.append(fn); batch.clear()
        for key in keys:
            obj=json.loads((cache/key).read_bytes())
            for rownum,row in enumerate(flatten(obj)):
                author = (row.get("author") or "佚名").strip()
                title = row.get("title") or row.get("subchapter") or row.get("chapter") or row.get("rhythmic") or "无题"
                pars=row["paragraphs"]
                lines=[w.strip(' “”，‘’「」『』《》”"') for para in pars for w in parts.split(para) if w.strip()]
                count=sum(bool(seven.fullmatch(w)) for w in lines)
                if not count: continue
                record=[key,rownum,author,title,pars]
                batch.append(record); size+=sum(map(len,pars)); line_count+=count;work_count+=1
                if size>160000:flush();size=0
        if batch:flush()
        manifest["groups"][group]={"files":files,"works":work_count,"occurrences":line_count}
    export("core",list(volumes)[:4])
    export("tang",[k for k in volumes if re.fullmatch(r"t\d+",k)])
    export("ci",[k for k in volumes if re.fullmatch(r"c\d+",k)])
    dump("manifest.json",manifest)
    for k,v in manifest["groups"].items(): print(k,v["works"],v["occurrences"],len(v["files"]))
if __name__=="__main__":
    cli=argparse.ArgumentParser()
    cli.add_argument("--cache",type=Path,default=ROOT/".cache")
    cache=cli.parse_args().cache
    cache.mkdir(parents=True,exist_ok=True)
    build()
