import React from "react";
import { WifiOff } from "lucide-react";
import { useOnlineStatus } from "../hooks/useOnlineStatus";

export const OfflineIndicator: React.FC = () => {
  const isOnline = useOnlineStatus();

  if (isOnline) return null;

  return (
    <div
      role="status"
      aria-live="polite"
      className="fixed bottom-4 left-4 z-50 flex items-center gap-2 rounded-card bg-panel border border-line px-3.5 py-2 text-xs font-semibold text-ink shadow-lg"
    >
      <WifiOff className="w-3.5 h-3.5 text-ko shrink-0" strokeWidth={2} />
      <span>Mode hors ligne — Données en cache affichées</span>
    </div>
  );
};
