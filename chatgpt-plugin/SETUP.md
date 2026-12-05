# 在 ChatGPT 里安装「辅导锦囊」插件

OpenAI 正在退役 Custom GPT（标准退役日期 2026-12-11），个人账号已经不能新建 GPT。现在的做法是 **Plugin**：一个插件里装一个或多个 Skill，格式和 Claude Skill 相同，所以同一份 SKILL.md 两边通用。

## 安装（每个家长自己做一次，约 1 分钟）
1. 打开 https://chatgpt.com/plugins
2. 右上角 **Add → Upload plugin archive**
3. 上传 `dist/finland-homework-coach-chatgpt-plugin.zip`，点 **Add plugin**
4. 在插件页点 **Install plugin**

## 使用
在对话框里输入 `@辅导锦囊`，附上作业照片，说一句要什么。例如："这是孩子今天的数学作业，帮我看看哪里错了、今晚怎么讲"。

## 分享
- 个人账号（Free / Go / Plus / Pro）的插件页面目前没有分享选项，只能把 zip 发给其他家长自己上传。
- Business / Enterprise 工作区可以在插件的 ••• 菜单里分享给工作区成员。
- 想让所有人在插件目录里搜到，需要提交到公开目录并通过 OpenAI 审核：https://developers.openai.com/plugins/deploy/submission

## 包结构
```
finland-homework-coach/
  plugin.json                     插件信息（名称、简介、推荐提问）
  skills/finland-homework-coach/  与 Claude Skill 完全相同的文件夹
```
更新 Skill 后，重新打包并在插件设置页上传新版本。
