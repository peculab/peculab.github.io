import assert from "node:assert/strict";
import { test } from "node:test";
import { directory, distribution, recommend } from "../../natea-digitimes-2026/assets/networking-model.mjs";

const attendees = [
  {id: "a", display_name: "Zoë Sample", name_aliases: ["測試"], organization: "Alpha", industry_categories: ["AI", "Hardware"], career_stage: "Executive", available_on_site: true},
  {id: "b", display_name: "Alex Sample", organization: "Beta", industry_categories: ["AI"], career_stage: "Professional", available_on_site: false},
];

test("searches across accents, native names, and organizations", () => {
  assert.deepEqual(directory(attendees, "zoe alpha", {}, "display_name", {}).map(p => p.id), ["a"]);
  assert.deepEqual(directory(attendees, "測試", {}, "display_name", {}).map(p => p.id), ["a"]);
});

test("combines facets and sorts approved entries", () => {
  assert.deepEqual(directory(attendees, "", {industry_categories: ["Hardware", "AI"], career_stage: ["Executive"]}, "display_name", {}).map(p => p.id), ["a"]);
  assert.deepEqual(directory(attendees, "", {}, "display_name", {}).map(p => p.id), ["b", "a"]);
  assert.deepEqual(directory(attendees, "", {}, "organization", {}).map(p => p.id), ["a", "b"]);
  assert.deepEqual(directory(attendees, "", {}, "bookmarks", {b: ""}).map(p => p.id), ["b"]);
});

test("counts overlapping industries and recommends only confirmed on-site profiles", () => {
  assert.deepEqual(distribution(attendees, "industry_categories"), [["AI", 2], ["Hardware", 1]]);
  assert.deepEqual(recommend(attendees, ["AI"]).map(match => [match.profile.id, match.reasons]), [["a", ["AI"]]]);
});
