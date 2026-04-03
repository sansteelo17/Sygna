import type { InsightContext } from "./analytics.js";

export interface DailyInsight {
  mode: "rules" | "llm";
  summary: string;
  whatChanged: string;
  anomaly: string | null;
  generatedAt: string;
}

function describeChange(value: number | null, label: string): string {
  if (value === null) {
    return `${label} are newly active compared with yesterday`;
  }

  if (value === 0) {
    return `${label} are flat versus yesterday`;
  }

  if (value > 0) {
    return `${label} are up ${Math.round(value)}% versus yesterday`;
  }

  return `${label} are down ${Math.abs(Math.round(value))}% versus yesterday`;
}

function detectAnomaly(trends: InsightContext["trends"]): string | null {
  if (trends.length < 3) {
    return null;
  }

  const today = trends[trends.length - 1];
  const baseline = trends.slice(0, -1).slice(-7);
  const average = baseline.reduce((sum, point) => sum + point.pageviews, 0) / baseline.length;

  if (!average) {
    return null;
  }

  const ratio = today.pageviews / average;

  if (ratio >= 1.8 && today.pageviews - average >= 25) {
    return `Today is tracking ${ratio.toFixed(1)}x above the recent 7-day pageview baseline.`;
  }

  if (ratio <= 0.5 && average - today.pageviews >= 25) {
    return `Today is tracking ${(1 / ratio).toFixed(1)}x below the recent 7-day pageview baseline.`;
  }

  return null;
}

export function buildRuleInsights(context: InsightContext): DailyInsight {
  const { overview, pages, referrers, events, trends } = context;
  const { project, today, change, topPage, topSource } = overview;
  const topEvent = events[0]?.label || null;
  const anomaly = detectAnomaly(trends);

  const summary = today.pageviews === 0 && today.sessions === 0
    ? `No traffic has been recorded for ${project.name} yet today. The current ${overview.windowDays}-day window is led by ${topPage || "no page activity yet"} with ${topSource || "direct"} as the strongest source so far.`
    : `${project.name} recorded ${today.pageviews} pageviews from ${today.sessions} sessions and ${today.visitors} visitors today. ${describeChange(change.pageviews, "Pageviews")}. ${topSource ? `Top traffic source is ${topSource}.` : "Traffic is currently direct-heavy."}`;

  const whatChangedParts = [
    describeChange(change.sessions, "Sessions"),
    describeChange(change.visitors, "Visitors"),
    describeChange(change.customEvents, "Custom events")
  ];

  if (topPage) {
    whatChangedParts.push(`${topPage} is the busiest page in the current ${overview.windowDays}-day window`);
  }

  if (referrers[0]) {
    whatChangedParts.push(`${referrers[0].label} is leading source traffic with ${referrers[0].count} events`);
  }

  if (topEvent) {
    whatChangedParts.push(`${topEvent} is the most frequent custom event`);
  }

  return {
    mode: "rules",
    summary,
    whatChanged: `${whatChangedParts.join(". ")}.`,
    anomaly,
    generatedAt: new Date().toISOString()
  };
}
