// The tutoring card's own script (src/card-widget.html), run against a small stand-in for
// the browser and for the chat app around it.
import { readFileSync } from "node:fs";
import vm from "node:vm";
import { expect, it } from "vitest";

const html = readFileSync(new URL("../../src/card-widget.html", import.meta.url), "utf8");
const script = html.match(/<script>([\s\S]*)<\/script>/)[1];
const PRACTICE = { url: "https://mcp.test/koe/abc", label: "Forward today", text: "Three small problems", copy_label: "Copy", open_label: "Look" };
const DATA = { title: "Tonight", rows: [{ icon: "🔑", label: "Words", text: "Say *jäljellä*, not 3*4*5" }], practice: PRACTICE, question: "How?", options: [{ label: "One", message: "Say one" }, { label: "<b>Two</b>", message: "Say two" }] };
const settle = () => new Promise((resolve) => setTimeout(resolve, 0));

function element() {
  const attributes = {};
  return {
    children: [], className: "", dataset: {}, attributes, textContent: "", hidden: true, disabled: false,
    append(child) { if (child !== "") this.children.push(child); },
    remove() {}, select() {},
    get lastElementChild() { return this.children.at(-1); },
    setAttribute(name, value) { attributes[name] = value; },
    removeAttribute(name) { delete attributes[name]; },
    getBoundingClientRect: () => ({ height: 200 }),
    addEventListener(type, handler) { this[type] = handler; },
    focus() {},
  };
}

/** `answer` gives the host's reply to ui/message; `bridge: false` is a host that never answers. */
async function open({ clipboard, execCommand = () => false, bridge = true, answer = () => ({ result: {} }), openai, data = DATA } = {}) {
  const ids = Object.fromEntries(["card", "title", "rows", "practice", "practice-label", "forward", "copy", "open", "link", "ask", "question", "options", "status", "spoken"].map((id) => [id, element()]));
  const listeners = {};
  const sent = [];
  const deliver = (message, source = host) => listeners.message({ source, data: { jsonrpc: "2.0", ...message } });
  const host = {
    postMessage(message) {
      sent.push(message);
      if (!bridge || message.id === undefined) return;
      const reply = message.method === "ui/initialize" ? { result: { hostContext: { theme: "dark" } } } : answer(message);
      if (reply) queueMicrotask(() => deliver({ id: message.id, ...reply }));
    },
  };
  const window = { parent: host, openai, addEventListener: (type, handler) => { listeners[type] = handler; } };
  const document = { documentElement: element(), getElementById: (id) => ids[id], createElement: element, body: element(), execCommand };
  vm.runInNewContext(script, {
    window, document, setTimeout, clearTimeout, navigator: { clipboard },
    matchMedia: () => ({ matches: false }),
    ResizeObserver: class { observe() {} },
  });
  await settle();
  if (bridge) deliver({ method: "ui/notifications/tool-result", params: { structuredContent: data } });
  return {
    ids, deliver, root: document.documentElement, buttons: ids.options.children,
    links: () => sent.filter((m) => m.method === "ui/open-link").map((m) => m.params.url),
    messages: () => sent.filter((m) => m.method === "ui/message"),
    async tap(i) { ids.options.children[i].click(); await settle(); },
  };
}

it("shows the choices as text and sends the tapped one once", async () => {
  const page = await open();
  expect(page.root.dataset.theme).toBe("dark");
  expect(page.buttons.map((b) => b.children.map((c) => c.textContent))).toEqual([["1", "One", ""], ["2", "<b>Two</b>", ""]]);
  await page.tap(1);
  await page.tap(0);
  expect(page.messages().map((m) => m.params)).toEqual([{ role: "user", content: [{ type: "text", text: "Say two" }] }]);
  expect(page.buttons.map((b) => [b.attributes["aria-disabled"], b.attributes["aria-pressed"]])).toEqual([["true", "false"], ["true", "true"]]);
  expect(page.buttons[1].lastElementChild.textContent).toBe("✓");
});

it("prefers the bridge, and uses window.openai only where the bridge has no such method", async () => {
  const prompts = [];
  const openai = { sendFollowUpMessage: async ({ prompt }) => { prompts.push(prompt); } };
  await (await open({ openai })).tap(0);
  expect(prompts).toEqual([]);
  await (await open({ openai, answer: () => ({ error: { code: -32601 } }) })).tap(0);
  expect(prompts).toEqual(["Say one"]);
  await (await open({ openai: { ...openai, toolOutput: DATA }, bridge: false })).tap(1);
  expect(prompts).toEqual(["Say one", "Say two"]);
});

