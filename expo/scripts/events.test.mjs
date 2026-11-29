import assert from "node:assert/strict";
import test from "node:test";
import { fetchEvents } from "../lib/events.ts";
import { getAvailableCategories, getCategorySubTags, matchesEventCategory } from "../constants/tagHierarchy.ts";

test("fetchEvents preserves occurrences from the backend feed", async (t) => {
  const shows = [
    {
      source: "parken",
      source_id: "parken-1",
      title: "Putti Plutti Pott",
      start_at: "2099-11-28T13:00:00",
      url: "https://tickets.example/13",
    },
    {
      source: "parken",
      source_id: "parken-2",
      title: "Putti Plutti Pott",
      start_at: "2099-11-28T16:00:00",
      url: "https://tickets.example/16",
    },
  ];
  const screenings = [
    {
      source: "odeon",
      source_id: "odeon-1",
      title: "Testfilm",
      start_at: "2099-11-28T18:00:00",
      url: "https://www.odeonkino.no/film/testfilm/",
    },
    {
      source: "odeon",
      source_id: "odeon-2",
      title: "Testfilm",
      start_at: "2099-11-28T21:00:00",
      url: "https://www.odeonkino.no/film/testfilm/",
    },
  ];
  const recurring = [
    {
      source: "friskus",
      source_id: "friskus-market-evening",
      title: "Julemarked ved sjøen",
      start_at: "2099-11-28T19:00:00",
      url: "https://events.example/market-evening",
    },
    {
      source: "friskus",
      source_id: "friskus-market-morning",
      title: "Julemarked ved sjøen – søndag",
      start_at: "2099-11-29T10:00:00",
      url: "https://events.example/market-morning",
    },
  ];

  const events = [...shows, ...screenings, ...recurring];
  t.mock.method(globalThis, "fetch", async () => Response.json({
    events,
    failed_sources: [],
    generated_at: "2099-11-27T12:00:00Z",
    total: events.length,
  }));

  const result = await fetchEvents();

  await t.test("keeps both same-day theatre performances and their ticket URLs", () => {
    assert.deepEqual(result.filter((event) => event.source === "parken"), shows);
  });

  await t.test("keeps both cinema screenings when they share a film URL", () => {
    assert.deepEqual(result.filter((event) => event.source === "odeon"), screenings);
  });

  await t.test("keeps similarly named occurrences on consecutive days less than 24 hours apart", () => {
    assert.deepEqual(result.filter((event) => event.source === "friskus"), recurring);
  });
});

test("published main categories make tabs and events available without tags", () => {
  const concert = { source: "ticketmaster", category_ids: ["konsert"] };
  const workshop = { source: "friskus", category_ids: ["kultur", "barn"], tags: [] };
  assert.deepEqual(getAvailableCategories([concert, workshop]).map(({ key }) => key),
    ["konsert", "kultur", "barn"]);
  assert.deepEqual(getCategorySubTags([concert], "konsert"), []);
  assert.equal(matchesEventCategory(concert, "konsert", []), true);
  assert.equal(matchesEventCategory(workshop, "barn", []), true);
  assert.equal(matchesEventCategory(workshop, "konsert", []), false);
  assert.equal(matchesEventCategory({ source: "friskus" }, "all", []), true);
});

test("legacy feed recognizes the rock and IMAX examples and cinema without any tags", () => {
  const rock = { source: "ticketmaster", tags: ["Rock"] };
  const imax = { source: "odeon", tags: ["imax"] };
  const noGenre = { source: "odeon" };

  assert.deepEqual(getAvailableCategories([rock, imax, noGenre]).map(({ key }) => key),
    ["kino", "konsert"]);
  assert.deepEqual(getCategorySubTags([imax, noGenre], "kino"), ["imax"]);
  assert.equal(matchesEventCategory(rock, "konsert", ["rock"]), true);
  assert.equal(matchesEventCategory(imax, "kino", ["imax"]), true);
  assert.equal(matchesEventCategory(noGenre, "kino", []), true);
  assert.equal(matchesEventCategory(noGenre, "kino", ["imax"]), false);
});

test("category selection scopes subtags to the requested main category", () => {
  const culture = { source: "parken", category_ids: ["kultur"], tags: ["rock", "teater"] };
  const concert = { source: "parken", category_ids: ["konsert"], tags: ["julekonsert"] };
  const unclassified = { source: "parken", category_ids: [], tags: ["rock"] };
  assert.deepEqual(getCategorySubTags([culture, concert, unclassified], "konsert"), ["julekonsert"]);
  assert.equal(matchesEventCategory(culture, "konsert", ["rock"]), false);
  assert.equal(matchesEventCategory(unclassified, "konsert", []), false);
});
