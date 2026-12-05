# 一次加载 Whisper 模型，转写多个音频：<whisper 的 python> tools/whisper_batch.py medium a.wav b.wav …
import sys, whisper
m = whisper.load_model(sys.argv[1])
for f in sys.argv[2:]:
    r = m.transcribe(f, language='zh', fp16=False)
    print(f.split('/')[-1], '=>', r['text'].strip(), flush=True)
