export const facets = {
  industry_categories: "Professional background",
  expertise_tags: "Expertise",
  career_stage: "Career stage",
  networking_interests: "Areas of interest",
};

export function values(profile, field) {
  const value = profile[field];
  return Array.isArray(value) ? value : value ? [value] : [];
}

export function searchable(text) {
  return String(text).normalize("NFKD").replace(/\p{M}/gu, "").toLocaleLowerCase("en");
}

export function matches(profile, query) {
  const fields = ["display_name", "full_name", "preferred_name", "name_aliases", "organization", "professional_title", "industry_categories", "expertise_tags", "professional_summary", "networking_interests"];
  const index = searchable(fields.flatMap(field => values(profile, field)).join(" "));
  return searchable(query).trim().split(/\s+/).every(word => index.includes(word));
}

export function directory(profiles, query, filters, sort, saved) {
  const results = profiles.filter(profile => matches(profile, query) &&
    Object.entries(filters).every(([field, selections]) => !selections.length ||
      selections.some(selection => values(profile, field).includes(selection))) &&
    (sort !== "bookmarks" || Object.hasOwn(saved, profile.id)));
  return results.sort((a, b) => {
    if (sort === "updated_at") return (b.updated_at || "").localeCompare(a.updated_at || "") || compare(a, b);
    if (sort === "industry") return byField(a, b, "industry_categories") || compare(a, b);
    if (sort === "organization") return byField(a, b, "organization") || compare(a, b);
    return compare(a, b);
  });
}

function byField(a, b, field) {
  const left = values(a, field)[0];
  const right = values(b, field)[0];
  return Number(!left) - Number(!right) || (left || "").localeCompare(right || "", "en");
}

function compare(a, b) {
  return byField(a, b, "display_name") || a.id.localeCompare(b.id);
}

export function recommend(profiles, interests) {
  if (!interests.length) return [];
  return profiles.filter(profile => profile.available_on_site === true).map(profile => ({
    profile,
    reasons: interests.filter(interest =>
      [...values(profile, "industry_categories"), ...values(profile, "expertise_tags")].includes(interest)),
  })).filter(match => match.reasons.length)
    .sort((a, b) => b.reasons.length - a.reasons.length || compare(a.profile, b.profile)).slice(0, 6);
}

export function distribution(profiles, field, fallback) {
  const counts = new Map();
  for (const profile of profiles) {
    const labels = values(profile, field);
    for (const label of new Set(labels.length ? labels : fallback ? [fallback] : [])) {
      counts.set(label, (counts.get(label) || 0) + 1);
    }
  }
  return [...counts].sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0], "en"));
}
