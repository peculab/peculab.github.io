"use strict";

const byId = id => document.getElementById(id);
const setup = byId("setup");
const stage = byId("stage");
const names = byId("names");
const start = byId("start");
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

let participants = [];
let winners = [];
let drawing = false;
const disqualified = new Set();

function countLabel(count) {
  return count === 1 ? "1 eligible participant" : count + " eligible participants";
}

function nameItems(list) {
  return list.map(name => {
    const item = document.createElement("li");
    item.textContent = name;
    item.dir = "auto";
    return item;
  });
}

function updateSetup() {
  const unique = new Map();
  let skipped = false;
  for (const line of names.value.split(/\r\n?|\n/)) {
    const name = line.trim();
    if (!name) continue;
    if (name.includes("@")) {
      skipped = true;
      continue;
    }
    const key = name.normalize("NFC").toLowerCase();
    if (!unique.has(key)) unique.set(key, name);
  }
  participants = [...unique.values()];
  byId("preview").replaceChildren(...nameItems(participants));
  byId("setup-count").textContent = countLabel(participants.length);
  const notes = [];
  if (skipped) notes.push("Lines containing @ were skipped. Enter names only.");
  if (participants.length < winnerCount) notes.push("At least four unique names are required.");
  if (winners.length) notes.push("Reset the draw to edit the participant list.");
  byId("setup-note").textContent = notes.join(" ");
  names.readOnly = winners.length > 0;
  byId("setup-reset").hidden = !winners.length;
  start.disabled = participants.length < winnerCount;
  start.textContent = winners.length ? "Resume presentation" : "Start presentation";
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
  const complete = winners.length === winnerCount;
  byId("stage-count").textContent = countLabel(participants.length - disqualified.size);
  draw.disabled = drawing || complete || participants.length < winnerCount;
  byId("draw-action").hidden = drawing || complete;
  suspense.hidden = !drawing;
  results.hidden = !complete;
  byId("winners").replaceChildren(...nameItems(winners));
  byId("manage").hidden = !complete;
  byId("back").hidden = drawing || complete;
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
  return participants.filter(name => !winners.includes(name) && !disqualified.has(name));
}

function updateOrganizer() {
  slot.replaceChildren(...winners.map((name, index) => new Option(name, index)));
  const hasReplacement = availableReplacements().length > 0;
  slot.disabled = replace.disabled = !hasReplacement;
  organizerNote.textContent = hasReplacement ? "" : "No eligible replacement is available.";
  copyFallback.hidden = true;
}

function confirmChange(message, action) {
  // Keep the confirmation inside the fullscreen element when presenting.
  (stage.hidden ? document.body : stage).append(confirmation);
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

async function returnToSetup() {
  if (organizer.open) organizer.close();
  if (document.fullscreenElement === stage) await document.exitFullscreen();
  updateSetup();
  stage.hidden = true;
  setup.hidden = false;
  byId("setup-title").focus();
}

async function resetDraw() {
  const confirmed = await confirmChange(
    "Clear all winners and disqualifications? The participant list will be kept.",
    "Reset draw"
  );
  if (!confirmed) return;
  winners = [];
  disqualified.clear();
  byId("confetti").replaceChildren();
  renderStage();
  await returnToSetup();
}

names.addEventListener("input", updateSetup);
start.addEventListener("click", () => {
  if (participants.length < winnerCount) return;
  renderStage();
  setup.hidden = true;
  stage.hidden = false;
  stageNote.textContent = "";
  byId("stage-title").focus();
});

draw.addEventListener("click", () => {
  if (drawing || winners.length || participants.length < winnerCount) return;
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
  drawing = true;
  stageNote.textContent = "";
  renderStage();
  byId("stage-title").focus();
  setTimeout(() => {
    winners = selected;
    drawing = false;
    renderStage();
    byId("results-title").focus();
    celebrate();
  }, 3000);
});

byId("manage").addEventListener("click", () => {
  updateOrganizer();
  organizer.showModal();
});

replace.addEventListener("click", async () => {
  const index = Number(slot.value);
  const absent = winners[index];
  const pool = availableReplacements();
  if (!pool.length || !absent) return;
  if (!await confirmChange("Replace " + absent + " and exclude them from this draw?", "Replace winner")) return;
  try {
    winners[index] = pool[randomIndex(pool.length)];
  } catch {
    organizerNote.textContent = "Secure random selection is unavailable in this browser.";
    return;
  }
  disqualified.add(absent);
  renderStage();
  updateOrganizer();
  organizerNote.textContent = "Winner replaced. " + (availableReplacements().length ? "" : "No eligible replacement remains.");
});

byId("copy").addEventListener("click", async () => {
  const winningNames = winners.join("\n");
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

byId("back").addEventListener("click", returnToSetup);
byId("organizer-back").addEventListener("click", returnToSetup);
byId("reset").addEventListener("click", resetDraw);
byId("setup-reset").addEventListener("click", resetDraw);
fullscreen.hidden = !document.fullscreenEnabled;
fullscreen.addEventListener("click", async () => {
  try {
    if (document.fullscreenElement === stage) await document.exitFullscreen();
    else await stage.requestFullscreen();
    stageNote.textContent = "";
  } catch {
    stageNote.textContent = "Fullscreen is unavailable in this browser or window.";
  }
});
document.addEventListener("fullscreenchange", () => {
  fullscreen.textContent = document.fullscreenElement === stage ? "Exit fullscreen" : "Fullscreen";
});

updateSetup();
