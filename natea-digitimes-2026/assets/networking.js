import { facets, values, matches, directory, recommend, distribution } from "./networking-model.mjs";
import { renderMap } from "./networking-map.mjs";

const id = name => document.getElementById(name);
const element = (tag, text = "", className = "") => {
  const node = document.createElement(tag);
  node.textContent = text;
  node.className = className;
  return node;
};
const button = (text, action) => {
  const node = element("button", text, "button outline");
  node.type = "button";
  node.addEventListener("click", action);
  return node;
};
const empty = text => element("p", text, "net-empty");
const event = typeof EVENT_CONFIG === "object" ? EVENT_CONFIG : {};
const join = id("join-networking");
const configuredForm = event.networkingFormUrl;
if (typeof configuredForm === "string") {
  try {
    const form = new URL(configuredForm);
    const shortLink = form.hostname === "forms.gle" && /^\/[A-Za-z0-9_-]+\/?$/.test(form.pathname);
    const responderLink = form.hostname === "docs.google.com" &&
      /^\/forms\/d\/(?:e\/)?[A-Za-z0-9_-]+\/viewform\/?$/.test(form.pathname);
    if (form.protocol === "https:" && !form.username && !form.password && !form.port && (shortLink || responderLink)) {
      join.href = form.href;
      join.setAttribute("aria-describedby", "join-notice");
      id("join-fallback").hidden = true;
    }
  } catch {
    // Keep the organizer contact available if the configured link is invalid.
  }
}
if (event.organizerContactEmail) {
  id("join-contact").href = `mailto:${event.organizerContactEmail}`;
  id("profile-contact").href = `mailto:${event.organizerContactEmail}`;
}
const key = `networking:${event.slug || "natea-digitimes-2026"}:v1`;
let state;
try { state = JSON.parse(localStorage.getItem(key)); } catch { state = null; }
state = { saved: state?.saved || {}, sort: state?.sort || "display_name", interests: state?.interests || [] };
function persist() {
  try { localStorage.setItem(key, JSON.stringify(state)); return true; }
  catch { id("saved-status").textContent = "This browser could not store your changes."; return false; }
}

function external(url, label) {
  if (!url) return null;
  const resolved = new URL(url, location.href);
  if (resolved.protocol !== "https:") return null;
  const link = element("a", label, "button outline");
  link.href = resolved.href;
  link.target = "_blank";
  link.rel = "noopener noreferrer";
  return link;
}

function card(profile, options = {}) {
  const node = element("article", "", "net-card");
  const initials = profile.display_name.trim().split(/\s+/).slice(0, 2).map(part => [...part][0]).join("").toUpperCase();
  const avatar = element("div", initials, "net-avatar");
  avatar.setAttribute("aria-hidden", "true");
  if (profile.avatar_url) {
    const source = new URL(profile.avatar_url, document.baseURI);
    if (source.origin === location.origin) {
      const image = element("img");
      image.alt = "";
      image.loading = "lazy";
      image.addEventListener("error", () => { avatar.textContent = initials; });
      image.src = source.href;
      avatar.replaceChildren(image);
    }
  }
  node.append(avatar);
  if (profile.event_roles?.length) node.append(element("p", profile.event_roles.join(" · "), "net-role"));
  const name = element("h3", profile.display_name);
  if (options.dialog) name.id = "profile-title";
  node.append(name);
  if (profile.full_name && profile.full_name !== profile.display_name) node.append(element("p", profile.full_name));
  const byline = [profile.professional_title, profile.organization].filter(Boolean).join(" · ");
  if (byline) node.append(element("p", byline));
  if (profile.affiliations?.length) node.append(element("p", profile.affiliations.join(" · ")));
  const tags = [...new Set([...values(profile, "industry_categories"), ...values(profile, "expertise_tags")])];
  if (tags.length) {
    const group = element("div", "", "net-tags");
    group.append(...tags.map(tag => element("span", tag, "net-tag")));
    node.append(group);
  }
  if (profile.career_stage && profile.career_stage !== "Not Specified") node.append(element("p", profile.career_stage));
  if (profile.networking_interests?.length) node.append(element("p", `Areas of interest: ${profile.networking_interests.join(", ")}`));
  if (options.reasons) node.append(element("p", `Relevant expertise or industry: ${options.reasons.join(", ")}`));
  if (profile.professional_summary) {
    if (options.dialog || profile.featured) node.append(element("p", profile.professional_summary));
    else {
      const detail = element("details");
      detail.append(element("summary", "Professional summary"), element("p", profile.professional_summary));
      node.append(detail);
    }
  }
  const actions = element("div", "", "net-actions");
  for (const link of [external(profile.linkedin_url, "LinkedIn"), external(profile.professional_website, "Website")]) {
    if (link) actions.append(link);
  }
  const saved = Object.hasOwn(state.saved, profile.id);
  const bookmark = button(saved ? "Remove from list" : "Save profile", () => {
    if (Object.hasOwn(state.saved, profile.id)) delete state.saved[profile.id];
    else state.saved[profile.id] = "";
    const place = node.closest(".net-grid")?.id;
    if (options.dialog) updateBookmark(bookmark, profile);
    renderLists();
    persist();
    if (place) {
      const replacement = [...id(place).querySelectorAll("button[data-profile]")].find(item => item.dataset.profile === profile.id);
      (replacement || id(place === "saved-grid" ? "saved-search" : "search")).focus({preventScroll: true});
    }
  });
  updateBookmark(bookmark, profile);
  actions.append(bookmark);
  node.append(actions);
  if (options.notes) {
    const label = element("label", "Private networking notes");
    const notes = element("textarea");
    notes.rows = 3;
    notes.value = state.saved[profile.id];
    notes.addEventListener("input", () => {
      if (Object.hasOwn(state.saved, profile.id)) {
        state.saved[profile.id] = notes.value;
        persist();
      }
    });
    label.append(notes);
    node.append(label);
  }
  return node;
}

