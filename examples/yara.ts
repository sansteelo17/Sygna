import { createSygnaClient } from "@sygna/sdk";

export interface YaraAnalyticsOptions {
  apiUrl: string;
  ingestKey?: string;
}

export interface PlayerContext {
  player: string;
}

export interface SquadSyncContext {
  playersSynced: number;
}

let sygna = createSygnaClient({
  projectKey: "yara",
  projectName: "Yara",
  apiUrl: "http://localhost:4000",
  autoPageviews: true,
  onError(error) {
    console.error("Yara analytics failed", error);
  }
});

export function initYaraAnalytics(options: YaraAnalyticsOptions): void {
  sygna.destroy();
  sygna = createSygnaClient({
    projectKey: "yara",
    projectName: "Yara",
    apiUrl: options.apiUrl,
    ingestKey: options.ingestKey,
    autoPageviews: true,
    onError(error) {
      console.error("Yara analytics failed", error);
    }
  });

  sygna.init();
}

export function trackYaraPageView(): Promise<void> {
  return sygna.trackPageView();
}

export function trackLabNotesOpened(context: PlayerContext): Promise<void> {
  return sygna.trackEvent("lab_notes_opened", {
    player: context.player
  });
}

export function trackPlayerSelected(context: PlayerContext): Promise<void> {
  return sygna.trackEvent("player_selected", {
    player: context.player,
    surface: "lab_page"
  });
}

export function trackFplSquadSyncCompleted(context: SquadSyncContext): Promise<void> {
  return sygna.trackEvent("fpl_squad_sync_completed", {
    playersSynced: context.playersSynced
  });
}
