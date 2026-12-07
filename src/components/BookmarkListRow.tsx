import React, { useState, useRef, useEffect } from "react";
import {
  ExternalLink,
  Copy,
  Check,
  Star,
  Trash2,
  Edit2,
  Sparkles,
  Globe,
  Info,
  StickyNote,
  Eye,
  GripVertical,
} from "lucide-react";
import { Bookmark } from "../types";
import { updateBookmarkInFirestore, deleteBookmarkFromFirestore } from "../lib/bookmarkService";
import {
  buildImageProxyUrl,
  getDomainFaviconUrl,
  getInitialPreviewSrc,
  isFaviconOrIconUrl,
} from "../lib/imageUtils";

interface BookmarkListRowProps {
  key?: React.Key;
  bookmark: Bookmark;
  onTagClick?: (tag: string) => void;
  onEdit: (bookmark: Bookmark) => void;
  onDelete?: (bookmark: Bookmark) => void;
  onPreview?: (bookmark: Bookmark) => void;
  isVectorResult?: boolean;
  selectionMode?: boolean;
  selected?: boolean;
  selectedIds?: string[];
  onToggleSelect?: (id: string) => void;
  onDragStartBookmark?: (ids: string[]) => void;
  onDragEndBookmark?: () => void;
}

export function BookmarkListRow({
  bookmark,
  onTagClick,
  onEdit,
  onDelete,
  onPreview,
  isVectorResult,
  selectionMode = false,
  selected = false,
  selectedIds = [],
  onToggleSelect,
  onDragStartBookmark,
  onDragEndBookmark,
}: BookmarkListRowProps) {
  const [copied, setCopied] = useState(false);
  const [imgSrc, setImgSrc] = useState<string>(() =>
    getInitialPreviewSrc(bookmark.imageUrl, bookmark.url)
  );
  const [proxyAttempted, setProxyAttempted] = useState<boolean>(() =>
    getInitialPreviewSrc(bookmark.imageUrl, bookmark.url).startsWith("/api/image-proxy")
  );
  const [faviconAttempted, setFaviconAttempted] = useState(false);
  const [isSmallIcon, setIsSmallIcon] = useState<boolean>(() =>
    isFaviconOrIconUrl(getInitialPreviewSrc(bookmark.imageUrl, bookmark.url))
  );
  const [imgError, setImgError] = useState(false);
  const [confirmDelete, setConfirmDelete] = useState(false);
  const [infoHovered, setInfoHovered] = useState(false);
  const [infoPinned, setInfoPinned] = useState(false);
  const infoContainerRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const next = getInitialPreviewSrc(bookmark.imageUrl, bookmark.url);
    setImgSrc(next);
    setProxyAttempted(next.startsWith("/api/image-proxy"));
    setFaviconAttempted(false);
    setIsSmallIcon(isFaviconOrIconUrl(next));
    setImgError(false);
  }, [bookmark.id, bookmark.imageUrl, bookmark.url]);

  const showInfoPopover = infoHovered || infoPinned;
  const infoText = bookmark.summary || bookmark.description;
  const hasInfo = Boolean(infoText || bookmark.notes);

  useEffect(() => {
    if (!infoPinned) return;
    const handleOutside = (event: MouseEvent) => {
      if (infoContainerRef.current && !infoContainerRef.current.contains(event.target as Node)) {
        setInfoPinned(false);
      }
    };
    const handleEscape = (event: KeyboardEvent) => {
      if (event.key === "Escape") setInfoPinned(false);
    };
    document.addEventListener("mousedown", handleOutside);
    document.addEventListener("keydown", handleEscape);
    return () => {
      document.removeEventListener("mousedown", handleOutside);
      document.removeEventListener("keydown", handleEscape);
    };
  }, [infoPinned]);

  const handleCopy = async (e: React.MouseEvent) => {
    e.stopPropagation();
    try {
      await navigator.clipboard.writeText(bookmark.url);
      setCopied(true);
      setTimeout(() => setCopied(false), 2000);
    } catch {
      // fallback
    }
  };

  const handleToggleFavorite = async (e: React.MouseEvent) => {
    e.stopPropagation();
    try {
      await updateBookmarkInFirestore(bookmark.id, {
        favorite: !bookmark.favorite,
      });
    } catch (err) {
      console.error(err);
    }
  };

  const handleDelete = async (e: React.MouseEvent) => {
    e.stopPropagation();
    if (onDelete) {
      onDelete(bookmark);
      return;
    }
    if (!confirmDelete) {
      setConfirmDelete(true);
      setTimeout(() => setConfirmDelete(false), 3500);
      return;
    }
    try {
      await deleteBookmarkFromFirestore(bookmark.id);
    } catch (err) {
      console.error(err);
    }
  };

  const domain = (() => {
    try {
      return new URL(bookmark.url).hostname.replace(/^www\./, "");
    } catch {
      return bookmark.url;
    }
  })();

  const similarityPct = bookmark.similarityScore
    ? Math.round(bookmark.similarityScore * 100)
    : null;

  const handleDragStart = (e: React.DragEvent<HTMLDivElement>) => {
    const idsToDrag =
      selected && selectedIds.length > 1 ? selectedIds : [bookmark.id];
    e.dataTransfer.setData(
      "application/x-bookmark-ids",
      JSON.stringify(idsToDrag)
    );
    e.dataTransfer.setData("text/plain", bookmark.title || bookmark.url);
    e.dataTransfer.effectAllowed = "move";
    onDragStartBookmark?.(idsToDrag);
  };

  const handleDragEnd = () => {
    onDragEndBookmark?.();
  };

  return (
    <div
      draggable
      onDragStart={handleDragStart}
      onDragEnd={handleDragEnd}
      onClick={() => {
        if (selectionMode && onToggleSelect) {
          onToggleSelect(bookmark.id);
        }
      }}
      className={`group relative bg-panel hover:bg-hov border rounded-card p-3.5 transition-colors flex flex-col sm:flex-row items-start sm:items-center justify-between gap-4 ${
        selectionMode && onToggleSelect
          ? "cursor-pointer"
          : "cursor-grab active:cursor-grabbing"
      } ${
        selected
          ? "border-ink dark:border-acc ring-1 ring-ink/30 dark:ring-acc/40 bg-hov"
          : "border-line"
      }`}
    >
      <div className="flex items-center gap-3 flex-1 min-w-0">
        <span
          title="Glisser vers une section"
          className="text-mut group-hover:text-ink transition-colors shrink-0 hidden sm:inline-flex"
        >
          <GripVertical className="w-4 h-4" strokeWidth={1.9} />
        </span>

        {onToggleSelect && (
          <button
            type="button"
            onClick={(e) => {
              e.stopPropagation();
              onToggleSelect(bookmark.id);
            }}
            aria-label={selected ? "Désélectionner ce lien" : "Sélectionner ce lien"}
            className={`w-6 h-6 rounded-[5px] border shrink-0 flex items-center justify-center transition-colors cursor-pointer ${
              selected
                ? "bg-acc border-acc text-accink"
                : selectionMode
                ? "bg-app border-line text-transparent hover:border-ink"
                : "bg-app border-line text-transparent hover:border-ink opacity-50 group-hover:opacity-100 focus:opacity-100"
            }`}
          >
            <Check className="w-3.5 h-3.5" strokeWidth={2.2} />
          </button>
        )}

        {/* Thumbnail */}
        <div className="w-12 h-12 rounded-ctl bg-wbg border border-line overflow-hidden shrink-0 flex items-center justify-center">
          {imgSrc && !imgError ? (
            <img
              src={imgSrc}
              alt={bookmark.title}
              loading="lazy"
              draggable={false}
              referrerPolicy="no-referrer"
              className={
                isSmallIcon || isFaviconOrIconUrl(imgSrc)
                  ? "w-6 h-6 object-contain"
                  : "w-full h-full object-cover"
              }
              onLoad={(e) => {
                const { naturalWidth, naturalHeight } = e.currentTarget;
                if (naturalWidth > 0 && naturalWidth <= 64 && naturalHeight <= 64) {
                  setIsSmallIcon(true);
                }
              }}
              onError={() => {
                if (!proxyAttempted) {
                  setProxyAttempted(true);
                  setImgSrc(buildImageProxyUrl(bookmark.imageUrl, bookmark.url));
                  return;
                }
                if (!faviconAttempted) {
                  const fav = getDomainFaviconUrl(bookmark.url);
                  if (fav) {
                    setFaviconAttempted(true);
                    setIsSmallIcon(true);
                    setImgSrc(fav);
                    return;
                  }
                }
                setImgError(true);
              }}
            />
          ) : (
            <Globe className="w-5 h-5 text-mut" strokeWidth={1.9} />
          )}
        </div>

        <div className="flex-1 min-w-0">
          <div className="flex items-center gap-1.5 text-[11px] mb-0.5 min-w-0">
            <span className="font-bold text-ink dark:text-acc truncate shrink-0">
              {bookmark.categoryName}
            </span>
            <span className="text-mut">·</span>
            <span className="text-mut truncate">{domain}</span>

            {isVectorResult && similarityPct !== null && (
              <span className="ml-1 px-1.5 py-0.5 text-[10px] font-bold tabular-nums rounded-[5px] bg-okbg text-ok border border-ok/30 shrink-0">
                {similarityPct}% match
              </span>
            )}
          </div>

          <div className="flex items-center gap-2">
            <a
              href={bookmark.url}
              target="_blank"
              rel="noopener noreferrer"
              draggable={false}
              onClick={(e) => {
                if (selectionMode && onToggleSelect) {
                  e.preventDefault();
                }
              }}
              className="font-bold text-[13.5px] text-ink hover:underline transition-colors line-clamp-1"
            >
              {bookmark.title}
            </a>

            {hasInfo && (
              <div
                ref={infoContainerRef}
                className="relative shrink-0"
                onMouseEnter={() => setInfoHovered(true)}
                onMouseLeave={() => setInfoHovered(false)}
              >
                <button
                  type="button"
                  onClick={(e) => {
                    e.stopPropagation();
                    setInfoPinned((prev) => !prev);
                  }}
                  onFocus={() => setInfoHovered(true)}
                  onBlur={() => setInfoHovered(false)}
                  aria-label="Afficher le résumé IA"
                  aria-expanded={showInfoPopover}
                  className={`w-6 h-6 rounded-ctl border flex items-center justify-center transition-colors cursor-pointer ${
                    showInfoPopover
                      ? "bg-acc border-acc text-accink"
                      : "bg-wbg border-line text-mut hover:text-ink hover:border-mut"
                  }`}
                >
                  <Info className="w-3.5 h-3.5" strokeWidth={1.9} />
                </button>

                {showInfoPopover && (
                  <div
                    role="tooltip"
                    onClick={(e) => e.stopPropagation()}
                    className="absolute left-0 sm:left-auto sm:right-0 top-full mt-1.5 w-72 sm:w-80 z-30 p-3.5 rounded-card bg-panel border border-line text-[12px] text-ink leading-relaxed space-y-2"
                  >
                    {infoText && (
                      <div>
                        <div className="flex items-center gap-1.5 text-[10px] font-bold text-mut uppercase tracking-[0.06em] mb-1">
                          <Sparkles className="w-3 h-3" strokeWidth={1.9} />
                          <span>Résumé IA</span>
                        </div>
                        <p className="text-ink max-h-48 overflow-y-auto pr-1">{infoText}</p>
                      </div>
                    )}
                    {bookmark.notes && (
                      <div className="pt-2 border-t border-line flex items-start gap-1.5 text-mut">
                        <StickyNote className="w-3.5 h-3.5 shrink-0 mt-0.5 text-ink dark:text-acc" strokeWidth={1.9} />
                        <p className="text-[11px] leading-snug text-ink">{bookmark.notes}</p>
                      </div>
                    )}
                  </div>
                )}
              </div>
            )}
          </div>

          {bookmark.tags && bookmark.tags.length > 0 && (
            <div className="flex flex-wrap gap-1 mt-1">
              {bookmark.tags.slice(0, 4).map((tag) => (
                <button
                  key={tag}
                  type="button"
                  onClick={(e) => {
                    if (selectionMode && onToggleSelect) return;
                    e.stopPropagation();
                    onTagClick && onTagClick(tag);
                  }}
                  className="text-[10px] font-semibold px-1.5 py-0.5 rounded-[5px] bg-wbg hover:bg-hov text-mut hover:text-ink border border-line cursor-pointer"
                >
                  #{tag}
                </button>
              ))}
            </div>
          )}
        </div>
      </div>

      {/* Actions */}
      <div className="flex items-center gap-1 self-end sm:self-center border-t border-line sm:border-t-0 pt-2 sm:pt-0 w-full sm:w-auto justify-end shrink-0">
        {onPreview && (
          <button
            type="button"
            onClick={(e) => {
              e.stopPropagation();
              onPreview(bookmark);
            }}
            className="p-2 text-mut hover:text-ink hover:bg-wbg rounded-ctl transition-colors cursor-pointer"
            title="Aperçu du lien"
            aria-label="Aperçu du lien"
          >
            <Eye className="w-4 h-4" strokeWidth={1.9} />
          </button>
        )}

        <button
          type="button"
          onClick={handleToggleFavorite}
          className={`p-2 rounded-ctl transition-colors cursor-pointer ${
            bookmark.favorite
              ? "bg-acc text-accink"
              : "text-mut hover:text-ink hover:bg-wbg"
          }`}
          title="Favori"
        >
          <Star className={`w-4 h-4 ${bookmark.favorite ? "fill-current" : ""}`} strokeWidth={1.9} />
        </button>

        <button
          type="button"
          onClick={handleCopy}
          className="p-2 text-mut hover:text-ink hover:bg-wbg rounded-ctl transition-colors cursor-pointer"
          title="Copier le lien"
        >
          {copied ? (
            <Check className="w-4 h-4 text-ok" strokeWidth={1.9} />
          ) : (
            <Copy className="w-4 h-4" strokeWidth={1.9} />
          )}
        </button>

        <button
          type="button"
          onClick={(e) => {
            e.stopPropagation();
            onEdit(bookmark);
          }}
          className="p-2 text-mut hover:text-ink hover:bg-wbg rounded-ctl transition-colors cursor-pointer"
          title="Modifier"
        >
          <Edit2 className="w-4 h-4" strokeWidth={1.9} />
        </button>

        <button
          type="button"
          draggable={false}
          onMouseDown={(e) => e.stopPropagation()}
          onClick={handleDelete}
          className={`p-2 rounded-ctl transition-colors cursor-pointer ${
            confirmDelete
              ? "bg-ko text-white font-bold"
              : "text-mut hover:text-ko hover:bg-kobg"
          }`}
          title={onDelete ? "Supprimer" : confirmDelete ? "Confirmer la suppression" : "Supprimer"}
          aria-label="Supprimer ce lien"
        >
          <Trash2 className="w-4 h-4" strokeWidth={1.9} />
        </button>

        <a
          href={bookmark.url}
          target="_blank"
          rel="noopener noreferrer"
          onClick={(e) => {
            if (selectionMode && onToggleSelect) {
              e.preventDefault();
              return;
            }
            e.stopPropagation();
          }}
          className="p-2 text-ink hover:bg-wbg rounded-ctl ml-1"
          title="Ouvrir dans un nouvel onglet"
        >
          <ExternalLink className="w-4 h-4" strokeWidth={1.9} />
        </a>
      </div>
    </div>
  );
}