function updateBookmark(button, profile) {
  const saved = Object.hasOwn(state.saved, profile.id);
  button.textContent = saved ? "Remove from list" : "Save profile";
  button.dataset.profile = profile.id;
  button.setAttribute("aria-pressed", saved);
  button.setAttribute("aria-label", `Save profile for ${profile.display_name}`);
}

let data;
let allProfiles;
let onSite;
function showCards(container, nodes, message) {
  id(container).replaceChildren(...(nodes.length ? nodes : [empty(message)]));
}

function renderLists() {
  const filters = {};
  for (const field of Object.keys(facets)) {
    filters[field] = [...id("filters").querySelectorAll(`input[name="${field}"]:checked`)].map(input => input.value);
  }
  const results = directory(onSite, id("search").value, filters, id("sort").value, state.saved);
  id("results").textContent = `${results.length} ${results.length === 1 ? "profile" : "profiles"}`;
  showCards("directory-grid", results.map(profile => card(profile)),
    onSite.length ? "No profiles match. Try another search or clear the filters." : "Attendee profiles will appear as participants opt in to networking.");
  showCards("featured-grid", data.featured.map(profile => card(profile)), "Featured profiles will appear after publication approval.");
  const selections = allProfiles.filter(profile => Object.hasOwn(state.saved, profile.id));
  const visible = selections.filter(profile => matches(profile, id("saved-search").value));
  showCards("saved-grid", visible.map(profile => card(profile, {notes: true})),
    selections.length ? "No saved profiles match your search." : "Bookmark a profile to add it to your list.");
  id("saved-count").textContent = selections.length;
  for (const action of ["copy-list", "export-list", "clear-list"]) id(action).disabled = !selections.length && (action !== "clear-list" || !Object.keys(state.saved).length);
  const suggestions = recommend([...onSite, ...data.featured], state.interests);
  showCards("recommendation-grid", suggestions.map(match => card(match.profile, {reasons: match.reasons})),
    state.interests.length ? "No published on-site profiles match your selections." : "Select an industry or topic to see possible connections.");
}

function choices(parent, field, title, options, selected = []) {
  const block = element("details", "", "net-filter");
  block.append(element("summary", title));
  const list = element("div");
  for (const option of options) {
    const label = element("label");
    const input = element("input");
    input.type = "checkbox";
    input.name = field;
    input.value = option;
    input.checked = selected.includes(option);
    label.append(input, document.createTextNode(option));
    list.append(label);
  }
  block.append(list);
  parent.append(block);
}

function filterDirectory(field, selection) {
  id("directory-form").reset();
  id("sort").value = "display_name";
  state.sort = "display_name";
  for (const input of id("filters").querySelectorAll("input")) input.checked = input.name === field && input.value === selection;
  renderLists();
  if (selection) id("filters").querySelector(`input[name="${field}"]`)?.closest("details")?.setAttribute("open", "");
  id("search").focus();
}

