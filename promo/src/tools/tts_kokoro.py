# 本地神经语音（Kokoro，离线运行）：逐句合成到 videos/<slug>/build(-<lang>)/tts/<id>.wav。
# 脚本里把 voice 写成 "kokoro:<音色>"（如 kokoro:zf_xiaoyi、kokoro:af_heart）即启用，build.mjs 会自动调用本文件。
# 手动用法（在 src/ 下）：../.venv-kokoro/bin/python tools/tts_kokoro.py <slug> [--lang en] [--only s1,s2]
import argparse, json, os, subprocess, tempfile
import numpy as np, soundfile as sf
from kokoro import KPipeline

ROOT = os.path.abspath(os.path.join(os.path.dirname(__file__), '..'))
ap = argparse.ArgumentParser()
ap.add_argument('slug'); ap.add_argument('--lang', default='zh'); ap.add_argument('--only', default='')
a = ap.parse_args()
vdir = os.path.join(ROOT, 'videos', a.slug)
script = json.load(open(os.path.join(vdir, 'script.json' if a.lang == 'zh' else f'script.{a.lang}.json'), encoding='utf8'))
voice = script['voice'].split(':', 1)[1]
speed = float(script.get('speed', 1.0))
out = os.path.join(vdir, 'build' if a.lang == 'zh' else f'build-{a.lang}', 'tts')
os.makedirs(out, exist_ok=True)
only = set(filter(None, a.only.split(',')))
if voice[0] == 'z':
    import sys; sys.path.insert(0, os.path.dirname(__file__))
    import zh_pron; zh_pron.setup(a.slug)  # 项目读音词典：纠正多音字
pipe = KPipeline(lang_code=voice[0], repo_id='hexgrad/Kokoro-82M')  # 音色首字母即语言：a/b 英语，z 中文
en_pipe = en_voice = None
def synth(p, text, v, sp):
    return np.concatenate([np.asarray(x) for _, _, x in p(text, voice=v, speed=sp)])
def trim(a, thr=0.012, pad=0.02):
    idx = np.where(np.abs(a) > thr)[0]
    return a if not len(idx) else a[max(0, idx[0] - int(pad * 24000)):idx[-1] + int(pad * 24000)]
rms = lambda a: float(np.sqrt((a[np.abs(a) > 0.01] ** 2).mean()))
for s in script['sentences']:
    if only and s['id'] not in only: continue
    sp = float(s.get('speed', speed))
    if s.get('say_parts'):
        # 同一个中文音色读完整句：字符串走中文注音，{"ph": …} 直接给音素（中文注音拼不出的外来音，如 Chat）
        g = lambda t: (lambda r: r[0] if isinstance(r, tuple) else r)(pipe.g2p(t))
        toks = ''.join(g(p) if isinstance(p, str) else p['ph'] for p in s['say_parts'])
        audio = np.concatenate([np.asarray(r.audio) for r in pipe.generate_from_tokens(tokens=toks, voice=voice, speed=sp)])
    elif s.get('parts'):
        # 中英混读：中文段用中文音色，英文词（AI、ChatGPT）用英语管线 + 混合音色合成，去掉首尾静音后按 pause 拼接
        if en_pipe is None:
            en_pipe = KPipeline(lang_code='a', repo_id='hexgrad/Kokoro-82M')
            mixv = lambda spec: sum(en_pipe.load_voice(n) * float(w) for n, w in (x.split(':') for x in spec.split(',')))  # 混合音色：'af_heart:0.75,zf_xiaoyi:0.25'
        segs = [(trim(synth(pipe, p['zh'], voice, sp)) if 'zh' in p else trim(synth(en_pipe, p['en'], mixv(p.get('voice') or script.get('en_voice', 'af_heart:1')), float(p.get('speed', sp))), 0.004, 0.05), p) for p in s['parts']]
        ref = np.mean([rms(a) for a, p in segs if 'zh' in p])
        out_a = []
        for a, p in segs:
            if 'en' in p: a = a * (ref / rms(a))
            out_a += [a, np.zeros(int(float(p.get('pause', 0)) * 24000), dtype=a.dtype)]
        audio = np.concatenate(out_a)
    else:
        audio = synth(pipe, s.get('say') or s['text'], voice, sp)  # say：纠正数字、多音字读法
    with tempfile.NamedTemporaryFile(suffix='.wav', delete=False) as f: tmp = f.name
    sf.write(tmp, audio, 24000)
    subprocess.run(['ffmpeg', '-y', '-loglevel', 'error', '-i', tmp, '-ar', '44100', '-ac', '1', '-c:a', 'pcm_s16le', os.path.join(out, f"{s['id']}.wav")], check=True)
    os.unlink(tmp)
    print(f"{s['id']}  {len(audio)/24000:.2f}s", flush=True)
