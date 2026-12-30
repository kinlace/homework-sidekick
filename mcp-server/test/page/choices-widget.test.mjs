// The choice buttons' own script (src/choices-widget.html), run against a small stand-in for
// the browser and for the chat app around it.
import { readFileSync } from "node:fs";
import vm from "node:vm";
import { expect, it } from "vitest";

const html = readFileSync(new URL("../../src/choices-widget.html", import.meta.url), "utf8");
const script = html.match(/<script>([\s\S]*)<\/script>/)[1];
const DATA = { question: "How?", options: [{ label: "One", message: "Say one" }, { label: "<b>Two</b>", message: "Say two" }] };
const settle = () => new Promise((resolve) => setTimeout(resolve, 0));

function element() {
  const attributes = {};
  return {
    children: [], dataset: {}, attributes, textContent: "", hidden: true, disabled: false,
    append(child) { this.children.push(child); },
    get lastElementChild() { return this.children.at(-1); },
    setAttribute(name, value) { attributes[name] = value; },
    removeAttribute(name) { delete attributes[name]; },
    getBoundingClientRect: () => ({ height: 200 }),
    addEventListener(type, handler) { this[type] = handler; },
    focus() {},
  };
}

/** `answer` gives the host's reply to ui/message; `bridge: false` is a host that never answers. */
async function open({ bridge = true, answer = () => ({ result: {} }), openai, data = DATA } = {}) {
  const ids = { card: element(), question: element(), options: element(), status: element() };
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
  const document = { documentElement: element(), getElementById: (id) => ids[id], createElement: element };
  vm.runInNewContext(script, {
    window, document, setTimeout, clearTimeout,
    matchMedia: () => ({ matches: false }),
    ResizeObserver: class { observe() {} },
  });
  await settle();
  if (bridge) deliver({ method: "ui/notifications/tool-result", params: { structuredContent: data } });
  return {
    ids, deliver, root: document.documentElement, buttons: ids.options.children,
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
  expect(page.buttons.map((b) => [b.disabled, b.attributes["aria-pressed"]])).toEqual([[true, "false"], [true, "true"]]);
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
    expect(page.buttons.every((b) => !b.disabled)).toBe(true);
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
  const page = await open({ data: { question: "How?", options: [{ label: "One" }, { label: "Two" }] } });
  expect(page.ids.card.hidden).toBe(true);
  page.deliver({ method: "ui/notifications/tool-result", params: { structuredContent: DATA } }, {});
  expect(page.ids.card.hidden).toBe(true);
});

it("turns right-to-left for a right-to-left question", async () => {
  expect((await open({ data: { ...DATA, question: "كيف تريد المساعدة؟" } })).root.dir).toBe("rtl");
  expect((await open()).root.dir).toBe("ltr");
});
