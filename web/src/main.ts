import "./style.css";
import { el, externalLink } from "./dom.js";
import { hasFragment } from "./fragment.js";
import { loadProofFile, loadProofFragment, verifyLoadedProof, type LoadedProof, type LoadResult, type Verification } from "./load.js";
import { presentVerification } from "./present.js";
import { renderMessage, renderVerification } from "./render.js";

const REPOSITORY_URL = "https://github.com/pineappleroyale/fair-deal";

const result = document.getElementById("result") as HTMLElement;
const fileInput = document.getElementById("proof-file") as HTMLInputElement;

// Each load gets a number; results of an older load that finish late are dropped.
let currentRun = 0;

function show(node: Node): void {
  result.replaceChildren(node);
}

async function verifyAndShow(loaded: LoadedProof, run: number): Promise<void> {
  show(renderMessage("none", "Checking…", `Fetching drand round ${loaded.proof.drandRound} from the public drand relays.`));
  let verification: Verification;
  try {
    verification = await verifyLoadedProof(loaded);
  } catch (error) {
    if (run === currentRun) {
      show(renderMessage("fail", "This proof cannot be checked", "The checks could not run.", error instanceof Error ? error.message : String(error)));
    }
    return;
  }
  if (run !== currentRun) {
    return;
  }
  const view = presentVerification(loaded, verification, { sourceCommit: __SOURCE_COMMIT__, checkedAt: new Date() });
  show(renderVerification(view, { retry: () => void verifyAndShow(loaded, ++currentRun) }));
  result.focus({ preventScroll: true });
}

async function open(load: () => Promise<LoadResult>): Promise<void> {
  const run = ++currentRun;
  show(renderMessage("none", "Reading the proof…", ""));
  let loaded: LoadResult;
  try {
    loaded = await load();
  } catch (error) {
    loaded = {
      ok: false,
      error: { code: "not_json", message: "The proof could not be read.", detail: error instanceof Error ? error.message : String(error) },
    };
  }
  if (run !== currentRun) {
    return;
  }
  if (!loaded.ok) {
    show(renderMessage("fail", "This proof cannot be checked", loaded.error.message, loaded.error.detail));
    return;
  }
  await verifyAndShow(loaded.value, run);
}

function openFromFragment(): void {
  if (hasFragment(location.hash)) {
    void open(() => loadProofFragment(location.hash));
  } else {
    currentRun += 1;
    result.replaceChildren();
  }
}

function openFile(file: File): void {
  // The page now shows the file, not the proof in the link: drop the fragment without reloading.
  if (hasFragment(location.hash)) {
    try {
      history.replaceState(null, "", location.href.replace(/#.*$/, ""));
    } catch {
      // Some file:// contexts refuse history changes; the result below is still correct.
    }
  }
  void open(() => loadProofFile(file));
}

fileInput.addEventListener("change", () => {
  const file = fileInput.files?.[0];
  if (file !== undefined) {
    openFile(file);
  }
  fileInput.value = "";
});

document.addEventListener("dragover", (event) => {
  event.preventDefault();
  document.body.classList.add("dragging");
});
document.addEventListener("dragleave", (event) => {
  if (event.relatedTarget === null) {
    document.body.classList.remove("dragging");
  }
});
document.addEventListener("drop", (event) => {
  event.preventDefault();
  document.body.classList.remove("dragging");
  const file = event.dataTransfer?.files[0];
  if (file !== undefined) {
    openFile(file);
  }
});

window.addEventListener("hashchange", openFromFragment);

const commitSlot = document.getElementById("source-commit") as HTMLElement;
const commit = __SOURCE_COMMIT__;
commitSlot.replaceChildren(
  /^[0-9a-f]{40}$/.test(commit)
    ? externalLink(`${REPOSITORY_URL}/tree/${commit}`, commit, "mono")
    : el("span", { class: "mono" }, commit),
);

openFromFragment();
