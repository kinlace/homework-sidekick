# Homework Sidekick MCP server: tool documentation

For directory reviewers and developers. Homework Sidekick helps parents coach their child through schoolwork in a language they may not read well. The assistant explains the homework and writes practice problems or review cards itself; two tools turn that into files and a web page the parent forwards to the child. In ChatGPT a third tool shows the evening's tutoring card.

## Setup

- **Endpoint**: `https://homework-sidekick-mcp.parentrecap.workers.dev/mcp`
- **Transport**: Streamable HTTP, stateless (POST with JSON responses, no sessions).
- **Authentication**: none. The tools read no account and have no user accounts of their own, so there is nothing to sign in to. No test account is needed: every tool can be called directly.
- **Availability**: free, no plan or regional limits. The parent's part of the files is in Chinese, English or Finnish, and in English for any other parent language; problem text is in the homework's language. The fixed text on the child's page comes in Finnish, Swedish, English, German, French, Spanish, Italian, Portuguese, Dutch and Polish; for other languages the page uses the browser's language, or English.

## Tools

`make_practice_sheet` and `make_review_calendar` are offered to every app and have the same classification. `show_tutoring_card` is offered only to ChatGPT and is described at the end of this section.

| | |
|---|---|
| Muse classification | **Write, not sensitive** |
| MCP annotations | `readOnlyHint: false`, `destructiveHint: false`, `idempotentHint: false`, `openWorldHint: false` |
| Side effect | Creates one calendar file, or for a practice sheet or mock exam two files (the printable version and the packed answer-page data; only the first when the sheet is too long for a link), each under a new random key in our own storage (Cloudflare Workers KV). A file is reachable only through its returned link and is deleted automatically after 24 hours. Nothing else is read, changed or deleted, and no other service or person is contacted. |
| Personal data | No accounts and no names. Practice content can relate to a child's schoolwork, so it is protected as personal data and deleted after 24 hours. The tool descriptions tell the model never to put the child's or anyone's name, school or class in any field. |

### `make_practice_sheet`

Makes practice problems for the child as a web page to forward (`answer_page_url`) and a printable A4 sheet (`url`): everyday practice by default, or a mock exam (`mode: "koe"`) from the teacher's handout, chapter summary page or exam notice. The child's printed page has no answers; answers, hints for the parent and "trap" answers are on a separate tear-off page.

Input:

| Field | Type | Notes |
|---|---|---|
| `mode` | `harjoitus` \| `koe`, optional | Default `harjoitus` (everyday practice, usually 3 problems, no points). `koe` makes a mock exam: each question shows its points, the header shows the maximum and a blank for the score, keywords and levels are left out, `work_lines` defaults to 2, and the tear-off page carries the answer key and a marking note in the parent's language. |
| `instructions` | string, optional | A line for the child above the questions, on the web page and on a printed mock exam. |
| `title` | string, optional | Shown to the child, in the school's language. Default "Harjoitus" ("Övning" with `school_language: "sv"`). |
| `subtitle` | string, optional | Note for the parent, answer page only. |
| `date` | string, optional | e.g. `2026-12-02`; left out, the sheet has a blank date line. |
| `language` | language code | The parent's language for the answer page, e.g. `zh`, `en`, `uk`. The tool has its own words in Chinese, English and Finnish; any other code gets English. |
| `school_language` | language code, optional | The language of the homework, e.g. `fi`, `sv`, `de`, `en`, for the words the tool prints on the child's page: name, date and answer lines, the mock-exam score line and the `carry_over` box title. Default `fi`. |
| `keywords` | array of [school word, translation], optional | Glossed on the child's page. |
| `carry_over` | array of strings, optional | Short reminders for the child about mistakes from an earlier practice round, in the school's language, e.g. "Lue koko tehtävä ennen kuin lasket" or "Tarkista yksikkö". Leave it out when there was no earlier round. They must not give away the operation, the formula or the answer; error codes (R1–R6, V1–V5) and the parent's language stay in the chat. At most 3 strings of at most 80 characters, no Chinese characters, no error codes. Printed in a small box at the end of the child's page, in both modes, titled "Muista viime kerrasta" (Swedish school: "Kom ihåg från förra gången"). Left out, the sheet is unchanged. |
| `teach_back` | object, optional | Everyday practice, web page only: `ask` and `model`, in the school's language, at most 300 characters each. The last step on the page: the child explains the idea in their own words, then sees the model explanation. Never marked. |
| `problems` | array, 1 to 30 | Each: `text` (required, school language), `level`, `parent_note`, `answer`, `work_lines` (0 to 20, default 4), `trap` (the answer the child's earlier mistake would give), `trap_note`, `accept` (other answers that count, on the web page and on a printed mock exam); everyday practice, web page only: `hint` (one guiding question for the child, school's language, at most 160 characters, shown after the first check when the answer is not recognised, before one more try); mock exam only: `points` (whole number 1 to 20, default 1), `bonus` (not counted in the maximum). |

Text fields are at most 500 characters.

Output: a text line such as "Practice sheet with 3 problems, answers on a tear-off page" (or "Mock exam with 10 questions, answer key on a tear-off page") and `url`, a link to the HTML sheet (`text/html`, file name `harjoitus.html`), valid for 24 hours.

