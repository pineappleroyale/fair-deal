// DOM helpers. Text always goes through text nodes (textContent), never through HTML parsing, so
// a crafted proof cannot inject markup or fake results. The page's CSP enforces this too: it
// requires Trusted Types for every HTML sink and allows no policy.

export type Child = Node | string | null | undefined | false;

export type Props = {
  readonly class?: string;
  readonly attrs?: Readonly<Record<string, string>>;
};

export function el<K extends keyof HTMLElementTagNameMap>(tag: K, props: Props = {}, ...children: Child[]): HTMLElementTagNameMap[K] {
  const node = document.createElement(tag);
  if (props.class !== undefined) {
    node.className = props.class;
  }
  for (const [name, value] of Object.entries(props.attrs ?? {})) {
    node.setAttribute(name, value);
  }
  append(node, ...children);
  return node;
}

export function append(parent: Node, ...children: Child[]): void {
  for (const child of children) {
    if (child === null || child === undefined || child === false) {
      continue;
    }
    parent.appendChild(typeof child === "string" ? document.createTextNode(child) : child);
  }
}

/** A link that opens in a new tab and sends no referrer. Only for URLs built by the page. */
export const externalLink = (href: string, text: string, className?: string): HTMLAnchorElement =>
  el("a", { ...(className === undefined ? {} : { class: className }), attrs: { href, target: "_blank", rel: "noopener noreferrer" } }, text);
