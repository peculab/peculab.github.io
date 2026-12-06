import { distribution, values } from "./networking-model.mjs";

const svgElement = (tag, attributes = {}) => {
  const node = document.createElementNS("http://www.w3.org/2000/svg", tag);
  for (const [name, value] of Object.entries(attributes)) node.setAttribute(name, value);
  return node;
};

export function renderMap({ name, profiles, aggregates = [], industry, profile }) {
  const map = document.getElementById("map");
  const status = document.getElementById("map-status");

  const industrySelect = document.getElementById("map-industry");
  const orgSelect = document.getElementById("map-organization");
  const graph = svgElement("svg", {"aria-label": name, role: "group"});
  map.append(graph);
  let zoom = 1;
  let height = 320;
  const width = 1110;

  const fill = (select, field, fallback) => {
    for (const [label] of distribution(profiles, field, fallback)) select.add(new Option(label, label));
  };
  fill(industrySelect, "industry_categories", "Other / Unclassified");
  fill(orgSelect, "organization");
  document.getElementById("map-industry-control").hidden = industrySelect.options.length < 2;
  document.getElementById("map-organization-control").hidden = orgSelect.options.length < 2;

  function resize() {
    graph.setAttribute("viewBox", `0 0 ${width} ${height}`);
    graph.setAttribute("width", width * zoom);
    graph.setAttribute("height", height * zoom);
  }

  function draw() {
    graph.replaceChildren();

    const industryOf = person => person.industry_categories?.length ? person.industry_categories : ["Other / Unclassified"];
    const shown = profiles.filter(person =>
      (!industrySelect.value || industryOf(person).includes(industrySelect.value)) &&
      (!orgSelect.value || person.organization === orgSelect.value));
    const industries = distribution(shown, "industry_categories", "Other / Unclassified").map(([label]) => label);
    const organizations = distribution(shown, "organization").map(([label]) => label);
    const shownAggregates = industrySelect.value || orgSelect.value ? [] : aggregates;
    height = Math.max(320, 68 * Math.max(shown.length, industries.length + shownAggregates.length, organizations.length));
    status.textContent = shown.length ? `${shown.length} published profiles in view` : "No published profiles in this view.";
    const column = (items, x, label, action) => items.map((item, index) => ({
      x, y: height * (index + .5) / items.length, label: label(item), action: () => action(item), item,
    }));
    const center = {x: 145, y: height / 2, label: name};
    const groups = column([...industries, ...shownAggregates], 410,
      value => typeof value === "string" ? value : `${value.label} (${value.count})`,
      value => industry(value));
    for (const group of groups) {
      if (typeof group.item !== "string") group.action = null;
    }
    const orgs = column(organizations, 675, value => value, value => {
      orgSelect.value = value;
      draw();
      orgSelect.focus();
    });
    const people = column(shown, 945, value => value.display_name, profile);
    function edge(source, target, label) {
      const line = svgElement("path", {
        d: `M${source.x} ${source.y} C${(source.x + target.x) / 2} ${source.y} ${(source.x + target.x) / 2} ${target.y} ${target.x} ${target.y}`,
        fill: "none", stroke: "#9aafc5", "stroke-width": 1.5,
      });
      const title = svgElement("title");
      title.textContent = label;
      line.append(title);
      graph.append(line);
    }
    for (const group of groups) edge(center, group, group.action ? "Industry on a public profile" : "Aggregate industry from registration data");
    for (const person of people) {
      for (const group of groups.filter(group => industryOf(person.item).includes(group.item))) {
        const organization = orgs.find(org => org.item === person.item.organization);
        if (organization) {
          if (!group.organizations) group.organizations = new Set();
          if (!group.organizations.has(organization)) {
            edge(group, organization, "Industry represented by a published profile from this organization");
            group.organizations.add(organization);
          }
        } else edge(group, person, "Profile industry");
      }
      const organization = orgs.find(org => org.item === person.item.organization);
      if (organization) edge(organization, person, "Documented professional affiliation");
    }
    for (const node of [center, ...groups, ...orgs, ...people]) {
      const group = svgElement("g", {transform: `translate(${node.x},${node.y})`});
      const title = svgElement("title");
      title.textContent = node.label;
      group.append(title, svgElement("rect", {
        x: -111, y: -22, width: 222, height: 44, rx: 8,
        fill: node === center ? "#162b45" : people.includes(node) ? "#f6ead3" : "#eaf1f8",
        stroke: "#9aafc5",
      }));
      const label = svgElement("text", {"text-anchor": "middle", y: 5, fill: node === center ? "white" : "#182536", "font-size": 12});
      label.textContent = node.label.length > 34 ? node.label.slice(0, 33) + "…" : node.label;
      group.append(label);
      if (node.action) {
        group.setAttribute("role", "button");
        group.setAttribute("tabindex", 0);
        group.setAttribute("aria-label", node.label);
        group.addEventListener("click", node.action);
        group.addEventListener("keydown", event => {
          if (["Enter", " "].includes(event.key)) { event.preventDefault(); node.action(); }
        });
      }
      graph.append(group);
    }
    resize();
  }

  function magnify(by) {
    zoom = Math.max(.5, Math.min(2.5, zoom * by));
    resize();
  }
  industrySelect.addEventListener("change", draw);
  orgSelect.addEventListener("change", draw);
  document.getElementById("zoom-in").addEventListener("click", () => magnify(1.25));
  document.getElementById("zoom-out").addEventListener("click", () => magnify(.8));
  document.getElementById("reset-map").addEventListener("click", () => {
    industrySelect.value = "";
    orgSelect.value = "";
    zoom = 1;
    draw();
    map.scrollTo(0, 0);
  });
  map.addEventListener("keydown", event => {
    if (event.target !== map) return;
    const offsets = {ArrowLeft: [-80, 0], ArrowRight: [80, 0], ArrowUp: [0, -80], ArrowDown: [0, 80]};
    if (offsets[event.key]) { event.preventDefault(); map.scrollBy(...offsets[event.key]); }
    if (event.key === "+" || event.key === "-") { event.preventDefault(); magnify(event.key === "+" ? 1.25 : .8); }
  });
  draw();
}
