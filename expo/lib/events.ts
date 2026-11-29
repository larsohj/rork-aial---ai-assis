import type { EventData, EventsResponse } from "@/types/event";

const EVENTS_URL = "https://raw.githubusercontent.com/larsohj/iaal/main/docs/events.json";

let cachedResponse: EventsResponse | null = null;
let cacheTimestamp = 0;
const CACHE_TTL_MS = 5 * 60 * 1000;

async function fetchEventsJson(): Promise<EventsResponse> {
  const now = Date.now();
  if (cachedResponse && now - cacheTimestamp < CACHE_TTL_MS) {
    console.log("[events] Using cached events JSON");
    return cachedResponse;
  }
  const response = await fetchWithRetry(EVENTS_URL);
  if (!response.ok) {
    throw new Error(`Kunne ikke laste arrangementer (HTTP ${response.status})`);
  }
  const json: EventsResponse = await response.json();
  cachedResponse = json;
  cacheTimestamp = now;
  return json;
}

async function fetchWithRetry(url: string, retries = 3, delayMs = 1500): Promise<Response> {
  for (let attempt = 1; attempt <= retries; attempt++) {
    try {
      console.log(`[events] Fetch attempt ${attempt}/${retries}: ${url}`);
      const controller = new AbortController();
      const timeout = setTimeout(() => controller.abort(), 15000);
      const response = await fetch(url, {
        headers: { "Cache-Control": "no-cache" },
        signal: controller.signal,
      });
      clearTimeout(timeout);
      return response;
    } catch (err) {
      console.warn(`[events] Fetch attempt ${attempt} failed:`, err);
      if (attempt === retries) {
        throw new Error(`Kunne ikke koble til server etter ${retries} forsøk`);
      }
      const wait = delayMs * attempt;
      console.log(`[events] Retrying in ${wait}ms...`);
      await new Promise((r) => setTimeout(r, wait));
    }
  }
  throw new Error("Fetch failed after all retries");
}

export async function fetchEvents(): Promise<EventData[]> {
  console.log("[events] Fetching events from GitHub CDN...");

  const json = await fetchEventsJson();
  console.log(`[events] Received ${json.events.length} events, generated at ${json.generated_at}`);

  if (json.failed_sources.length > 0) {
    console.warn("[events] Failed sources:", json.failed_sources);
  }

  const allData = json.events;

  const sourceCounts: Record<string, number> = {};
  allData.forEach((e) => {
    const src = e.source || "(unknown)";
    sourceCounts[src] = (sourceCounts[src] || 0) + 1;
  });
  console.log("[events] Sources:", JSON.stringify(sourceCounts));

  if (allData.length === 0) {
    console.warn("[events] No events in response");
    return [];
  }

  const now = new Date();
  const upcoming = allData.filter((e) => {
    if (!e.start_at) return true;
    const startDate = new Date(e.start_at);
    if (startDate >= now) return true;
    if (e.end_at) {
      const endDate = new Date(e.end_at);
      return endDate >= now;
    }
    return false;
  });

  console.log(`[events] After date filter: ${upcoming.length} upcoming (of ${allData.length} total)`);

  // The backend already merges duplicate listings for the same occurrence.
  return upcoming;
}

export async function fetchAllCities(): Promise<string[]> {
  console.log("[events] Extracting cities from events...");

  try {
    const json = await fetchEventsJson();
    const allCities = json.events
      .map((e) => e.city)
      .filter((c): c is string => !!c && c.trim().length > 0);
    const unique = [...new Set(allCities)].sort();
    console.log(`[events] Found ${unique.length} unique cities:`, unique);
    return unique;
  } catch (err) {
    console.error("[events] Exception fetching cities:", err);
    return [];
  }
}

export async function fetchAllTags(): Promise<string[]> {
  console.log("[events] Extracting tags from events...");

  try {
    const json = await fetchEventsJson();
    const allTags = json.events.flatMap((e) => e.tags ?? []);
    const unique = [...new Set(allTags)].sort();
    console.log(`[events] Found ${unique.length} unique tags:`, unique);
    return unique;
  } catch (err) {
    console.error("[events] Exception fetching tags:", err);
    return [];
  }
}
