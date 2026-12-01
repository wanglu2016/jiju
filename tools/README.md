# 数据生成脚本

所有数据都可以从 chinese-poetry 原始仓库重新生成。中间文件放在仓库外的 `build/` 目录（不入库）。

## 准备

```
pip install opencc tshet-uinh
git clone --depth 1 --filter=blob:none --sparse https://github.com/chinese-poetry/chinese-poetry.git ../cp
cd ../cp && git sparse-checkout set 全唐诗 宋词 蒙学 && cd -
mkdir -p ../build
```

## 运行顺序

| 步骤 | 命令 | 输入 | 输出 |
| --- | --- | --- | --- |
| 1 语料 | `python3 tools/01_corpus.py ../cp . ../build` | chinese-poetry | `data/corpus/poems_*.tsv`、`build/lines7.tsv`、`build/lines5.tsv` |
| 1b 辅助 | `python3 tools/01b_aux.py ../cp ../build` | chinese-poetry | 名句表、名家表、繁简字表 |
| 2 字调 | `python3 tools/02_tones.py . ../build` | 《广韵》（tshet-uinh） | `data/lexicon/tones.tsv`、`build/lines_tone.tsv` |
| 3 统计 | `python3 tools/03_stats.py . ../build` | 种子表、律诗中二联 | `data/lexicon/` 下的门类分布、分位门类、字对、词对、二字词、门类矩阵 |
| 3b 专名 | `python3 tools/03b_names.py . ../build` | 专名种子表、律诗中二联 | `data/lexicon/names.tsv` |
| 4 网页数据 | `node tools/04_build.js . ../build` | 以上全部 | `assets/db/` |

## 其他

- `node tools/jiju.js <诗句或模式> [--严] [--集唐] [--不同作者] [--查句] [--n 20]`：命令行版。
- `JIJU_BUILD=../build node tools/eval.js [--严] [--全] [--n 300]`：回找测试。留出的诗（id 能被 50 整除）不参与第 3 步统计。
- 改了 `data/lexicon/class_seeds.txt`（门类种子表）后，重跑第 3、4 步；改了 `name_seeds.txt`（专名种子表）后，重跑第 3b、4 步。
