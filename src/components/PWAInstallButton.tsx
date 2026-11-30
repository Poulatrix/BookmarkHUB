import React, { useState } from "react";
import { Download, Share, PlusSquare, X, Smartphone } from "lucide-react";
import { usePWAInstall } from "../hooks/usePWAInstall";

interface PWAInstallButtonProps {
  variant?: "header" | "sidebar";
}

export const PWAInstallButton: React.FC<PWAInstallButtonProps> = ({
  variant = "header",
}) => {
  const { isInstallable, isInstalled, isIOS, install } = usePWAInstall();
  const [showIOSGuide, setShowIOSGuide] = useState(false);

  if (isInstalled) {
    return null;
  }

  if (isInstallable) {
    if (variant === "sidebar") {
      return (
        <button
          type="button"
          onClick={install}
          className="w-full px-2.5 py-2 rounded-ctl text-[13px] font-semibold text-sbink hover:text-ink hover:bg-sbhov flex items-center gap-2.5 transition-colors cursor-pointer"
        >
          <Download className="w-4 h-4 shrink-0" strokeWidth={1.9} />
          <span className="truncate whitespace-nowrap">Installer l&apos;application</span>
        </button>
      );
    }

    return (
      <button
        type="button"
        onClick={install}
        title="Installer Bookmark Manager IA sur votre appareil"
        className="flex items-center gap-1.5 px-2.5 sm:px-3 py-1.5 sm:py-2 rounded-ctl bg-panel hover:bg-hov text-ink border border-line text-xs font-semibold transition-colors whitespace-nowrap shrink-0 cursor-pointer"
      >
        <Download className="w-4 h-4" strokeWidth={1.9} />
        <span className="hidden sm:inline">Installer</span>
      </button>
    );
  }

  if (isIOS) {
    return (
      <>
        {variant === "sidebar" ? (
          <button
            type="button"
            onClick={() => setShowIOSGuide(true)}
            className="w-full px-2.5 py-2 rounded-ctl text-[13px] font-semibold text-sbink hover:text-ink hover:bg-sbhov flex items-center gap-2.5 transition-colors cursor-pointer"
          >
            <Smartphone className="w-4 h-4 shrink-0" strokeWidth={1.9} />
            <span className="truncate whitespace-nowrap">Installer sur iOS</span>
          </button>
        ) : (
          <button
            type="button"
            onClick={() => setShowIOSGuide(true)}
            title="Installer sur iPhone / iPad"
            className="flex items-center gap-1.5 px-2.5 sm:px-3 py-1.5 sm:py-2 rounded-ctl bg-panel hover:bg-hov text-ink border border-line text-xs font-semibold transition-colors whitespace-nowrap shrink-0 cursor-pointer"
          >
            <Download className="w-4 h-4" strokeWidth={1.9} />
            <span className="hidden sm:inline">Installer</span>
          </button>
        )}

        {showIOSGuide && (
          <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-ink/45 dark:bg-black/75">
            <div className="w-full max-w-sm bg-panel border border-line rounded-card p-6 space-y-4">
              <div className="flex items-center justify-between gap-3">
                <h3 className="text-[15px] font-bold text-ink">
                  Installer sur iPhone / iPad
                </h3>
                <button
                  type="button"
                  onClick={() => setShowIOSGuide(false)}
                  aria-label="Fermer"
                  className="p-1.5 text-mut hover:text-ink rounded-ctl hover:bg-hov transition-colors cursor-pointer"
                >
                  <X className="w-4 h-4" strokeWidth={1.9} />
                </button>
              </div>

              <div className="space-y-3 text-xs text-ink leading-relaxed">
                <div className="flex items-start gap-2.5 p-3 rounded-ctl bg-app border border-line">
                  <Share className="w-4 h-4 text-ink shrink-0 mt-0.5" strokeWidth={1.9} />
                  <span>
                    1. Appuyez sur le bouton <strong>Partager</strong> dans la barre de Safari.
                  </span>
                </div>
                <div className="flex items-start gap-2.5 p-3 rounded-ctl bg-app border border-line">
                  <PlusSquare className="w-4 h-4 text-ink shrink-0 mt-0.5" strokeWidth={1.9} />
                  <span>
                    2. Faites défiler vers le bas puis touchez{" "}
                    <strong>Sur l&apos;écran d&apos;accueil</strong>.
                  </span>
                </div>
              </div>

              <button
                type="button"
                onClick={() => setShowIOSGuide(false)}
                className="w-full py-2 rounded-ctl bg-acc text-accink text-xs font-bold hover:opacity-90 transition-opacity cursor-pointer"
              >
                Compris
              </button>
            </div>
          </div>
        )}
      </>
    );
  }

  return null;
};
