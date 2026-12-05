# 中文读音控制：Kokoro 的中文读音 = jieba 分词 + pypinyin 逐词注音。
# 这里 (1) 加载项目词典 pronounce.zh.json，强制指定多音字读法；(2) 生成“实际会怎么读”的注音表供人工核对。
# 用法（在 src/ 下）：../.venv-kokoro/bin/python tools/zh_pron.py [slug ...]   → 写出 ../scripts/<slug>.pinyin.md
import json, os, sys, re
import jieba
from pypinyin import lazy_pinyin, pinyin, Style, load_phrases_dict
from pypinyin.contrib.tone_convert import tone3_to_tone

ROOT = os.path.abspath(os.path.join(os.path.dirname(__file__), '..'))
DICT = os.path.join(ROOT, 'pronounce.zh.json')

def setup(slug=None):
    """把读音词典装进 jieba 和 pypinyin：全局的 src/pronounce.zh.json，加上该视频自己的 videos/<slug>/pronounce.zh.json。
    词典格式：{"变干": "bian4 gan1"}（5 为轻声）"""
    d = {}
    for f in [DICT] + ([os.path.join(ROOT, 'videos', slug, 'pronounce.zh.json')] if slug else []):
        if os.path.exists(f):
            d.update({k: v for k, v in json.load(open(f, encoding='utf8')).items() if not k.startswith('_')})
    for w, py in d.items():
        jieba.add_word(w, freq=10 ** 7)
        load_phrases_dict({w: [[tone3_to_tone(p.replace('5', ''))] for p in py.split()]})
    return d

def reading(text):
    """返回 [(词, [带调拼音...])]，与 Kokoro 实际使用的注音一致"""
    out = []
    for seg in re.findall(r'[一-鿿]+|[^一-鿿]+', text):
        if re.match(r'[一-鿿]', seg[0]):
            for w in jieba.lcut(seg, cut_all=False):
                out.append((w, lazy_pinyin(w, style=Style.TONE3, neutral_tone_with_five=True)))
        else:
            out.append((seg, None))
    return out

def heteronyms(ch):
    return sorted(set(pinyin(ch, style=Style.TONE3, heteronym=True, neutral_tone_with_five=True)[0]))

if __name__ == '__main__':
    import cn2an
    slugs = sys.argv[1:] or sorted(os.listdir(os.path.join(ROOT, 'videos')))
    for slug in slugs:
        p = os.path.join(ROOT, 'videos', slug, 'script.json')
        if not os.path.exists(p): continue
        script = json.load(open(p, encoding='utf8'))
        setup(slug)
        lines = [f'# {slug} 注音表（Kokoro 实际读法）', '', '加粗的是多音字，括号里是它的其他读音。读错的词写进 `src/pronounce.zh.json` 后重新生成。', '']
        flat = []
        for s in script['sentences']:
            text = cn2an.transform(s.get('say') or s['text'], 'an2cn')
            parts = []
            for w, pys in reading(text):
                if pys is None: parts.append(w.strip()); continue
                for ch, py in zip(w, pys):
                    alts = [a for a in heteronyms(ch) if a != py]
                    if alts:
                        parts.append(f'**{ch}{py}**({"/".join(alts)})'); flat.append((s['id'], w, ch, py, alts))
                    else: parts.append(f'{ch}{py}')
                parts.append(' ')
            lines += [f'**{s["id"]}** ' + ''.join(parts).strip(), '']
        os.makedirs(os.path.join(ROOT, 'videos', slug, 'build'), exist_ok=True)
        open(os.path.join(ROOT, 'videos', slug, 'build', f'{slug}.pinyin.md'), 'w', encoding='utf8').write('\n'.join(lines))
        print(f'== {slug}: {len(flat)} 个多音字')
        for sid, w, ch, py, alts in flat: print(f'  {sid} {w}: {ch}={py}  (其他: {",".join(alts)})')
