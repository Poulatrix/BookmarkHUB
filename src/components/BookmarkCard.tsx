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

interface BookmarkCardProps {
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

export function BookmarkCard({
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
}: BookmarkCardProps) {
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
      className={`group relative bg-panel rounded-card transition-colors flex flex-col justify-between border ${
        selectionMode && onToggleSelect
          ? "cursor-pointer"
          : "cursor-grab active:cursor-grabbing"
      } ${
        selected
          ? "border-ink dark:border-acc ring-1 ring-ink/30 dark:ring-acc/40 bg-hov"
          : "border-line hover:border-mut/50"
      }`}
    >
      {/* Top Banner / Image */}
      <div className="relative h-44 w-full overflow-hidden rounded-t-[9px] bg-wbg border-b border-line">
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
          className="block w-full h-full"
          tabIndex={-1}
        >
          {imgSrc && !imgError ? (
            isSmallIcon || isFaviconOrIconUrl(imgSrc) ? (
              <div className="w-full h-full flex flex-col items-center justify-center bg-wbg p-4 text-center">
                <div className="w-12 h-12 rounded-ctl bg-panel border border-line flex items-center justify-center mb-2 p-2 overflow-hidden">
                  <img
                    src={imgSrc}
                    alt={bookmark.title}
                    draggable={false}
                    referrerPolicy="no-referrer"
                    onError={() => setImgError(true)}
                    className="w-7 h-7 object-contain"
                  />
                </div>
                <span className="text-[11px] font-medium text-mut truncate max-w-full">
                  {domain}
                </span>
              </div>
            ) : (
              <img
                src={imgSrc}
                alt={bookmark.title}
                loading="lazy"
                draggable={false}
                referrerPolicy="no-referrer"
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
                className="w-full h-full object-cover"
              />
            )
          ) : (
            <div className="w-full h-full flex flex-col items-center justify-center bg-wbg p-4 text-center">
              <div className="w-10 h-10 rounded-ctl bg-panel border border-line text-ink flex items-center justify-center mb-2">
                <Globe className="w-5 h-5" strokeWidth={1.9} />
              </div>
              <span className="text-[11px] font-medium text-mut truncate max-w-full">
                {domain}
              </span>
            </div>
          )}
        </a>

        {/* Subtle flat top-edge scrim only */}
        <div className="pointer-events-none absolute inset-x-0 top-0 h-14 bg-gradient-to-b from-black/30 to-transparent" />

        {/* Top Controls: Batch Select Checkbox, Drag Cue & Favorite/Match */}
        <div className="absolute top-2.5 left-2.5 right-2.5 flex items-center justify-between gap-2">
          <div className="flex items-center gap-1.5">
            {onToggleSelect && (
              <button
                type="button"
                onClick={(e) => {
                  e.stopPropagation();
                  onToggleSelect(bookmark.id);
                }}
                aria-label={selected ? "Désélectionner ce lien" : "Sélectionner ce lien"}
                title={selected ? "Désélectionner" : "Sélectionner pour organiser en section"}
                className={`w-7 h-7 rounded-[5px] border flex items-center justify-center transition-colors cursor-pointer ${
                  selected
                    ? "bg-acc border-acc text-accink opacity-100"
                    : selectionMode
                    ? "bg-panel border-line text-transparent hover:border-ink opacity-100"
                    : "bg-panel border-line text-transparent hover:border-ink opacity-0 group-hover:opacity-100 focus:opacity-100"
                }`}
              >
                <Check className="w-4 h-4" strokeWidth={2.2} />
              </button>
            )}

            <span
              title="Glisser vers une section dans la barre latérale"
              className="w-7 h-7 rounded-[5px] bg-panel border border-line text-mut flex items-center justify-center opacity-0 group-hover:opacity-100 transition-opacity pointer-events-none"
            >
              <GripVertical className="w-3.5 h-3.5" strokeWidth={1.9} />
            </span>
          </div>

          <div className="flex items-center gap-1.5">
            {isVectorResult && similarityPct !== null && (
              <span className="px-2 py-0.5 text-[10px] font-bold tabular-nums rounded-[5px] bg-okbg text-ok border border-ok/30 flex items-center gap-1">
                <Sparkles className="w-3 h-3" strokeWidth={1.9} />
                <span>{similarityPct}%</span>
              </span>
            )}

            <button
              type="button"
              onClick={handleToggleFavorite}
              title={bookmark.favorite ? "Retirer des favoris" : "Ajouter aux favoris"}
              className={`w-7 h-7 rounded-[5px] border flex items-center justify-center transition-colors cursor-pointer ${
                bookmark.favorite
                  ? "bg-acc border-acc text-accink"
                  : "bg-panel border-line text-mut hover:text-ink"
              }`}
            >
              <Star
                className={`w-3.5 h-3.5 ${bookmark.favorite ? "fill-current" : ""}`}
                strokeWidth={1.9}
              />
            </button>
          </div>
        </div>
      </div>

      {/* Content body: section·domain, title, (i) summary button, and tags */}
      <div className="p-4 flex-1 flex flex-col justify-between gap-3">
        <div className="space-y-2">
          {/* Quiet unboxed metadata line */}
          <div className="flex items-center gap-1.5 text-[11px] min-w-0">
            <span className="font-bold text-ink dark:text-acc truncate shrink-0 max-w-[55%]">
              {bookmark.categoryName}
            </span>
            <span className="text-mut shrink-0">·</span>
            <span className="text-mut truncate">{domain}</span>
          </div>

          {/* Title + (i) Summary Hover/Focus/Click Popover */}
          <div className="flex items-start justify-between gap-2">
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
              className="block group/link flex-1 min-w-0"
            >
              <h3 className="font-bold text-ink text-[14px] leading-snug line-clamp-2 group-hover/link:underline transition-colors">
                {bookmark.title}
              </h3>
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
                    className="absolute right-0 top-full mt-1.5 w-72 sm:w-80 z-30 p-3.5 rounded-card bg-panel border border-line text-[12px] text-ink leading-relaxed space-y-2"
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

          {/* Tags */}
          {bookmark.tags && bookmark.tags.length > 0 && (
            <div className="flex flex-wrap gap-1.5 pt-0.5">
              {bookmark.tags.slice(0, 4).map((tag) => (
                <button
                  key={tag}
                  type="button"
                  onClick={(e) => {
                    if (selectionMode && onToggleSelect) return;
                    e.stopPropagation();
                    onTagClick && onTagClick(tag);
                  }}
                  className="px-2 py-0.5 rounded-[5px] text-[11px] font-semibold bg-wbg hover:bg-hov text-mut hover:text-ink border border-line transition-colors cursor-pointer"
                >
                  #{tag}
                </button>
              ))}
              {bookmark.tags.length > 4 && (
                <span className="text-[10px] text-mut self-center tabular-nums">
                  +{bookmark.tags.length - 4}
                </span>
              )}
            </div>
          )}
        </div>

        {/* Footer Actions */}
        <div className="pt-2.5 border-t border-line flex items-center justify-between text-[12px] text-mut">
          <div className="flex items-center gap-0.5">
            {onPreview && (
              <button
                type="button"
                onClick={(e) => {
                  e.stopPropagation();
                  onPreview(bookmark);
                }}
                className="p-1.5 hover:text-ink hover:bg-hov rounded-ctl transition-colors cursor-pointer"
                title="Aperçu du lien"
                aria-label="Aperçu du lien"
              >
                <Eye className="w-4 h-4" strokeWidth={1.9} />
              </button>
            )}

            <button
              type="button"
              onClick={handleCopy}
              className="p-1.5 hover:text-ink hover:bg-hov rounded-ctl transition-colors cursor-pointer"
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
              className="p-1.5 hover:text-ink hover:bg-hov rounded-ctl transition-colors cursor-pointer"
              title="Modifier"
            >
              <Edit2 className="w-4 h-4" strokeWidth={1.9} />
            </button>

            <button
              type="button"
              draggable={false}
              onMouseDown={(e) => e.stopPropagation()}
              onClick={handleDelete}
              className={`p-1.5 rounded-ctl transition-colors cursor-pointer ${
                confirmDelete
                  ? "bg-ko text-white font-semibold"
                  : "hover:text-ko hover:bg-kobg text-mut"
              }`}
              title={onDelete ? "Supprimer" : confirmDelete ? "Cliquer encore pour supprimer" : "Supprimer"}
              aria-label="Supprimer ce lien"
            >
              <Trash2 className="w-4 h-4" strokeWidth={1.9} />
            </button>
          </div>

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
            className="inline-flex items-center gap-1 text-[12px] font-bold text-ink hover:underline whitespace-nowrap shrink-0"
          >
            <span>Ouvrir</span>
            <ExternalLink className="w-3.5 h-3.5" strokeWidth={1.9} />
          </a>
        </div>
      </div>
    </div>
  );
}
