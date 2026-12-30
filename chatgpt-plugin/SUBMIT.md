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

`show_tutoring_card`：readOnlyHint true，destructiveHint false，openWorldHint false。

- readOnlyHint true: "The tool only checks the text of the tutoring card and returns it for display in the chat. It stores, changes and logs nothing."
- destructiveHint false: "It changes nothing, so there is nothing to delete or overwrite."
- openWorldHint false: "It contacts no other service or person. The widget loads nothing from the network; a link opens, or a choice is sent to the chat, only when the parent taps it."

另外两个工具的标注相同：readOnlyHint false，destructiveHint false，openWorldHint false。

- readOnlyHint false: "The tool writes one generated file (an HTML worksheet or an .ics calendar) to our own storage and returns a link to it."
- destructiveHint false: "It only creates a new file under a new random key. It never changes or deletes anything that already exists; files expire on their own after 24 hours."
- openWorldHint false: "It does not post, send or publish anything to other people or services. The file is reachable only through the unguessable link returned to the user, and is deleted after 24 hours."

## 提交前核对工具

先部署服务器，再在表单的 MCP 一栏扫描工具，确认列出三个：`make_practice_sheet`、`make_review_calendar`、`show_tutoring_card`。卡片工具只给 `User-Agent` 以 `openai-mcp/` 开头的请求看；扫描结果里没有它，就先查扫描用的 `User-Agent`，加进 `mcp-server/src/card.ts` 的 `drawsCards`，不要直接提交。

## 演示视频

https://parentrecap.com/media/homework-sidekick-demo.mp4 ，76 秒，已写进 `plugin.json` 的 `review.demo_recording_url`。内容：在网页版 ChatGPT 里用英文提问，ChatGPT 诊断 52 − 27 算成 35 的借位错误，调用 `make_practice_sheet` 生成练习纸并打开（答案页是英文）；再调用 `make_review_calendar`，显示第 1、3、7 天的具体日期。录制时服务器以自定义 MCP 服务器的方式接入（2026-12-09）。

## 服务器地址不能改

一个插件发布后，MCP 服务器的地址（协议、域名、端口）不能再改，改了就要作为新插件重新提交。
