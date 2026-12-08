"use strict";

const byId = id => document.getElementById(id);
const stage = byId("stage");
const refresh = byId("refresh");
const draw = byId("draw");
const suspense = byId("suspense");
const results = byId("results");
const organizer = byId("organizer");
const organizerNote = byId("organizer-note");
const stageNote = byId("stage-note");
const slot = byId("replacement-slot");
const replace = byId("replace");
const fullscreen = byId("fullscreen");
const confirmation = byId("confirmation");
const copyFallback = byId("copy-fallback");
const winnerCount = 4;

const storageKey = "natea-seattle-2026-lucky-draw-v1";
const loadTimeFormat = new Intl.DateTimeFormat("en-US", {
  month: "short", day: "numeric", hour: "numeric", minute: "2-digit", second: "2-digit",
  timeZone: "America/Los_Angeles", timeZoneName: "short"
});

let participants = [];
let loadedAt = 0;
let loading = false;
let drawState = null;
let drawing = false;

function countLabel(count) {
  return count === 1 ? "1 eligible participant" : count + " eligible participants";
}

function nameItems(list) {
  return list.map(name => {
    const item = document.createElement("li");
    item.textContent = name;
    item.dir = "auto";
    item.classList.toggle("long-name", [...name].length > 40);
    return item;
  });
}

// Each physical row contains one name. Quoted fields may contain commas and escaped quotes.
function parseParticipants(csv) {
  const rows = csv.replace(/^\uFEFF/, "").split(/\r\n?|\n/);
  if (rows.shift().trim() !== "name") throw new Error("The CSV must start with the name header.");

  const unique = new Map();
  let duplicates = 0;
  let skipped = 0;
  for (const [index, row] of rows.entries()) {
    const field = row.trim();
    if (!field) continue;
    const quoted = /^"((?:[^"]|"")*)"$/.exec(field);
    if (!quoted && /[",]/.test(field)) {
      throw new Error("CSV row " + (index + 2) + " must contain one correctly formatted name.");
    }
    const name = (quoted ? quoted[1].replace(/""/g, '"') : field).trim();
    if (!name) continue;
    const normalized = name.normalize("NFKC");
    if (normalized.includes("@") || (normalized.match(/\p{Decimal_Number}/gu) || []).length >= 7) {
      skipped++;
      continue;
    }
    const key = normalized.toLowerCase();
    if (unique.has(key)) duplicates++;
    else unique.set(key, name);
  }
  return { names: [...unique.values()], duplicates, skipped };
}

function loadSummary(time) {
  return "List loaded at " + loadTimeFormat.format(time) + ".";
}

async function loadParticipants() {
  if (loading || drawState) return;
  loading = true;
  participants = [];
  loadedAt = 0;
  stageNote.textContent = "";
  byId("load-note").textContent = "";
  renderStage();
  try {
    const url = new URL("data/lucky-draw.csv", document.baseURI);
    url.searchParams.set("t", String(Date.now()));
    const response = await fetch(url, { cache: "no-store", signal: AbortSignal.timeout(12000) });
    if (!response.ok) throw new Error("Participant list unavailable (HTTP " + response.status + ").");
    const csv = new TextDecoder("utf-8", { fatal: true }).decode(await response.arrayBuffer());
    const list = parseParticipants(csv);
    participants = list.names;
    loadedAt = Date.now();
    byId("load-note").textContent = loadSummary(loadedAt);
    const notes = [];
    if (list.duplicates) notes.push("Duplicate rows removed: " + list.duplicates + ".");
    if (list.skipped) notes.push("Rows with possible contact information skipped: " + list.skipped + ".");
    if (participants.length < winnerCount) notes.push("At least four unique names are required.");
    stageNote.textContent = notes.join(" ");
  } catch (error) {
    stageNote.textContent = error instanceof TypeError
      ? "Could not read the participant list. Check the connection and UTF-8 CSV, then refresh the list."
      : error.message + " Refresh the participant list to try again.";
  } finally {
    loading = false;
    renderStage();
  }
}

function saveDraw(state) {
  sessionStorage.setItem(storageKey, JSON.stringify(state));
  drawState = state;
}

function restoreDraw() {
  try {
    const state = JSON.parse(sessionStorage.getItem(storageKey));
    if (!state || !Array.isArray(state.participants) || !Array.isArray(state.disqualified) ||
        !Array.isArray(state.winners) || state.winners.length !== winnerCount ||
        !Number.isFinite(state.loadedAt) || !Number.isFinite(state.revealAt)) return false;
    drawState = state;
    byId("load-note").textContent = loadSummary(state.loadedAt);
    if (state.revealAt > Date.now()) scheduleReveal();
    else renderStage();
    return true;
  } catch {
    return false;
  }
}

// Reject the incomplete range so each index has the same probability.
function randomIndex(size) {
  const range = 2 ** 32;
  const limit = range - range % size;
  const sample = new Uint32Array(1);
  do {
    crypto.getRandomValues(sample);
  } while (sample[0] >= limit);
  return sample[0] % size;
}

function renderStage() {
  const complete = drawState && !drawing;
  byId("stage-count").textContent = loading ? "Loading participant list\u2026" :
    countLabel(drawState ? drawState.participants.length - drawState.disqualified.length : participants.length);
  draw.disabled = loading || Boolean(drawState) || participants.length < winnerCount;
  refresh.disabled = loading;
  refresh.hidden = Boolean(drawState);
  byId("draw-action").hidden = Boolean(drawState);
  suspense.hidden = !drawing;
  results.hidden = !complete;
  byId("winners").replaceChildren(...nameItems(complete ? drawState.winners : []));
  byId("manage").hidden = !complete;
}

