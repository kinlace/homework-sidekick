# Homework Sidekick · 辅导锦囊

A skill for immigrant parents in Finland who can't read their child's Finnish or Swedish homework. The parent sends a photo. The skill explains the task in the parent's language and finds the real cause of each mistake: did the child not understand the Finnish, or not know the math? It ends with a short coaching card of guiding questions, so the parent helps the child think instead of giving the answer. It takes 5–10 minutes a night, and the child works on paper, not on a screen.

The tool is for parents, not children.

> 给在芬兰的移民家长用：拍下孩子的作业，用你的语言讲清楚题目在问什么、错在哪里，分清是没读懂芬兰语还是不会算，最后给一张今日辅导卡，教你一步步引导孩子自己想出来。家长每天 5–10 分钟，孩子在作业本上做，不用看屏幕。

## Ways to use it

The same skill folder ships in three forms. None of them needs a new app.

| Form | Where | How to install |
|---|---|---|
| ChatGPT plugin | `plugin/finland-homework-coach/` | See `chatgpt-plugin/SETUP.md` |
| Claude Skill | `skill/finland-homework-coach/` | Zip the folder, then Claude.ai → Settings → Capabilities → Skills → upload (code execution must be on) |
| Zero-install prompt | `site/prompt.txt` | Paste it as the first message of a new chat |

Ready-made zips are on the [landing page](https://claude.ai/artifact/1m8Adq2t7QzwyFmWL2wtMd).

## Layout

```
skill/finland-homework-coach/
  SKILL.md                               Workflow: family profile → read the homework / diagnose mistakes / variant problems / day 1-3-7 review / exam plan
  references/error-taxonomy.md           Six math error causes (R1 didn't understand the task … R6 checking and format)
  references/error-taxonomy-language.md  Five language-class error causes (V1–V5)
  references/parent-scripts.md           What to say: praise → ask → fall back
  references/finland-school.md           Finnish school system, grading, language classes, Wilma
  references/glossary-math-fi-zh.md      Finnish–Chinese math glossary
  scripts/make_worksheet.py              Printable A4 practice sheet (hints and answers on a tear-off page)
  scripts/make_review_ics.py             Calendar reminders for day 1/3/7 review
plugin/                                  ChatGPT plugin source (plugin.json + a synced copy of skills/)
site/                                    Landing page and the zero-install prompt
promo/src/                               Source for the promo video and images
demo/, examples/                         Fictional sample homework, cards and sheets
docs/                                    Pedagogy research notes
```

All homework shown in `demo/`, `examples/`, the landing page and the promo video is made up. It is not from any real child or textbook.

## Acknowledgements

The error-diagnosis and variant-problem rules (from v0.6.5) are adapted from the method behind [HabiKnow 勤知](https://app.habiknow.cn), shared by Sun Bin ([@Pliman](https://github.com/Pliman)). These rules cover carried-over errors, crossed-out corrections, asking the child when two causes are possible, choosing the problem type by error cause, setting difficulty by the child's state, picking a clean answer first and working the numbers backwards, and the "old habit" trap answer on the answer page.

错因诊断和变式出题的规则（0.6.5 起）参考了孙彬（[@Pliman](https://github.com/Pliman)）整理的勤知方法。

## Known limits

- Age: ChatGPT requires users to be 13+ and Claude 18+, so the tool is built for parents.
- No mistake log across chats yet. The family profile lives in a Project or in memory, and reviews rely on calendar reminders.
- `finland-school.md` and the glossary describe the general case and still need checking against more real homework.

## License

[MIT](LICENSE)
