# 在 ChatGPT 里创建「芬兰伴学教练」GPT

需要 ChatGPT Plus 或更高套餐才能创建 GPT；建好后，免费用户也可以使用（有次数限制）。

1. 打开 https://chatgpt.com/gpts/editor ，切到 **Configure（配置）**。
2. **Name**：芬兰伴学教练 · Finland Homework Coach
3. **Description**：帮在芬兰的家长看懂芬兰语作业和 Wilma，诊断错题，出变式小卷，安排 1/3/7 天复习。家长每天 5–10 分钟。
4. **Instructions**：粘贴 `instructions.txt` 的全部内容（约 4,400 字符，在 8,000 字符上限内）。
5. **Conversation starters**：
   - 📷 我拍了孩子批改过的数学卷子，帮我看看错在哪
   - 📩 帮我看懂老师在 Wilma 上发的这条消息
   - 📅 孩子下周三考试，帮我排个复习计划
   - 🌙 给我今晚 5 分钟的辅导卡片
6. **Knowledge**：上传 `skill/finland-homework-coach/` 里的这 7 个文件：
   - `references/error-taxonomy.md`
   - `references/error-taxonomy-language.md`
   - `references/parent-scripts.md`
   - `references/finland-school.md`
   - `references/glossary-math-fi-zh.md`
   - `scripts/make_worksheet.py`
   - `scripts/make_review_ics.py`
7. **Capabilities**：勾选 **Code Interpreter & Data Analysis**（验算答案、生成打印小卷和日历文件都要用）。Web Search 和图像生成可以不开。
8. 右上角 **Create**，分享范围先选 **Anyone with the link**，在家长群里小范围试用；稳定后再考虑发布到 GPT Store。
