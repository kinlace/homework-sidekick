# site/：辅导锦囊 落地页

纯静态页面，没有构建步骤，没有第三方脚本、字体或统计代码。可以直接双击打开（file://），也可以放到 GitHub Pages 或任何静态托管上。**目前还没有发布到任何地方。**

## 本地预览

```bash
# 方式一：直接用浏览器打开
open site/index.html

# 方式二：起一个本地服务器（更接近线上；视频检测会用 HEAD 请求）
cd site && python3 -m http.server 8000
# 然后打开 http://localhost:8000
```

手机效果：Chrome 开发者工具切到 375 × 812。深色模式跟随系统设置。

## 文件

| 文件 | 说明 |
|---|---|
| `index.html` | 落地页。CSS 和 JS 都写在页面里。提示词全文也嵌在页面里（`<pre id="promptText">`），因为 file:// 下读不到 `prompt.txt`。 |
| `prompt.txt` | 零安装提示词（2,853 字符），从 SKILL.md v0.6.0 浓缩。家长粘贴到新对话的第一条。 |
| `privacy.html` | 隐私说明，中文在上、英文在下，可用于 OpenAI 插件目录提交。 |
| `downloads/finland-homework-coach-chatgpt-plugin.zip` | ChatGPT 插件包，从 `dist/` 复制。 |
| `downloads/finland-homework-coach.zip` | Claude Skill 包，从 `dist/` 复制。 |
| `downloads/demo-harjoitus.html` | 示例 A4 变式小卷（虚构），从 `demo/` 复制，示例区的按钮链接到它。 |
| `downloads/demo-kertaus.ics` | 示例复习提醒（12/4、12/6、12/10），从 `demo/` 复制。 |
| `media/demo-homework.png` | 虚构作业"照片"，从 `demo/` 复制。示例区使用，同时是视频缺失时的封面兜底。 |

## 改了提示词以后

`prompt.txt` 和 `index.html` 里的那份要保持一致。改完 `prompt.txt` 后运行：

```bash
cd site && python3 - <<'EOF'
import re, html
p = open('prompt.txt', encoding='utf-8').read().rstrip('\n')
s = open('index.html', encoding='utf-8').read()
s = re.sub(r'(<pre class="prompt-text" id="promptText">).*?(</pre>)',
           lambda m: m.group(1) + html.escape(p, quote=False) + m.group(2), s, flags=re.S)
s = re.sub(r'(<span id="promptLen">)[^<]*', lambda m: m.group(1) + format(len(p), ','), s)
open('index.html', 'w', encoding='utf-8').write(s)
print(len(p), 'chars')
EOF
```

改了 Skill 以后，重新打包 `dist/` 里的两个 zip，再复制到 `downloads/`。

## 还是占位的东西

- **媒体文件**（另一个 agent 在做，放到 `media/` 下这些文件名即可，不用改代码）：
  - `promo.mp4`（1080×1920 竖版，约 40 秒）和 `promo-poster.png`。缺视频时，首屏显示封面图；封面图也缺时，显示 `demo-homework.png`，说明文字是"示例作业（虚构）"。视频能加载时才替换成播放器。
  - `img-1.png` … `img-4.png`（1080×1440）。缺哪张就隐藏哪张的图片框，卡片只留文字；四张都缺时改成两列纯文字卡片。只缺一部分时卡片高度会不齐，四张到齐后就整齐了。
- **联系邮箱**：`privacy.html` 里写的是 `[联系邮箱待填]`，提交插件目录前要填上。
- **网址**：页面里没有写死域名；`og:image` 用的是相对路径，微信分享卡片要显示图片的话，发布时最好改成完整的 https 地址。
- **下载大小**：按钮下写的"约 20 KB / 约 19 KB"是当前版本，zip 更新后要手动改。

## 已知限制

- 微信内置浏览器一般不能下载 zip，所以页面写明首次安装要用电脑浏览器。
- "复制"按钮先用 `document.execCommand('copy')`（微信里可用），再试 Clipboard API；都不行时会展开全文并全选，提示家长长按拷贝。没在真实的微信 iOS / Android 上测过。
- 微信 iOS 可能不预加载视频元数据。在 http(s) 下页面会用 HEAD 请求确认 `promo.mp4` 存在后再显示播放器；在 file:// 下只靠 `loadedmetadata` 事件。

## 在 claude.ai artifact 上的下载（2026-12-04）
artifact 的沙盒 iframe 不允许 `<a download>`，页面声明了 `downloads` + `assets` 能力，由页尾脚本调用 `downloads.save()`。
- .zip 不能当页面文件，只能用 `upload_asset` 存成 asset（`/_blob/<id>`）；.ics 存成 `downloads/demo-kertaus.ics.txt`。
- 每次发新版安装包：用 `upload_asset` 重新上传两个 zip，把新的 `/_blob/` 地址填进 index.html 里的 `VIEWER_SRC`，再发布 index.html。
- 别处托管或本地打开时没有 `window.claude`，链接照常下载。