function celebrate() {
  if (matchMedia("(prefers-reduced-motion: reduce)").matches) return;
  const confetti = byId("confetti");
  const pieces = Array.from({ length: 44 }, (_, index) => {
    const piece = document.createElement("i");
    piece.style.setProperty("--left", (index * 37 % 100) + "%");
    piece.style.setProperty("--size", (4 + index % 6) + "px");
    piece.style.setProperty("--delay", (index % 11) * .035 + "s");
    piece.style.setProperty("--drift", (index % 2 === 0 ? 60 : -60) + "px");
    return piece;
  });
  confetti.replaceChildren(...pieces);
  setTimeout(() => confetti.replaceChildren(), 2300);
}

function availableReplacements() {
  return drawState.participants.filter(name => !drawState.winners.includes(name) && !drawState.disqualified.includes(name));
}

function updateOrganizer() {
  slot.replaceChildren(...drawState.winners.map((name, index) => new Option(name, index)));
  const hasReplacement = availableReplacements().length > 0;
  slot.disabled = replace.disabled = !hasReplacement;
  organizerNote.textContent = hasReplacement ? "" : "No eligible replacement is available.";
  copyFallback.hidden = true;
}

function confirmChange(message, action) {
  byId("confirmation-text").textContent = message;
  byId("confirm-action").textContent = action;
  confirmation.returnValue = "cancel";
  return new Promise(resolve => {
    confirmation.addEventListener("close", () => {
      resolve(confirmation.returnValue === "confirm");
    }, { once: true });
    confirmation.showModal();
  });
}

async function resetDraw() {
  const confirmed = await confirmChange(
    "Clear all winners and disqualifications and reload the participant list?",
    "Reset draw"
  );
  if (!confirmed) return;
  try {
    sessionStorage.removeItem(storageKey);
  } catch {
    organizerNote.textContent = "Could not clear the saved draw in this tab.";
    return;
  }
  drawState = null;
  organizer.close();
  byId("confetti").replaceChildren();
  byId("stage-title").focus();
  await loadParticipants();
}

function scheduleReveal() {
  drawing = true;
  renderStage();
  setTimeout(() => {
    drawing = false;
    renderStage();
    byId("results-title").focus();
    celebrate();
  }, Math.max(0, drawState.revealAt - Date.now()));
}

refresh.addEventListener("click", loadParticipants);
draw.addEventListener("click", () => {
  if (drawState || loading || participants.length < winnerCount) return;
  const pool = [...participants];
  const selected = [];
  try {
    for (let index = 0; index < winnerCount; index++) {
      selected.push(...pool.splice(randomIndex(pool.length), 1));
    }
  } catch {
    stageNote.textContent = "Secure random selection is unavailable in this browser.";
    return;
  }
  try {
    saveDraw({
      participants, loadedAt, winners: selected, disqualified: [], revealAt: Date.now() + 3000
    });
  } catch {
    stageNote.textContent = "This tab could not save results. Enable browser storage before drawing.";
    return;
  }
  stageNote.textContent = "";
  byId("stage-title").focus();
  scheduleReveal();
});

byId("manage").addEventListener("click", () => {
  updateOrganizer();
  organizer.showModal();
});

replace.addEventListener("click", async () => {
  const index = Number(slot.value);
  const absent = drawState.winners[index];
  const pool = availableReplacements();
  if (!pool.length || !absent) return;
  if (!await confirmChange("Replace " + absent + " and exclude them from this draw?", "Replace winner")) return;
  const winners = [...drawState.winners];
  try {
    winners[index] = pool[randomIndex(pool.length)];
  } catch {
    organizerNote.textContent = "Secure random selection is unavailable in this browser.";
    return;
  }
  try {
    saveDraw({ ...drawState, winners, disqualified: [...drawState.disqualified, absent] });
  } catch {
    organizerNote.textContent = "Could not save the replacement in this tab.";
    return;
  }
  renderStage();
  updateOrganizer();
  organizerNote.textContent = "Winner replaced. " + (availableReplacements().length ? "" : "No eligible replacement remains.");
});

byId("copy").addEventListener("click", async () => {
  const winningNames = drawState.winners.join("\n");
  try {
    await navigator.clipboard.writeText(winningNames);
    organizerNote.textContent = "Winning names copied.";
  } catch {
    copyFallback.value = winningNames;
    copyFallback.hidden = false;
    copyFallback.focus();
    copyFallback.select();
    organizerNote.textContent = "Use your keyboard or browser menu to copy the selected names.";
  }
});

byId("reset").addEventListener("click", resetDraw);
fullscreen.hidden = !document.fullscreenEnabled;
fullscreen.addEventListener("click", async () => {
  try {
    if (document.fullscreenElement === stage) await document.exitFullscreen();
    else await stage.requestFullscreen();
  } catch {
    stageNote.textContent = "Fullscreen is unavailable in this browser or window.";
  }
});
document.addEventListener("fullscreenchange", () => {
  fullscreen.textContent = document.fullscreenElement === stage ? "Exit fullscreen" : "Fullscreen";
});

if (!restoreDraw()) loadParticipants();
