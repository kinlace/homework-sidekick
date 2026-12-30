// A small stand-in for a browser, enough to run the answer page's script. It has no innerHTML
// on purpose: the page must build everything from text, so markup in an exam can never become
// elements.
import { readFileSync } from "node:fs";
import vm from "node:vm";
import { deflateRawSync } from "node:zlib";

export const TEMPLATE = new URL(
  "../../../plugin/finland-homework-coach/skills/finland-homework-coach/assets/koe-page.html",
  import.meta.url,
);
const html = readFileSync(TEMPLATE, "utf8");
const script = html.slice(html.indexOf("<script>") + 8, html.indexOf("</script>"));

class Node {
  constructor(tag, text = "") {
    Object.assign(this, { tag, nodes: [], attrs: {}, on: {}, parent: null, data: text, value: "" });
    this.classList = {
      add: (c) => { this.attrs.class = `${this.attrs.class ?? ""} ${c}`; },
      remove: (c) => { this.attrs.class = (this.attrs.class ?? "").split(" ").filter((x) => x !== c).join(" "); },
    };
    for (const p of ["innerHTML", "outerHTML"]) {
      Object.defineProperty(this, p, { set() { throw new Error(`${p} must not be used`); } });
    }
  }
  get textContent() { return this.tag === "#text" ? this.data : this.nodes.map((n) => n.textContent).join(""); }
  set textContent(v) { this.nodes = v === "" ? [] : [new Node("#text", String(v))]; }
  get className() { return this.attrs.class ?? ""; }
  set className(v) { this.attrs.class = v; }
  get href() { return this.attrs.href; }
  appendChild(n) { n.remove(); n.parent = this; this.nodes.push(n); return n; }
  remove() { if (this.parent) this.parent.nodes = this.parent.nodes.filter((n) => n !== this); this.parent = null; }
  setAttribute(k, v) { this.attrs[k] = String(v); }
  getAttribute(k) { return this.attrs[k] ?? null; }
  addEventListener(type, fn) { (this.on[type] ??= []).push(fn); }
  fire(type, event = {}) { for (const fn of this.on[type] ?? []) fn({ preventDefault() {}, ...event }); }
  click() { this.fire("click"); }
  focus() {}
  blur() {}
  select() {}
  scrollIntoView() {}
  *all() { yield this; for (const n of this.nodes) yield* n.all(); }
}

export const pack = (exam, options) => "z" + deflateRawSync(Buffer.from(JSON.stringify(exam)), options).toString("base64url");
export const inline = (exam) => "j" + Buffer.from(JSON.stringify(exam)).toString("base64url");

/** Opens the page. `hash` is the fragment, `inlined` the data-exam value, `now` the clock. */
export function openPage({ hash = "", inlined = "", now, protocol = "https:", storage = new Map(), userAgent = "", maxTouchPoints = 0, languages = [] } = {}) {
  const app = new Node("main");
  app.attrs["data-exam"] = inlined;
  const body = new Node("body");
  body.appendChild(app);
  const windowEvents = {};
  const blobs = [];
  const copied = [];
  const downloads = []; // the download name of every link the script itself clicked on
  const location = { hash, protocol, origin: "https://mcp.test", pathname: "/koe" };
  class FixedDate extends Date {
    constructor(...a) { super(...(a.length || !now ? a : [now])); }
  }
  const find = (id) => [...body.all()].find((n) => n.attrs.id === id) ?? null;
  const context = {
    document: {
      body, title: "", documentElement: {}, getElementById: (id) => (id === "app" ? app : find(id)),
      createElement: (tag) => {
        const n = new Node(tag);
        if (tag === "a") n.click = () => { if (n.parent === body) downloads.push(n.attrs.download ?? null); n.fire("click"); };
        return n;
      }, createTextNode: (t) => new Node("#text", t),
    },
    window: { addEventListener: (type, fn) => { windowEvents[type] = fn; }, scrollTo() {} },
    location,
    localStorage: {
      getItem: (k) => storage.get(k) ?? null, setItem: (k, v) => storage.set(k, String(v)), removeItem: (k) => storage.delete(k),
      key: (i) => [...storage.keys()][i] ?? null, get length() { return storage.size; },
    },
    navigator: { userAgent, maxTouchPoints, languages, clipboard: { writeText: async (t) => { copied.push(t); } } },
    URL: { createObjectURL: () => "blob:x", revokeObjectURL() {} },
    Blob: class { constructor(parts) { blobs.push(parts.join("")); } },
    setTimeout() {}, atob, TextDecoder, TextEncoder, Uint8Array, Intl, Date: FixedDate,
  };
  vm.runInNewContext(script, context);
  return {
    app, storage, blobs, copied, downloads, location, document: context.document,
    get text() { return app.textContent; },
    tags: () => new Set([...app.all()].map((n) => n.tag)),
    byText: (t) => [...app.all()].filter((n) => ["button", "a", "summary"].includes(n.tag) && n.textContent === t),
    press(t, nth = 0) {
      const n = this.byText(t)[nth];
      if (!n) throw new Error(`no button "${t}"`);
      if (n.attrs.type === "submit") [...app.all()].find((x) => x.tag === "form").fire("submit");
      else if (n.tag === "a" && !n.on.click) this.go(n.attrs.href);
      else n.click();
    },
    go(h) { location.hash = h; windowEvents.hashchange(); },
    answer(n, value) { const i = find(`a${n - 1}`); i.value = value; i.fire("input"); },
    question: (n) => find(`q${n - 1}`),
  };
}
