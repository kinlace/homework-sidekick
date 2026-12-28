# Submitting to the Muse connector directory

Form: https://platform.muse.ai/submission (steps: Overview, Technical specs, Review). Rules: https://platform.muse.ai/docs and https://platform.muse.ai/policies. The fields below match the form as seen on 28 December 2026. The publisher fills in the personal details, accepts the terms and submits.

Without a listing, a parent can ask Muse to create a private custom connector to the server.

## Step 1: Overview

- **Connector name**: Homework Sidekick
- **Company or developer**: HaLu Ventures OÜ
- **Product website**: https://parentrecap.com/homework-sidekick/
- **Example prompts**:
  1. "My son got this Finnish math word problem wrong. Explain it to me and make three similar problems I can send him."
  2. "Set reminders for me to review the word 'jäljellä' and subtraction with my daughter over the next week, at 19:00."
  3. "Make a printable practice sheet for these fraction mistakes, with the answers on a separate page for me."
- **Connector icon**: `store/logo-512.png` (512×512, square, no transparency)
- **Payments**: My connector does not accept payments
- **Your name, Work email**: filled in by the publisher; the name must match their ID
- **Support email or URL**: https://parentrecap.com/contact/
- **Privacy policy**: https://parentrecap.com/privacy/homework-coach/
- **Terms of service**: https://parentrecap.com/terms/homework-coach/
- **Anything else?**

  > Intended users: adults. Homework Sidekick is a tool for parents in Finland who can't read their child's Finnish or Swedish homework. The parent is the only Muse user: they ask, read the explanation, and decide what to do with the result. Children do not use Muse or the connector.
  >
  > The connector gives the parent a printable practice sheet with the answers on a separate page, calendar reminders to review a topic on day 1, 3 and 7, and a link to the practice questions. The parent can open the link with their child or forward it. It opens a plain web page with the questions and an answer check. The page has no chat, AI, sign-in, ads or analytics, and what is typed there stays in that browser.
  >
  > The connector does not connect to any school system or retrieve student records. Its tools are told never to include a child's name, school or class. Generated files are deleted after 24 hours.
  >
  > Beyond the browser: we know of no website that turns a homework mistake the parent has just discussed with Muse into a matching practice sheet and review reminders. The files have a fixed, tested layout and need no account.

## Step 2: Technical specs

- **Connection type**: Existing MCP
- **Hosted MCP endpoint**: https://homework-sidekick-mcp.parentrecap.workers.dev/mcp
- **API or MCP documentation**: https://github.com/kinlace/homework-sidekick/blob/main/docs/mcp-tools.md
- **Access requirements**:

  > No account, sign-in, API key or paid plan is needed, so no test account is required. Transport: Streamable HTTP.
  >
  > Intended for adults: parents with a child in a Finnish or Swedish-language school in Finland. There is no technical regional restriction. Parent-facing text in the generated files is available in Chinese, English and Finnish.
  >
  > Limits: 60 requests a minute per client IP; request body up to 64 KiB; up to 30 problems or 30 review cards per call. Generated links expire after 24 hours.
  >
  > Two tools, make_practice_sheet and make_review_calendar. Both are Write, not sensitive: each only creates new temporary files.

## Step 3: Review

Three confirmations for the publisher: authorized to submit, no guarantee of approval, and the Muse Connector Terms. Then "Submit for review".

## If a reviewer asks about minors

The policy bans "offering a service that is directed to people under 18 years old". The service is offered to parents, and the practice page is an output the parent chooses to share, like a printed worksheet. Say this openly and do not play down the page that a child may open.
