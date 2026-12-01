import { cardColor, cardLabel } from "./cards.js";
import { el, externalLink, type Child } from "./dom.js";
import type { CheckLine, DetailRow, HandView, Tone, VerificationView } from "./present.js";

const symbol = (tone: Tone, text: string): HTMLSpanElement =>
  el("span", { class: `symbol tone-${tone}`, attrs: { "aria-hidden": "true" } }, text);

const card = (code: string): HTMLSpanElement => el("span", { class: `card card-${cardColor(code)}` }, cardLabel(code));

function detailList(rows: readonly DetailRow[]): HTMLDListElement {
  return el(
    "dl",
    { class: "details-list" },
    ...rows.flatMap((item) => {
      const value: Child = item.href === null ? item.value : externalLink(item.href, item.value);
      return [el("dt", {}, item.label), el("dd", { class: item.mono ? "mono" : "" }, value)];
    }),
  );
}

function checkItem(line: CheckLine): HTMLLIElement {
  return el(
    "li",
    { class: `check tone-${line.tone}` },
    symbol(line.tone, line.symbol),
    el("div", {}, el("strong", {}, `${line.title}. `), line.text),
  );
}

function handItem(hand: HandView): HTMLLIElement {
  return el(
    "li",
    { class: `hand tone-${hand.tone}`, attrs: { id: `hand-${hand.number}` } },
    symbol(hand.tone, hand.symbol),
    el(
      "div",
      {},
      el("strong", {}, `Hand ${hand.number}`),
      ` · ${hand.label}`,
      hand.notes.length === 0 ? null : el("ul", { class: "notes" }, ...hand.notes.map((note) => el("li", {}, note))),
    ),
  );
}

function deckTable(hand: HandView): HTMLElement {
  if (hand.deck === null) {
    return el("p", { class: "muted" }, "The deck of this hand was not recomputed.");
  }
  return el(
    "table",
    { class: "deck" },
    el("caption", {}, `Deck of hand ${hand.number} in dealing order: card 1 is the first card dealt.`),
    el(
      "thead",
      {},
      el("tr", {}, el("th", { attrs: { scope: "col" } }, "#"), el("th", { attrs: { scope: "col" } }, "Card"), el("th", { attrs: { scope: "col" } }, "Seat"), el("th", { attrs: { scope: "col" } }, "Pull")),
    ),
    el(
      "tbody",
      {},
      ...hand.deck.map((entry) =>
        el(
          "tr",
          { class: entry.seat === null ? "undealt" : entry.viewer ? "viewer" : "" },
          el("td", { class: "num" }, String(entry.position)),
          el("td", {}, card(entry.card)),
          el("td", {}, entry.seat === null ? "—" : entry.viewer ? `${entry.seat} (you)` : String(entry.seat)),
          el("td", {}, entry.pull),
        ),
      ),
    ),
  );
}

function handDetails(hand: HandView): HTMLElement {
  return el(
    "section",
    { class: "hand-details" },
    el("h4", {}, `Hand ${hand.number} · ${hand.symbol} ${hand.label}`),
    detailList([
      { label: "Hand", value: hand.handId, mono: true, href: null },
      { label: "Deal settings", value: hand.context, mono: false, href: null },
      ...(hand.deckSeed === null ? [] : [{ label: "Deck seed", value: hand.deckSeed, mono: true, href: null }]),
    ]),
    deckTable(hand),
  );
}

function reportSection(report: string, failedHands: readonly number[]): HTMLElement {
  const textarea = el("textarea", { class: "report-text mono", attrs: { readonly: "", rows: "10", "aria-label": "Verification report" } });
  textarea.value = report;
  const status = el("span", { class: "copy-status", attrs: { role: "status" } });
  const button = el("button", { class: "button", attrs: { type: "button" } }, "Copy the report");
  button.addEventListener("click", () => {
    void copyText(textarea).then((copied) => {
      status.textContent = copied ? "Copied." : "Select the text above and copy it.";
    });
  });
  return el(
    "section",
    { class: "report" },
    el("h2", {}, "Report"),
    el(
      "p",
      {},
      `${failedHands.length === 1 ? "Hand" : "Hands"} ${failedHands.join(", ")} failed. This report lists the checks, the differences found and the proof itself, so anyone can check it again.`,
    ),
    textarea,
    el("p", { class: "actions" }, button, " ", status),
  );
}

async function copyText(textarea: HTMLTextAreaElement): Promise<boolean> {
  try {
    await navigator.clipboard.writeText(textarea.value);
    return true;
  } catch {
    // The Clipboard API can be unavailable (permissions, embedded views): fall back to a selection copy.
    textarea.focus();
    textarea.select();
    textarea.scrollTop = 0;
    try {
      return document.execCommand("copy");
    } catch {
      return false;
    }
  }
}

export type RenderActions = {
  readonly retry: () => void;
};

export function renderVerification(view: VerificationView, actions: RenderActions): HTMLElement {
  const { summary } = view;
  return el(
    "div",
    { class: "verification" },
    el(
      "section",
      { class: `summary tone-${summary.tone}` },
      el("p", { class: "summary-title" }, symbol(summary.tone, summary.symbol), ` ${summary.title}`),
      el("p", {}, summary.text),
      el("p", { class: "summary-counts" }, summary.counts),
      view.canRetry ? el("p", { class: "actions" }, retryButton(actions.retry)) : null,
    ),
    el("section", {}, el("h2", {}, "Checks"), el("ul", { class: "lines" }, ...view.checks.map(checkItem))),
    el("section", {}, el("h2", {}, "Hands"), el("ul", { class: "lines" }, ...view.hands.map(handItem))),
    view.report === null ? null : reportSection(view.report, view.failedHands),
    el(
      "details",
      { class: "technical" },
      el("summary", {}, "Technical details"),
      el("h3", {}, "Round"),
      detailList(view.details.round),
      el("h3", {}, "Commitment and seed"),
      detailList(view.details.commitment),
      el("h3", {}, "drand"),
      detailList(view.details.drand),
      el("h3", {}, "Recomputed decks"),
      ...view.hands.map(handDetails),
    ),
  );
}

function retryButton(retry: () => void): HTMLButtonElement {
  const button = el("button", { class: "button", attrs: { type: "button" } }, "Try again");
  button.addEventListener("click", retry);
  return button;
}

export function renderMessage(tone: Tone, title: string, text: string, detail: string | null = null): HTMLElement {
  return el(
    "section",
    { class: `summary tone-${tone}`, attrs: { role: tone === "fail" ? "alert" : "status" } },
    el("p", { class: "summary-title" }, title),
    el("p", {}, text),
    detail === null ? null : el("p", { class: "mono detail" }, detail),
  );
}
