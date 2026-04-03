import { ingestEvents } from "./analytics.js";

const now = new Date();
const projects = [
  {
    projectKey: "yara",
    projectName: "Yara",
    pages: ["/", "/players/bukayo-saka", "/team/arsenal", "/fpl-squad"],
    events: ["player_selected", "lab_notes_opened", "fpl_squad_sync_completed"],
    sources: ["reddit.com", "x.com", "direct"]
  },
  {
    projectKey: "salespot",
    projectName: "SaleSpot",
    pages: ["/", "/become-vendor", "/shops", "/cart"],
    events: ["vendor_waitlist_submitted", "shop_viewed", "checkout_started"],
    sources: ["instagram.com", "whatsapp.com", "direct"]
  }
] as const;

const rows: Array<Record<string, unknown>> = [];
const BATCH_SIZE = 100;

for (const project of projects) {
  for (let dayOffset = 8; dayOffset >= 0; dayOffset -= 1) {
    const eventCount = 14 + (8 - dayOffset) * 4 + (project.projectKey === "yara" ? 3 : 0);
    for (let index = 0; index < eventCount; index += 1) {
      const timestamp = new Date(now.getTime() - dayOffset * 24 * 60 * 60 * 1000 + index * 11 * 60 * 1000);
      const visitorId = `${project.projectKey}-visitor-${(index % 11) + 1}`;
      const sessionId = `${project.projectKey}-session-${dayOffset}-${(index % 7) + 1}`;
      const path = project.pages[index % project.pages.length];
      const source = project.sources[index % project.sources.length];

      rows.push({
        projectKey: project.projectKey,
        projectName: project.projectName,
        type: "pageview",
        name: "page_view",
        path,
        url: `https://${project.projectKey}.example.com${path}`,
        referrer: source === "direct" ? undefined : `https://${source}/story/${index}`,
        sessionId,
        visitorId,
        timestamp: timestamp.toISOString(),
        utmSource: source === "direct" ? undefined : source,
        utmMedium: source === "direct" ? undefined : "social"
      });

      if (index % 3 === 0) {
        rows.push({
          projectKey: project.projectKey,
          projectName: project.projectName,
          type: "event",
          name: project.events[index % project.events.length],
          path,
          url: `https://${project.projectKey}.example.com${path}`,
          referrer: source === "direct" ? undefined : `https://${source}/story/${index}`,
          sessionId,
          visitorId,
          timestamp: new Date(timestamp.getTime() + 60 * 1000).toISOString(),
          payload: {
            slot: index,
            variant: dayOffset % 2 === 0 ? "A" : "B"
          },
          utmSource: source === "direct" ? undefined : source,
          utmMedium: source === "direct" ? undefined : "social"
        });
      }
    }
  }
}

let accepted = 0;
let rejected = 0;

for (let index = 0; index < rows.length; index += BATCH_SIZE) {
  const result = ingestEvents({ events: rows.slice(index, index + BATCH_SIZE) });
  accepted += result.accepted;
  rejected += result.rejected;
}

if (rejected > 0) {
  throw new Error(`Seed rejected ${rejected} events. Check the seed payloads.`);
}

console.log(`Seeded ${accepted} events across ${projects.length} demo projects.`);
