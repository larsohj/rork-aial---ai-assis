import type { EventData } from "../types/event";

export interface TagCategory {
  key: string;
  label: string;
  icon: string;
  children: string[];
}

export const TAG_HIERARCHY: TagCategory[] = [
  {
    key: "kino",
    label: "Kino",
    icon: "film",
    children: [
      "action",
      "animasjon",
      "barnefilm",
      "biografi",
      "dokumentar",
      "drama",
      "eventyr",
      "familiefilm",
      "fantasy",
      "komedie",
      "krim",
      "musikkfilm",
      "romantikk",
      "sci-fi",
      "skrekkfilm",
      "sort komedie",
      "superheltfilm",
      "thriller",
      "imax",
      "isense",
      "luxe",
    ],
  },
  {
    key: "konsert",
    label: "Konserter",
    icon: "music",
    children: [
      "jazz", "klassisk", "populaermusikk", "populærmusikk", "julekonsert",
      "folkemusikk", "rock", "pop", "metal", "hip-hop/rap", "country",
      "blues", "folk", "r&b", "reggae", "dance/electronic",
    ],
  },
  {
    key: "kultur",
    label: "Kultur",
    icon: "palette",
    children: [
      "teater", "dans", "kunst", "foredrag", "historie", "litteratur",
      "forestilling", "scenekunst", "museum", "utstilling",
    ],
  },
  {
    key: "sport",
    label: "Sport & Friluft",
    icon: "mountain",
    children: ["fotball", "friluftsliv", "tur", "kyst", "natur", "yoga"],
  },
  {
    key: "barn",
    label: "Barn",
    icon: "baby",
    children: ["familie"],
  },
  {
    key: "humor",
    label: "Humor",
    icon: "laugh",
    children: ["standup", "stand-up", "comedy"],
  },
];

type CategorizedEvent = Pick<EventData, "source" | "tags" | "category_ids">;

const categoryByKey = new Map(TAG_HIERARCHY.map((category) => [category.key, category]));
const categoryByTag = new Map(
  TAG_HIERARCHY.flatMap((category) =>
    [category.key, ...category.children].map((tag) => [tag, category.key] as const)
  )
);
categoryByTag.set("musikk", "konsert");

function normalizeTag(tag: string): string {
  return tag.normalize("NFKC").trim().toLowerCase();
}

export function getEventCategoryKeys(event: CategorizedEvent): string[] {
  const keys = new Set<string>();
  if (event.source === "odeon") keys.add("kino");

  if (event.category_ids) {
    for (const key of event.category_ids) {
      if (categoryByKey.has(key)) keys.add(key);
    }
  } else if (event.source !== "odeon") {
    for (const tag of event.tags ?? []) {
      const key = categoryByTag.get(normalizeTag(tag));
      if (key) keys.add(key);
    }
  }

  return [...keys];
}

export function getAvailableCategories(events: CategorizedEvent[]): TagCategory[] {
  const keys = new Set(events.flatMap(getEventCategoryKeys));
  return TAG_HIERARCHY.filter((category) => keys.has(category.key));
}

export function getCategorySubTags(events: CategorizedEvent[], categoryKey: string): string[] {
  const category = categoryByKey.get(categoryKey);
  if (!category) return [];

  const tags = new Set(events
    .filter((event) => getEventCategoryKeys(event).includes(categoryKey))
    .flatMap((event) => (event.tags ?? []).map(normalizeTag)));
  return category.children.filter((tag) => tags.has(tag));
}

export function matchesEventCategory(
  event: CategorizedEvent,
  categoryKey: string,
  selectedSubTags: string[],
): boolean {
  if (categoryKey === "all") return true;
  if (!getEventCategoryKeys(event).includes(categoryKey)) return false;
  return selectedSubTags.length === 0 ||
    (event.tags ?? []).some((tag) => selectedSubTags.includes(normalizeTag(tag)));
}
