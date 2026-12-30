# Homework Sidekick

Everyday homework help for parents whose children go to school in Finland but who can't read the Finnish or Swedish homework themselves.

Send a photo of the homework, a marked test, a textbook page or a message from the teacher, or paste the text. In the parent's own language, Claude then:

- explains what the task asks,
- suggests the likely cause of each mistake: the wording of the task or the subject itself,
- writes a short card with one thing to do tonight,
- makes a link to a practice page with 3 similar problems, which the parent can forward to the child,
- makes a mock exam from the teacher's handout before a test, and calendar reminders for reviews on day 1, 3 and 7.

The person using Claude is always the parent. The practice page is a plain web page with no chat, no AI, no sign-in and no analytics.

## Try it

- Send a photo of the homework, with no message, or add "Look at this photo: check the homework or help us get ready for the test, and tell me how to help tonight."
- "Help me understand this message from the teacher. Do I need to reply?"
- "My child has a test next week. Here's the teacher's handout: make a practice test."

## What it runs, sends and fetches

- **Skill** (`skills/finland-homework-coach/`): instructions and reference notes in plain text. The skill's instructions are written in Chinese; it replies in the parent's language.
- **Remote MCP server** (`https://homework-sidekick-mcp.parentrecap.workers.dev/mcp`, no sign-in), with these tools:
  - `make_practice_sheet` receives the practice questions, answers and hints that Claude wrote, and returns links to a web page and a printable sheet.
  - `make_review_calendar` receives short review cards, a start day and a time, and returns a link to an `.ics` calendar file.
  - `show_tutoring_card` (ChatGPT only) receives the text of the evening's tutoring card and shows it with buttons. The server doesn't keep it.
- **Two Python scripts** (`skills/finland-homework-coach/scripts/`): used only if the server can't be reached. They write the same sheet and calendar as local files, use the standard library only and make no network requests.

Photos and chats are not sent to the server. It deletes the files it makes after 24 hours. The tool descriptions tell Claude to leave out names, schools and classes.

[Privacy policy](https://parentrecap.com/privacy/homework-coach/) · [Terms](https://parentrecap.com/terms/homework-coach/) · [Support](https://parentrecap.com/contact/) · [Source code](https://github.com/kinlace/homework-sidekick) (MIT)
