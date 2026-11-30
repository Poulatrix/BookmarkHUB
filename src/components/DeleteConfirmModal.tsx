import React, { useEffect } from "react";
import { X, Trash2, AlertTriangle, Loader2, Globe, AlertCircle } from "lucide-react";
import { Bookmark } from "../types";

interface DeleteConfirmModalProps {
  isOpen: boolean;
  bookmarks: Bookmark[];
  isDeleting: boolean;
  errorMsg: string | null;
  onCancel: () => void;
  onConfirm: () => void;
}

function getHostname(rawUrl: string): string {
  try {
    return new URL(rawUrl).hostname.replace(/^www\./, "");
  } catch {
    return rawUrl;
  }
}

export function DeleteConfirmModal({
  isOpen,
  bookmarks,
  isDeleting,
  errorMsg,
  onCancel,
  onConfirm,
}: DeleteConfirmModalProps) {
  useEffect(() => {
    if (!isOpen) return;
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape" && !isDeleting) {
        onCancel();
      }
    };
    window.addEventListener("keydown", handleKeyDown);
    return () => window.removeEventListener("keydown", handleKeyDown);
  }, [isOpen, isDeleting, onCancel]);

  if (!isOpen || bookmarks.length === 0) return null;

  const isBatch = bookmarks.length > 1;
  const single = bookmarks[0];
  const previewItems = bookmarks.slice(0, 12);
  const remainingCount = bookmarks.length - previewItems.length;

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-ink/45 dark:bg-black/75"
      onClick={() => {
        if (!isDeleting) onCancel();
      }}
    >
      <div
        className="w-full max-w-md bg-panel border border-line rounded-card overflow-hidden flex flex-col"
        onClick={(e) => e.stopPropagation()}
        role="dialog"
        aria-modal="true"
        aria-labelledby="delete-confirm-title"
      >
        {/* Header */}
        <div className="px-5 py-4 border-b border-line flex items-center justify-between gap-3">
          <div className="flex items-center gap-3">
            <div className="w-9 h-9 rounded-ctl bg-kobg border border-ko/25 text-ko flex items-center justify-center shrink-0">
              <AlertTriangle className="w-4 h-4" strokeWidth={2} />
            </div>
            <div>
              <h2 id="delete-confirm-title" className="text-[15px] font-bold text-ink leading-tight">
                {isBatch
                  ? `Supprimer ${bookmarks.length} liens sélectionnés ?`
                  : "Supprimer ce lien ?"}
              </h2>
              <p className="text-[12px] text-mut">
                Cette action est irréversible.
              </p>
            </div>
          </div>
          <button
            type="button"
            disabled={isDeleting}
            onClick={onCancel}
            className="p-1.5 text-mut hover:text-ink rounded-ctl hover:bg-hov transition-colors cursor-pointer disabled:opacity-40"
            aria-label="Fermer"
          >
            <X className="w-4 h-4" strokeWidth={1.9} />
          </button>
        </div>

        {/* Body */}
        <div className="p-5 space-y-4">
          {errorMsg && (
            <div className="p-3 rounded-ctl bg-kobg border border-ko/30 text-ko text-xs flex items-start gap-2">
              <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" strokeWidth={1.9} />
              <span>{errorMsg}</span>
            </div>
          )}

          {isBatch ? (
            <div className="space-y-2">
              <p className="text-xs text-mut">
                Les {bookmarks.length} liens suivants seront définitivement supprimés de votre bibliothèque :
              </p>
              <div className="max-h-52 overflow-y-auto space-y-1.5 pr-1">
                {previewItems.map((bm) => (
                  <div
                    key={bm.id}
                    className="px-3 py-2 rounded-ctl bg-app border border-line flex items-center justify-between gap-2 text-xs"
                  >
                    <div className="min-w-0 flex-1">
                      <p className="font-semibold text-ink truncate">{bm.title || bm.url}</p>
                      <p className="text-[11px] text-mut truncate flex items-center gap-1">
                        <Globe className="w-3 h-3 shrink-0" strokeWidth={1.9} />
                        <span>{getHostname(bm.url)}</span>
                      </p>
                    </div>
                    {bm.categoryName && (
                      <span className="px-2 py-0.5 rounded-[5px] bg-wbg border border-line text-[10px] font-semibold text-mut shrink-0 max-w-[120px] truncate">
                        {bm.categoryName}
                      </span>
                    )}
                  </div>
                ))}
                {remainingCount > 0 && (
                  <p className="text-[11px] text-mut font-medium text-center py-1">
                    + {remainingCount} autre{remainingCount > 1 ? "s liens" : " lien"}
                  </p>
                )}
              </div>
            </div>
          ) : (
            <div className="p-3.5 rounded-ctl bg-app border border-line space-y-1.5">
              <div className="flex items-start justify-between gap-2">
                <p className="text-xs font-bold text-ink line-clamp-2 leading-snug">
                  {single.title || single.url}
                </p>
                {single.categoryName && (
                  <span className="px-2 py-0.5 rounded-[5px] bg-wbg border border-line text-[10px] font-semibold text-mut shrink-0">
                    {single.categoryName}
                  </span>
                )}
              </div>
              <p className="text-[11px] text-mut truncate flex items-center gap-1">
                <Globe className="w-3 h-3 shrink-0" strokeWidth={1.9} />
                <span>{single.url}</span>
              </p>
            </div>
          )}
        </div>

        {/* Footer */}
        <div className="px-5 py-3.5 border-t border-line bg-app flex items-center justify-end gap-2">
          <button
            type="button"
            disabled={isDeleting}
            onClick={onCancel}
            className="px-3.5 py-2 rounded-ctl bg-panel hover:bg-hov border border-line text-xs font-semibold text-ink transition-colors cursor-pointer disabled:opacity-40"
          >
            Annuler
          </button>
          <button
            type="button"
            disabled={isDeleting}
            onClick={onConfirm}
            className="px-4 py-2 rounded-ctl bg-ko text-white hover:opacity-90 text-xs font-bold flex items-center gap-1.5 transition-opacity cursor-pointer disabled:opacity-60"
          >
            {isDeleting ? (
              <Loader2 className="w-3.5 h-3.5 animate-spin" strokeWidth={2} />
            ) : (
              <Trash2 className="w-3.5 h-3.5" strokeWidth={2} />
            )}
            <span>
              {isDeleting
                ? "Suppression..."
                : isBatch
                ? `Supprimer (${bookmarks.length})`
                : "Supprimer définitivement"}
            </span>
          </button>
        </div>
      </div>
    </div>
  );
}
