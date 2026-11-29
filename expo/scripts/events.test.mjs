import assert from "node:assert/strict";
import test from "node:test";
import { fetchEvents } from "../lib/events.ts";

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
