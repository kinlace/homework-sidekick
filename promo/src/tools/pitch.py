# 量一句话结尾的音高走向（自相关法，只用 numpy）：python tools/pitch.py a.wav b.wav …
# 输出最后约 0.5 秒有声段的 F0 序列（Hz）、首尾差（半音）。问句结尾明显下坠（负很多）听起来就不像在问。
import sys, numpy as np, soundfile as sf
def f0_track(x, sr, hop=0.01, win=0.04, lo=120, hi=500):
    n = int(win * sr); h = int(hop * sr); out = []
    for i in range(0, len(x) - n, h):
        w = x[i:i + n] * np.hanning(n); e = float(np.sqrt((w ** 2).mean()))
        if e < 0.01: out.append((i / sr, 0.0)); continue
        ac = np.correlate(w, w, 'full')[n - 1:]; ac /= ac[0] + 1e-9
        a, b = int(sr / hi), int(sr / lo); k = a + int(np.argmax(ac[a:b]))
        out.append((i / sr, sr / k if ac[k] > 0.45 else 0.0))
    return out
for f in sys.argv[1:]:
    x, sr = sf.read(f); x = x if x.ndim == 1 else x[:, 0]
    tr = [(t, p) for t, p in f0_track(x, sr) if p > 0]
    end = tr[-1][0]; tail = [(t, p) for t, p in tr if t > end - 0.5]
    ps = np.array([p for _, p in tail]); med = np.median([p for _, p in tr])
    q = max(3, len(ps) // 4); a, b = np.median(ps[:q]), np.median(ps[-q:])
    print(f"{f.split('/')[-1]:14s} 全句中位 {med:5.0f}Hz  尾段 {a:4.0f}→{b:4.0f}Hz  {12*np.log2(b/a):+5.1f} 半音  末尾相对全句 {12*np.log2(b/med):+5.1f} 半音 | " + ' '.join(f'{p:.0f}' for p in ps[::3]))
