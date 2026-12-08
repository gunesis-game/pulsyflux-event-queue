/** Pretty-prints JSON as coloured spans (text nodes only, so nothing is parsed as HTML). */
export class JsonHighlighter {
  #dom;
  #token = /("(?:\\.|[^"\\])*")(\s*:)?|\b(true|false|null)\b|(-?\d+(?:\.\d+)?(?:[eE][+-]?\d+)?)|([{}[\],])/g;

  /** @param {import("./dom.js").Dom} dom */
  constructor(dom) {
    this.#dom = dom;
  }

  /** @returns {Node[]} */
  render(value, indent = 2) {
    const text = JSON.stringify(value, null, indent) ?? "undefined";
    const nodes = [];
    let last = 0;
    for (const m of text.matchAll(this.#token)) {
      if (m.index > last) nodes.push(text.slice(last, m.index));
      const [whole, str, colon, lit, num, punct] = m;
      if (str && colon) nodes.push(this.#dom.el("span", { class: "j-key" }, str), colon);
      else if (str) nodes.push(this.#dom.el("span", { class: "j-str" }, str));
      else if (lit) nodes.push(this.#dom.el("span", { class: "j-lit" }, lit));
      else if (num) nodes.push(this.#dom.el("span", { class: "j-num" }, num));
      else if (punct) nodes.push(this.#dom.el("span", { class: "j-punct" }, punct));
      else nodes.push(whole);
      last = m.index + whole.length;
    }
    if (last < text.length) nodes.push(text.slice(last));
    return nodes;
  }
}
