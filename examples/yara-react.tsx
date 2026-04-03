import { useEffect } from "react";
import {
  initYaraAnalytics,
  trackFplSquadSyncCompleted,
  trackLabNotesOpened,
  trackPlayerSelected
} from "./yara";

initYaraAnalytics({
  apiUrl: "http://localhost:4000",
  // ingestKey: "internal-ingest-key"
});

export function PlayerLabPage({ playerName }: { playerName: string }) {
  useEffect(() => {
    void trackLabNotesOpened({
      player: playerName
    });
  }, [playerName]);

  return (
    <button
      type="button"
      onClick={() => {
        void trackPlayerSelected({
          player: playerName
        });
      }}
    >
      Select player
    </button>
  );
}

export function syncFplSquad(players: string[]) {
  void trackFplSquadSyncCompleted({
    playersSynced: players.length
  });
}
