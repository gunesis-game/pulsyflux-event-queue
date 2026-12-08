/** Builds DOM and SVG nodes. Text always goes in as text nodes, never as HTML. */
export class Dom {
  #doc;

  /** @param {Document} doc */
  constructor(doc) {
    this.#doc = doc;
  }

  /** An HTML element: `on*` props become listeners; `value` and `checked` are set after children. */
  el(tag, props = {}, ...children) {
    return this.#build(this.#doc.createElement(tag), props, children);
  }

  /** An SVG element. */
  svg(tag, props = {}, ...children) {
    return this.#build(this.#doc.createElementNS("http://www.w3.org/2000/svg", tag), props, children);
  }

  byId(id) {
    return this.#doc.getElementById(id);
  }

  /** Replaces a node's children. */
  fill(node, ...children) {
    node.replaceChildren();
    this.#append(node, children);
    return node;
  }

  #build(node, props, children) {
    const late = {};
    for (const [key, value] of Object.entries(props ?? {})) {
      if (value === undefined || value === null || value === false) continue;
      if (key === "value" || key === "checked" || key === "selected") late[key] = value;
      else if (key === "class") node.setAttribute("class", value);
      else if (key === "dataset") Object.assign(node.dataset, value);
      else if (key.startsWith("on") && typeof value === "function") node.addEventListener(key.slice(2), value);
      else node.setAttribute(key, value === true ? "" : String(value));
    }
    this.#append(node, children);
    Object.assign(node, late);
    return node;
  }

  #append(node, children) {
    for (const child of children.flat(Infinity)) {
      if (child === null || child === undefined || child === false) continue;
      node.append(typeof child === "object" ? child : this.#doc.createTextNode(String(child)));
    }
  }
}
