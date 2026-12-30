# Homework Sidekick

A skill for parents who can't read their child's homework, such as immigrant families, for any school day. It began with Finnish and Swedish schoolwork and works with homework in any language. The parent sends a photo. The skill explains the task in the parent's language and suggests the likely cause of each mistake: did the child not understand the wording, or not know the subject?

When something went wrong, the parent gets a short card for tonight and one link to forward. They can then choose how to help: be told what to say, be guided one question at a time, or just forward the practice. The choice is kept for next time where the assistant has memory. The child opens it as a plain web page, does 3 similar problems in the school's language, gets a guiding question and a second try where an answer doesn't match, checks the answers there, explains the idea in their own words, and gets a list of missed questions to repeat in 3 days. Before a test, 1–2 photos (the teacher's handout or the chapter summary page) or the pasted Wilma exam notice give a mock exam the same way. The parent doesn't read the school's language aloud or mark anything. The page's own buttons and messages come in Finnish, Swedish, English, German, French, Spanish, Italian, Portuguese, Dutch and Polish, following the homework; for any other language they follow the browser, or fall back to English. Everything can also be printed, and the homework itself stays in the notebook.

The tool is for parents, not children. The child never uses the chat: the answer page has no chat, no AI, no sign-in and no analytics.


## Ways to use it

The same skill folder ships in three forms. None of them needs a new app.

| Form | Where | How to install |
|---|---|---|
| ChatGPT plugin | `plugin/finland-homework-coach/` | See `chatgpt-plugin/SETUP.md` |
| Claude plugin | `plugin/finland-homework-coach/` (same folder, with `.claude-plugin/plugin.json`) | Claude Code: `claude --plugin-dir plugin/finland-homework-coach` |
| Claude Skill | `skill/finland-homework-coach/` | Zip the folder, then Claude.ai → Settings → Capabilities → Skills → upload (code execution must be on) |

Ready-made zips are on the [landing page](https://parentrecap.com/homework-sidekick/).

## Layout

```
skill/finland-homework-coach/
  SKILL.md                               Workflow: family profile → read the homework / diagnose mistakes / variant problems / day 1-3-7 review / exam plan
  references/error-taxonomy.md           Six math error causes (R1 didn't understand the task … R6 checking and format)
  references/error-taxonomy-language.md  Five language-class error causes (V1–V5)
  references/parent-scripts.md           What to say: praise → ask → fall back
  references/finland-school.md           Finnish school system, grading, language classes, Wilma
  references/glossary-math-fi-zh.md      Finnish–Chinese math glossary
  assets/koe-page.html                   Self-check answer page for practice and mock exams (one static file, used by the server and the script)
  scripts/make_worksheet.py              Printable A4 practice sheet or mock exam (hints and answers on a tear-off page); --page writes the answer page as a file
  scripts/make_review_ics.py             Calendar reminders for day 1/3/7 review
plugin/                                  ChatGPT and Claude plugin source (plugin.json, .claude-plugin/plugin.json, mcp.json + a synced copy of skills/)
mcp-server/                              Remote MCP server on Cloudflare Workers (practice sheet and review calendar tools)
site/                                    Landing page
promo/src/                               Source for the promo video and images
demo/, examples/                         Fictional sample homework, cards and sheets
docs/                                    Pedagogy research notes
```

All homework shown in `demo/`, `examples/`, the landing page and the promo video is made up. It is not from any real child or textbook.

## MCP server

Tool reference for directory reviewers: [docs/mcp-tools.md](docs/mcp-tools.md).

`mcp-server/` is a small public MCP server on Cloudflare Workers, so apps without a code sandbox (such as phones) can still get the practice sheet and the review calendar. It is a TypeScript Worker in the shape of Cloudflare's remote MCP server template: the official MCP TypeScript SDK with its stateless Streamable HTTP transport at `/mcp`, no sessions and no Durable Objects.

Tools:

- `make_practice_sheet`: takes the same sheet JSON as `scripts/make_worksheet.py` (`title`, optional `subtitle` and `date`, `keywords`, `school_language` (`fi` or `sv`, the words printed on the child's page), `carry_over` (up to 3 short reminders for the child from last time, in the school's language, 80 characters each, never an answer or an error code, printed in a box on the child's page titled "Muista viime kerrasta" or "Kom ihåg från förra gången"), and `problems` with `level`, `text`, `parent_note`, `answer`, `work_lines`, `trap`, `trap_note`; `accept` (other answers that count); for everyday practice, `hint` per problem (a guiding question shown before a second try) and `teach_back` with `ask` and `model` (the child explains the idea at the end), both on the web page only; optional `instructions` for the child; with `mode: "koe"` also `points` and `bonus` per problem for a mock exam) and builds the same A4 HTML sheet, with answers, hints and trap answers on the tear-off page. Like the script, it refuses a sheet where a problem's trap equals its answer and names the problem to fix, and a `carry_over` with more than 3 items, a longer one, Chinese characters or an error code, and a `hint` that contains the answer. Returns a link (served as `text/html`, filename `harjoitus.html`) plus a line like "Practice sheet with 3 problems, answers on a tear-off page". Both modes also return `answer_page_url`, the link the parent forwards to the child (see below).
- `make_review_calendar`: takes the review cards (`topic`, `ask`, `key`), an optional `start` day (YYYY-MM-DD, default today in Helsinki) and `time` (HH:MM, default 18:30). It schedules the same day 1, 3 and 7 reminders as `scripts/make_review_ics.py`, at most three per evening, each ending with what to do next (day 1 and 3, right: keep the next reminder; day 7, right: ask once more around day 14; wrong: ask again tomorrow in a different way), and returns a link plus a line like "3 reminder days for 2 cards".
- `show_tutoring_card` (ChatGPT only): takes the text of the evening's card, the practice link and the choices, and shows them as one card with buttons. Nothing is stored.

The files are stored in Workers KV under a random key with a 24-hour expiry; after that the link gives 404.

### Answer page

`answer_page_url` (`/koe/<key>`) redirects to one static page, `/koe#d=<data>`. The fragment holds the whole exam (deflated JSON in base64url), and browsers don't send fragments to a server. KV keeps the packed exam for 24 hours, for the short link only. An opened page, its 3-day review link and its calendar reminder keep working after that, because they carry the exam themselves.

- The page makes no network calls. What the child types and the points stay in that browser's local storage.
- The review link and the calendar reminder hold the whole exam with its answers and the numbers of the missed questions. A calendar that syncs copies them to its calendar service.
- The reminder is an `.ics` file made in the browser, or a prefilled Google Calendar link. Many Android phones have no app that opens `.ics` files, and on an iPhone only Safari passes one to the calendar, so on Android and in other iPhone browsers the Google link comes first. Tapping it sends the event, with the review link, to Google. Google refuses very long links, so a long exam's event leaves the review link out and the page says so.
- WeChat's own browser can do neither, so the page asks to be opened in the phone's browser first.
- Anyone can craft a `/koe#d=…` link that shows their own text under this domain. The page inserts it as text only and its policy blocks scripts and loads, so it stays text. The only outside link goes to Google Calendar, with exam text only as encoded values. Never turn exam text into links.
- The answers in the link are packed, not protected: anyone with the link can unpack them.
- The packed exam may be at most 7,800 characters. A longer one gets no `answer_page_url`; the text result says why, and the printable link still works.
- Without the server, `make_worksheet.py sheet.json -o sheet.html --page vastaussivu.html` writes the same page as one file to forward. The Claude Skill zip works this way. File previews in chat apps and on iPhone may not run its script; the file then has to be opened in a browser, or the printable exam used instead. This is not tested on real phones yet.

Both plugins declare the server in `plugin/finland-homework-coach/mcp.json` (Agent Plugins format, which ChatGPT reads directly; `.claude-plugin/plugin.json` points Claude at the same file). SKILL.md tells the coach to prefer the two file tools and to fall back to the Python scripts, or a plain list, when the tools aren't available. The Claude Skill zip has no server declaration and keeps using the scripts.

The server keeps no accounts and no names. The tool descriptions tell the agent never to put a child's name in any field.

`show_tutoring_card` (`src/card.ts`) draws the evening's card with the practice link and choice buttons. Only ChatGPT is offered it, recognised by its `User-Agent`; elsewhere the card stays text. When the widget changes, change the version in `CARD_URI` too, because ChatGPT caches the widget by its address. To try changes in a real app, `npx wrangler deploy --env proto` updates a separate test server.

### Limits

The `/mcp` address is public, so it has limits (values in `src/limits.ts`, `src/index.ts` and `wrangler.jsonc`):

- Request body: at most 64 KiB. A real sheet or calendar is a few kB. Over the cap the server answers HTTP 413 and tells the agent to send fewer problems or cards, or shorter text, in a second call.
- Items per call: at most 30 problems per sheet and 30 cards per calendar. More is refused with "Too many problems: at most 30 per call. Make a second sheet for the rest." (or the same for cards).
- Rate: 60 requests a minute per client IP, through Cloudflare's Workers rate-limiting binding (`RATE_LIMITER`). One tool call from a new client is about three requests. Over the limit the server answers HTTP 429 with `Retry-After: 60` and tells the agent to wait a minute. The IP is used only as the limiter's key: it is not stored, and Workers invocation logs, which would record request metadata, are turned off. The limiter counts per Cloudflare location and is approximate, as Cloudflare documents.

ChatGPT and Claude.ai call remote MCP servers from their own servers, so many families can share one IP. If the console log shows `mcp request rate limited` often while use is normal, raise `limit` in `wrangler.jsonc`.

### Usage counts

The server counts calls per tool per day (Helsinki date) that produced a file, and nothing else: no inputs, no IPs. Each count is a key in the `USAGE` KV namespace, `calls:2026-12-09:make_practice_sheet`, with the count as its value and as its metadata. To read them:

```sh
cd mcp-server
npm run usage                      # every day's counts, in the metadata column
npx wrangler kv key list --binding USAGE --remote --prefix calls:2026-12   # one month
```

KV rather than Workers Analytics Engine: KV is free without a payment method, already in use for the files, readable with one wrangler command, and testable in Miniflare. Analytics Engine needs an API token and SQL queries to read. The cost is one more KV write per call (the free tier allows 1,000 writes a day; a practice sheet or calendar takes two and a mock exam three, so about 330 to 500 calls a day), and KV has no atomic increment, so two calls in the same instant can count as one. That is good enough to see whether families use the tools.

### Develop and test

```sh
cd mcp-server
npm ci
npm test                 # Worker tests in Miniflare: an MCP client calls the tools and fetches the links, limits and counts
npm run parity:python    # the Python scripts against the same fixtures
npm run dev              # local server at http://localhost:8787/mcp
```

`test/fixtures/*.json` are shared calendar inputs and `test/fixtures/*.ics` the expected calendars (UID and DTSTAMP lines removed). `test/fixtures/sheets/*.json` are shared sheet inputs and `test/fixtures/sheets/*.html` the expected sheets, or `*.error` the expected refusal. Both the Python scripts and the tools must match them; CI runs both. After a deliberate change to `make_review_ics.py` or `make_worksheet.py`, port it to `src/calendar.ts` or `src/sheet.ts` and run `npm run parity:update`.

### Deploy

Deployed at `https://homework-sidekick-mcp.parentrecap.workers.dev/mcp`, on the publisher's Cloudflare account (free plan, workers.dev subdomain `parentrecap`). The KV namespace ids in `wrangler.jsonc` belong to that account. To deploy a change, log in (step 1) and run `npm run deploy`. To set it up on a new account:

1. Log in: `cd mcp-server && npx wrangler login`.
2. Create the KV namespace for files: `npx wrangler kv namespace create FILES`. Copy the `id` it prints into `kv_namespaces` in `wrangler.jsonc`, replacing `REPLACE_WITH_KV_NAMESPACE_ID`.
3. Create the KV namespace for usage counts: `npx wrangler kv namespace create USAGE`. Copy its `id` into `wrangler.jsonc`, replacing `REPLACE_WITH_USAGE_NAMESPACE_ID`, and commit both ids.
4. The rate limiter (`ratelimits` in `wrangler.jsonc`) needs nothing created. Its `namespace_id` (`1001`) only has to differ from any other rate limiter in the same Cloudflare account.
5. Deploy: `npm run deploy`. Wrangler prints the address, `https://homework-sidekick-mcp.<account-subdomain>.workers.dev`. The first deploy asks you to pick the account's workers.dev subdomain if it has none.
6. Point the plugins at it: the server address is in one place, `plugin/finland-homework-coach/mcp.json`. Change the subdomain in its address, commit, and rebuild the ChatGPT zip (see `chatgpt-plugin/SETUP.md`).
7. Check it: `npx @modelcontextprotocol/inspector` and connect to `https://homework-sidekick-mcp.<account-subdomain>.workers.dev/mcp` (Streamable HTTP), call `make_practice_sheet` and `make_review_calendar`, open the links on a phone. Then `npm run usage` should show a count for each tool.

KV's free tier needs no payment method. A custom domain (for example `mcp.parentrecap.com`) needs the domain's DNS on Cloudflare, so the server starts on workers.dev.

### Release order

Deploy the server with `carry_over` and `school_language` (`npm run deploy`) before, or together with, any plugin zip that carries the new SKILL.md. The new SKILL.md passes these fields. An older server drops fields it does not know without an error, so with a plugin released first the sheets would come out without the reminder box, or with the Finnish page for a Swedish school, and nobody would notice.

The same goes for the answer page: the new SKILL.md gives the parent `answer_page_url`, which an older server doesn't return, so the parent would get only the printable link. Deploy the server first. Rebuild the plugin and skill zips so that they include `assets/koe-page.html`.

Two things come before that server deploy. The privacy policy and terms on parentrecap.com must describe the answer page, in all three languages. And an installed plugin of any version uses the same server, so while version 0.8.0 is in directory review, a deploy changes what the reviewers see: wait for the review to end, or resubmit with matching materials.

## Acknowledgements

The error-diagnosis and variant-problem rules (from v0.6.5) are adapted from the method behind [HabiKnow 勤知](https://app.habiknow.cn), shared by Sun Bin ([@Pliman](https://github.com/Pliman)). These rules cover carried-over errors, crossed-out corrections, asking the child when two causes are possible, choosing the problem type by error cause, setting difficulty by the child's state, picking a clean answer first and working the numbers backwards, and the "old habit" trap answer on the answer page.

错因诊断和变式出题的规则（0.6.5 起）参考了孙彬（[@Pliman](https://github.com/Pliman)）整理的勤知方法。

## Known limits

- Age: ChatGPT requires users to be 13+ and Claude 18+, so the tool is built for parents. The child only opens the answer page, a plain web page.
- No mistake log across chats yet. The family profile lives in a Project or in memory, and reviews rely on calendar reminders.
- `finland-school.md` and the glossary describe the general case and still need checking against more real homework.

## License

[MIT](LICENSE)