it("after a refusal it does not go around the host, and lets the parent try again", async () => {
  const prompts = [];
  const openai = { sendFollowUpMessage: async ({ prompt }) => { prompts.push(prompt); } };
  for (const reply of [{ error: { code: -32000 } }, { result: { isError: true } }]) {
    const page = await open({ openai, answer: () => reply });
    await page.tap(0);
    expect(page.buttons.every((b) => !("aria-disabled" in b.attributes))).toBe(true);
    expect(page.ids.status.textContent).toBe("⚠ Say one");
  }
  expect(prompts).toEqual([]);
});

it("keeps an earlier choice when the conversation is opened again", async () => {
  const page = await open({ openai: { widgetState: { chosen: 0 } } });
  await page.tap(1);
  expect(page.messages()).toEqual([]);
  expect(page.buttons[0].attributes["aria-pressed"]).toBe("true");
});

it("ignores bad data and messages that are not from the host", async () => {
  const page = await open({ data: { ...DATA, options: [{ label: "One" }, { label: "Two" }] } });
  expect(page.ids.card.hidden).toBe(true);
  page.deliver({ method: "ui/notifications/tool-result", params: { structuredContent: DATA } }, {});
  expect(page.ids.card.hidden).toBe(true);
});

it("turns right-to-left for a right-to-left card", async () => {
  expect((await open({ data: { ...DATA, title: "بطاقة الليلة" } })).root.dir).toBe("rtl");
  expect((await open()).root.dir).toBe("ltr");
});

it("shows the card's rows, with starred words in bold and sums left alone", async () => {
  const { ids } = await open();
  expect(ids.title.textContent).toBe("Tonight");
  const [icon, body] = ids.rows.children[0].children;
  expect(icon.textContent).toBe("🔑");
  expect(body.children[0].textContent).toBe("Words");
  expect(body.children[1].children.map((c) => (typeof c === "string" ? c : `[${c.textContent}]`))).toEqual(["Say ", "[jäljellä]", ", not 3*4*5"]);
});

it("copies the sentence with the link, and shows the link when copying is refused", async () => {
  const copied = [];
  const good = await open({ clipboard: { writeText: async (text) => { copied.push(text); } } });
  await good.ids.copy.click();
  expect(copied).toEqual([`${PRACTICE.text}\n${PRACTICE.url}`]);
  expect(good.ids.copy.textContent).toBe("Copy ✓");
  expect((await (async () => { const p = await open({ execCommand: () => true }); await p.ids.copy.click(); return p; })()).ids.copy.textContent).toBe("Copy ✓");
  const bad = await open();
  await bad.ids.copy.click();
  expect(bad.ids.copy.textContent).toBe("Copy ⚠");
  expect(bad.ids.link).toMatchObject({ hidden: false, textContent: PRACTICE.url });
});

it("opens the practice page through the host, and shows the link after a refusal", async () => {
  const page = await open();
  await page.ids.open.click();
  expect(page.links()).toEqual([PRACTICE.url]);
  expect(page.ids.link.hidden).toBe(true);
  for (const reply of [{ error: { code: -32000 } }, { result: { isError: true } }]) {
    const refused = await open({ answer: () => reply });
    await refused.ids.open.click();
    expect(refused.ids.link.hidden).toBe(false);
  }
});

it("leaves out the practice box and the choices when there are none", async () => {
  const { ids } = await open({ data: { title: DATA.title, rows: DATA.rows } });
  expect([ids.card.hidden, ids.practice.hidden, ids.ask.hidden]).toEqual([false, true, true]);
});

it("marks words in languages without spaces, endings and amounts, but never sums", async () => {
  const bold = async (text) => {
    const { ids } = await open({ data: { title: "T", rows: [{ label: "L", text }] } });
    return ids.rows.children[0].children[1].children[1].children.filter((c) => typeof c !== "string").map((c) => c.textContent);
  };
  expect(await bold("看到*jäljellä*用减法，*-lla* ja *2 dl*。")).toEqual(["jäljellä", "-lla", "2 dl"]);
  expect(await bold("3*4*5 = 60, 2 * 3 * 4, a*b*c")).toEqual([]);
});