function renderInsights() {
  const metrics = [
    ["Confirmed registrations", data.statistics.confirmed_registrations ?? "Unavailable"],
    ["Published attendee profiles", onSite.length],
    ["Represented organizations", new Set(onSite.flatMap(profile => values(profile, "organization"))).size],
    ["Represented industries", new Set(onSite.flatMap(profile => values(profile, "industry_categories")).filter(label => label !== "Other / Unclassified")).size],
    ["Published featured profiles", data.featured.length],
  ];
  for (const [label, value] of metrics) {
    const metric = element("div", "", "net-metric");
    metric.append(element("strong", String(value)), element("span", label));
    id("metrics").append(metric);
  }
  for (const [field, title, fallback] of [
    ["industry_categories", "Industries", "Other / Unclassified"],
    ["expertise_tags", "Professional expertise"],
    ["career_stage", "Career stages", "Not Specified"],
    ["networking_interests", "Networking interests"],
  ]) {
    const panel = element("section", "", "net-chart");
    panel.append(element("h3", title));
    const rows = distribution(onSite, field, fallback);
    if (!rows.length) panel.append(element("p", "No published data."));
    else {
      const list = element("ul");
      for (const [label, count] of rows) {
        const row = element("li");
        const labelText = `${label} (${count})`;
        row.append(facets[field] ? button(labelText, () => filterDirectory(field, label)) : element("span", labelText));
        const meter = element("meter");
        meter.max = onSite.length;
        meter.value = count;
        meter.setAttribute("aria-label", labelText);
        row.append(meter);
        list.append(row);
      }
      panel.append(list);
    }
    id("charts").append(panel);
  }
}

function outputList() {
  return allProfiles.filter(profile => Object.hasOwn(state.saved, profile.id)).map(profile =>
    [profile.display_name, profile.organization, profile.linkedin_url, state.saved[profile.id]].filter(Boolean).join("\n")
  ).join("\n\n");
}

function initialize(payload) {
  data = payload;
  onSite = data.attendees;
  allProfiles = [...data.featured, ...onSite];
  for (const [field, label] of Object.entries(facets)) {
    const options = field === "expertise_tags" ? distribution(onSite, field).map(([tag]) => tag) : data.taxonomy[field];
    if (options.length) choices(id("filters"), field, label, options);
  }
  const topics = [...new Set([...data.taxonomy.industry_categories, ...allProfiles.flatMap(profile => profile.expertise_tags || [])])].sort();
  choices(id("interests"), "interest", "Choose industries and topics", topics, state.interests);
  id("sort").value = [...id("sort").options].some(option => option.value === state.sort) ? state.sort : "display_name";
  id("directory-form").addEventListener("submit", event => event.preventDefault());
  id("directory-form").addEventListener("input", renderLists);
  id("sort").addEventListener("change", () => { state.sort = id("sort").value; persist(); });
  id("directory-form").addEventListener("reset", () => queueMicrotask(() => {
    state.sort = id("sort").value;
    persist();
    renderLists();
  }));
  id("interests").addEventListener("change", () => {
    state.interests = [...id("interests").querySelectorAll(":checked")].map(input => input.value);
    persist();
    renderLists();
  });
  id("saved-search").addEventListener("input", renderLists);
  id("clear-list").addEventListener("click", () => {
    if (!confirm("Clear all bookmarks and private notes on this device?")) return;
    state.saved = {};
    if (persist()) id("saved-status").textContent = "Your saved list is cleared.";
    renderLists();
    id("saved-search").focus();
  });
  id("copy-list").addEventListener("click", async () => {
    try { await navigator.clipboard.writeText(outputList()); id("saved-status").textContent = "List copied."; }
    catch { id("saved-status").textContent = "Clipboard unavailable. Use Export list instead."; }
  });
  id("export-list").addEventListener("click", () => {
    const url = URL.createObjectURL(new Blob([outputList()], {type: "text/plain;charset=utf-8"}));
    const link = element("a");
    link.href = url;
    link.download = "my-networking-list.txt";
    link.click();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  });
  renderLists();
  renderInsights();
  renderMap({
    name: data.event_label,
    profiles: allProfiles,
    industry: label => filterDirectory("industry_categories", label),
    profile: profile => {
      id("profile-detail").replaceChildren(card(profile, {dialog: true}));
      id("profile-dialog").showModal();
    },
  });
  id("networking-content").hidden = false;
  id("load").hidden = true;
  if (location.hash) document.getElementById(location.hash.slice(1))?.scrollIntoView();
}

try {
  const response = await fetch(new URL("../data/public/networking.json", import.meta.url));
  if (!response.ok) throw new Error(`HTTP ${response.status}`);
  initialize(await response.json());
} catch (error) {
  console.error(error);
  id("load").textContent = "Networking data is unavailable. Reload this page to try again.";
}
