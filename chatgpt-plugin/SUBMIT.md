# 提交到 ChatGPT 插件目录

入口：https://platform.openai.com/plugins → Upload new or existing plugin。项目要用全球数据驻留（不能选 EU），发布者身份要先在 https://platform.openai.com/settings/organization/general 验证。

列表信息、隐私/条款/网站/支持链接、5 个正面和 3 个反面审核用例、发布国家和更新说明都写在 `plugin/finland-homework-coach/plugin.json` 里，上传压缩包后表单会自动读出来。表单里还要手填的：

## 域名验证

表单会给一串验证码，要放在 `https://homework-sidekick-mcp.parentrecap.workers.dev/.well-known/openai-apps-challenge`。在 `mcp-server/` 里运行：

```sh
npx wrangler secret put OPENAI_APPS_CHALLENGE   # 粘贴验证码
```

不用重新部署，几秒后生效。验证通过后可以留着，也可以用 `npx wrangler secret delete OPENAI_APPS_CHALLENGE` 删掉。

## 工具标注的理由（英文填写）

两个工具的标注相同：readOnlyHint false，destructiveHint false，openWorldHint false。

- readOnlyHint false: "The tool writes one generated file (an HTML worksheet or an .ics calendar) to our own storage and returns a link to it."
- destructiveHint false: "It only creates a new file under a new random key. It never changes or deletes anything that already exists; files expire on their own after 24 hours."
- openWorldHint false: "It does not post, send or publish anything to other people or services. The file is reachable only through the unguessable link returned to the user, and is deleted after 24 hours."

## 演示视频

审核员能打开的视频链接，展示在 ChatGPT 里跑正面用例 1 和 2（练习纸链接、复习日历链接都要点开）。

## 服务器地址不能改

一个插件发布后，MCP 服务器的地址（协议、域名、端口）不能再改，改了就要作为新插件重新提交。
