# 在 ChatGPT 里安装「辅导锦囊」插件

OpenAI 正在退役 Custom GPT（标准退役日期 2026-12-11），个人账号已经不能新建 GPT。现在的做法是 **Plugin**：一个插件里装一个或多个 Skill，格式和 Claude Skill 相同，所以同一份 SKILL.md 两边通用。

## 安装（每个家长自己做一次，约 1 分钟）
1. 打开 https://chatgpt.com/plugins
2. 右上角 **Add → Upload plugin archive**
3. 上传 `dist/finland-homework-coach-chatgpt-plugin.zip`，点 **Add plugin**
4. 在插件页点 **Install plugin**

## 使用
在对话框里输入 `@Homework Sidekick`，附上作业照片，说一句要什么。例如："这是孩子今天的数学作业，帮我看看哪里错了、今晚怎么讲"。

## 分享
- 个人账号（Free / Go / Plus / Pro）的插件页面目前没有分享选项，只能把 zip 发给其他家长自己上传。
- Business / Enterprise 工作区可以在插件的 ••• 菜单里分享给工作区成员。
- 想让所有人在插件目录里搜到，需要提交到公开目录并通过 OpenAI 审核：https://developers.openai.com/plugins/deploy/submission

## 练习纸和复习日历工具（MCP 服务器）
从 0.7.0 起，插件声明了我们自己的 MCP 服务器（`mcp-server/`，在 Cloudflare Workers 上），提供两个工具：`make_practice_sheet`（A4 练习纸）和 `make_review_calendar`（第 1/3/7 天复习提醒 .ics）。手机上没有代码沙盒也能拿到文件：工具返回一个 24 小时内有效的下载链接。不用登录，不存名字。从 0.13.0 起，ChatGPT 里还有第三个工具 `show_tutoring_card`，把今日辅导卡、练习链接和选项显示成一张可以点的卡片；服务器不保存卡片内容。服务器连不上时，Skill 退回到自带的脚本，再不行就给纯文本清单。

服务器地址写在 `plugin/finland-homework-coach/mcp.json`，只有这一处：`https://homework-sidekick-mcp.parentrecap.workers.dev/mcp`（Cloudflare 免费账户，workers.dev 子域名 `parentrecap`）。地址变了就改这一处，再重新打包。

## 包结构
```
finland-homework-coach/
  plugin.json                     插件信息（名称、版本、简介、推荐提问）
  mcp.json                        MCP 服务器声明（练习纸和复习日历工具）
  assets/logo.png
  skills/finland-homework-coach/  与 Claude Skill 完全相同的文件夹
  .claude-plugin/plugin.json      Claude 插件用的清单（不放进 ChatGPT 包）
```

## 打包
更新 Skill 或 `mcp.json` 后，在仓库根目录运行，再在插件设置页上传新版本：

```sh
mkdir -p dist && rm -f dist/finland-homework-coach-chatgpt-plugin.zip
(cd plugin && zip -r -X ../dist/finland-homework-coach-chatgpt-plugin.zip finland-homework-coach -x '*/.claude-plugin/*' '*.DS_Store')
```