Both modes also return `answer_page_url`, the link the parent forwards to the child. It opens a plain web page in the school's language: the child answers, gets the `hint` and one more try where an answer is not recognised (everyday practice), sees the model answers after checking, marks each question, and gets the missed questions with a link and a calendar reminder to repeat them in 3 days. The page has no chat, AI, sign-in, analytics or network calls, and what the child types and the marks stay in that browser. The review link and the calendar reminder contain the questions, the answers and the numbers of the missed questions. The short link must be opened within 24 hours. The opened page keeps working, because the questions are in the URL fragment, which browsers don't send to a server. The answers are packed there, not protected. `answer_page_url` is left out when the sheet is too long for a link (over 7,800 packed characters); the text result says so and `url` still works.

### `make_review_calendar`

Makes an .ics calendar file with spaced review reminders: each card on day 1, 3 and 7 after the start day, at most three cards per evening (extra cards move to the next evening), as 10-minute events at a Helsinki time, correct across daylight-saving changes. Each reminder ends with what to do next. Day 1 and day 3: right, keep the next reminder; wrong, ask again tomorrow in a different way. Day 7: right, ask once more around day 14 (no reminder is made for it); wrong, ask again tomorrow in a different way. An evening that holds both kinds (cards moved over from a full evening) gets both lines, each labelled with its days.

Input:

| Field | Type | Notes |
|---|---|---|
| `cards` | array, 1 to 30 | Each: `topic` (the word or skill), `ask` (the question the parent asks), `key` (what a good answer says). |
| `language` | language code | The parent's language for the reminders; codes other than `zh`, `en` and `fi` get English. |
| `start` | string, optional | `YYYY-MM-DD`; default today in Helsinki. |
| `time` | string, optional | `HH:MM`, 24-hour, Helsinki unless `local_time` is true; default 18:30. |
| `local_time` | boolean, optional | `true` unless the family is known to live in Finland: the phone shows the reminder at this time wherever it is. Default `false`: Helsinki time. |

Output: a text line such as "3 reminder days for 2 cards" and a link to the `.ics` file, valid for 24 hours. It opens in any phone calendar without an account.

### `show_tutoring_card` (ChatGPT only)

Shows the parent tonight's tutoring card inside the chat, with the practice link and up to 4 buttons for choosing how to help. The server offers it only to ChatGPT (`User-Agent: openai-mcp/…`), which draws it; in other apps the assistant writes the card as text.

| | |
|---|---|
| MCP annotations | `readOnlyHint: true`, `destructiveHint: false`, `idempotentHint: true`, `openWorldHint: false` |
| Side effect | None. It checks the text and returns it for display. Nothing is stored, logged or counted. |
| Personal data | The card can say something about a child's schoolwork. It passes through the server and is not kept. The skill and the server's instructions tell the model to leave out names. |

Input: `title`; `rows` (1 to 6, each with an optional `icon`, a `label` and a `text` of at most 1,000 characters, where `*word*` shows in bold); `practice`, optional (`url`, which must be an `answer_page_url` from this server, a `label`, the `text` to forward, and the two button names); `question` and `options` together, optional (2 to 4, each with a `label` and the `message` a tap sends).

The card is a self-contained MCP Apps widget (`ui://homework-sidekick/card-v1.html`): it loads nothing and contacts no server. "Copy" puts the sentence and the link on the clipboard, "Open" opens the practice page, and a choice is sent as the parent's next chat message.

## Errors and status

- Invalid input (wrong type, too many items, field too long): a JSON-RPC error naming the field.
- A practice-sheet problem whose `trap` equals its `answer` (spaces, case and decimal comma vs point ignored): the tool returns `isError: true` and names the problem to fix; nothing is stored. Change that problem's numbers and call again.
- A practice sheet with more than 3 `carry_over` items, an item over 80 characters, or an item with Chinese characters or an error code: `isError: true` with a message saying which rule was broken; nothing is stored.
- A `hint` or `teach_back` text that is empty, too long or has Chinese characters, or a `hint` that contains the answer: `isError: true` naming the problem; nothing is stored.
- Request body over 64 KiB: HTTP 413 with a message to split the content into a second call.
- Each call to the two file tools either returns a link (the file exists) or an error (nothing was stored); there is no pending state. Calling again makes a new file; it never changes an earlier one.
- After 24 hours a link returns HTTP 404; for `answer_page_url` this is a short page asking for a new link, in the browser's language where it is one of those ten. An answer page that was already opened keeps working.

## Rate limits

60 requests a minute per client IP (one tool call from a new client is about three requests). Over the limit: HTTP 429 with `Retry-After: 60`. The IP is used only as the limiter's key and is not stored or logged.

## Data

The server stores only the generated files (24 hours) and a count of calls per file tool per day, with no content and no IP. Privacy policy: https://parentrecap.com/privacy/homework-coach/. Terms: https://parentrecap.com/terms/homework-coach/. Publisher: HaLu Ventures OÜ (registry code 14590353), Tallinn, Estonia. Contact: https://parentrecap.com/contact/.
