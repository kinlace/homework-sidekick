# 提交到 Meta Muse 连接器目录

入口：https://platform.muse.ai → Submit a connector（要用 Zhao 的 Meta 账户登录）。审核规则：https://platform.muse.ai/docs 。Users can also ask Muse to create a private custom connector to the server, without a directory review.

下面的表单字段是根据第三方文章整理的（Meta 没公开表单本身），以登录后实际看到的为准；没列到的字段先空着，告诉 Claude 再补。表单里的内容一律英文。

## Overview

- **Name**: Homework Sidekick
- **Website**: https://parentrecap.com/homework-sidekick/
- **Icon (512×512)**: `store/logo-512.png`（「」框住一个荧光词，没有文字；矢量图是 `store/src/logo.svg`）
- **Short description**: Finnish homework help for parents in Finland: printable practice sheets and phone calendar review reminders.
- **Description**:

  > For immigrant parents in Finland who can't read their child's Finnish or Swedish homework. After Muse explains a homework photo and finds the real cause of a mistake, Homework Sidekick turns that into two things a parent can use offline: a printable A4 practice sheet with the answers on a separate tear-off page, and phone calendar reminders to review the topic on day 1, 3 and 7. Before a test it can also make a mock exam: a link the parent forwards to the child, which opens a plain web page (no chat, no AI, no sign-in) where the child answers and checks the answers, or a printable version. Everyday homework stays on paper. This tool is for parents, not for children.

- **Example prompts**:
  1. "My son got this Finnish math word problem wrong. Make a printable practice sheet with three similar problems."
  2. "Set phone reminders so we review the word 'jäljellä' and borrowing in subtraction over the next week, at 19:00."
  3. "Make a practice sheet for these fractions mistakes, with the answers on a separate page for me."
- **Payments**: No
- **Privacy policy**: https://parentrecap.com/privacy/homework-coach/
- **Terms**: https://parentrecap.com/terms/homework-coach/
- **Support**: https://parentrecap.com/contact/

## Technical specs

- **Type**: Existing MCP
- **Endpoint**: https://homework-sidekick-mcp.parentrecap.workers.dev/mcp (Streamable HTTP)
- **Docs**: https://github.com/kinlace/homework-sidekick
- **Authentication**: None. The tools read no account and store no personal data, so there is nothing to sign in to.
- **Access requirements / test account**: None needed. Anyone can call the tools.
- **Tools** (both are writes in Muse's terms, not sensitive):
  - `make_practice_sheet`: takes practice problems the model has written (problem text in the school's language, answers, hints for the parent, and the wrong answer the child's earlier mistake would give) and returns a link to a printable A4 HTML sheet. The child's page has no answers; answers and hints are on a separate tear-off page. In mock exam mode it also returns a link to an answer page for the child, where the answers appear only after checking. It refuses a sheet where a trap answer equals the correct answer.
  - `make_review_calendar`: takes short review cards (topic, question, expected answer) and returns a link to an .ics file with 10-minute reminders on day 1, 3 and 7 at a Helsinki time the parent picks, at most three per evening, correct across daylight-saving changes.
  - Both only create a new file under a random key, readable only through the returned link, deleted after 24 hours. They read or change nothing else and contact no other service. The tool descriptions tell the model never to include the child's or anyone's name, school or class.

## Value beyond the browser（审核规则 1.2，英文填写）

> Muse can browse, but there is no website that turns a diagnosed homework mistake into a print-ready sheet or calendar reminders. Homework Sidekick produces files with a fixed, tested layout: the child's page never shows answers, keywords are glossed in the parent's language, and the answer page shows the wrong answer the child's earlier mistake would give, so the parent can spot it. The calendar file works in any phone calendar without an account and schedules spaced reviews (day 1, 3, 7) at a set Helsinki time, correctly across daylight-saving changes. Both are outcomes a parent uses offline, at the kitchen table. The mock exam page works without an account, and what the child types stays in that browser.

## 风险

规则 1.2 要求连接器比 Muse 自己浏览、自己写更好。生成文件这类工具，审核员可能认为 Muse 自己就能做，有被拒的可能。被拒也没有损失，主要是先把流程走一遍；Parent Recap 的托管连接器（kinlace/parent-recap#1151）更符合这条，做好以后再提交。
