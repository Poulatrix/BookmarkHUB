import React, { useEffect, useState, useRef } from "react";
import {
  X,
  ExternalLink,
  Copy,
  Check,
  Edit2,
  Globe,
  Sparkles,
  StickyNote,
  FileText,
  Monitor,
  Loader2,
  ShieldAlert,
  Star,
  RefreshCw,
} from "lucide-react";
import { Bookmark } from "../types";
import { updateBookmarkInFirestore } from "../lib/bookmarkService";
import {
  buildImageProxyUrl,
  getDomainFaviconUrl,
  getInitialPreviewSrc,
  isFaviconOrIconUrl,
  isSocialPageUrl,
} from "../lib/imageUtils";

interface LinkPreviewModalProps {
  isOpen: boolean;
  bookmark: Bookmark | null;
  onClose: () => void;
  onEdit?: (bookmark: Bookmark) => void;
}

type PreviewTab = "reader" | "iframe";

interface ScrapedPreviewData {
  title?: string;
  description?: string;
  summary?: string;
  imageUrl?: string;
  screenshotUrl?: string;
  author?: string;
  siteName?: string;
  articleText?: string;
  frameBlocked?: boolean;
  frameBlockReason?: string;
}

interface EmbedResolution {
  iframeUrl: string;
  embedKind: "none" | "video" | "social";
  likelyBlocked: boolean;
  blockReason?: string;
}

function getEmbeddableUrl(rawUrl: string): EmbedResolution {
  try {
    const parsed = new URL(rawUrl);
    const host = parsed.hostname.replace(/^www\./, "").toLowerCase();
    const path = parsed.pathname;

    if (host === "youtube.com" || host === "m.youtube.com") {
      if (path.startsWith("/watch")) {
        const videoId = parsed.searchParams.get("v");
        if (videoId) {
          return {
            iframeUrl: `https://www.youtube-nocookie.com/embed/${videoId}`,
            embedKind: "video",
            likelyBlocked: false,
          };
        }
      }
      if (path.startsWith("/shorts/")) {
        const videoId = path.split("/shorts/")[1]?.split("/")[0];
        if (videoId) {
          return {
            iframeUrl: `https://www.youtube-nocookie.com/embed/${videoId}`,
            embedKind: "video",
            likelyBlocked: false,
          };
        }
      }
    }

    if (host === "youtu.be") {
      const videoId = path.replace(/^\//, "").split("/")[0];
      if (videoId) {
        return {
          iframeUrl: `https://www.youtube-nocookie.com/embed/${videoId}`,
          embedKind: "video",
          likelyBlocked: false,
        };
      }
    }

    if (host === "vimeo.com") {
      const vimeoId = path.replace(/^\//, "").split("/")[0];
      if (vimeoId && /^\d+$/.test(vimeoId)) {
        return {
          iframeUrl: `https://player.vimeo.com/video/${vimeoId}`,
          embedKind: "video",
          likelyBlocked: false,
        };
      }
    }

    if (host === "instagram.com" || host.endsWith(".instagram.com") || host === "instagr.am") {
      const igMatch = path.match(/\/(p|reel|reels|tv)\/([A-Za-z0-9_-]+)/i);
      if (igMatch) {
        const rawType = igMatch[1].toLowerCase();
        const normType = rawType === "reels" ? "reel" : rawType;
        const code = igMatch[2];
        return {
          iframeUrl: `https://www.instagram.com/${normType}/${code}/embed/captioned/`,
          embedKind: "social",
          likelyBlocked: false,
        };
      }

      return {
        iframeUrl: rawUrl,
        embedKind: "none",
        likelyBlocked: true,
        blockReason:
          "Instagram bloque l'affichage direct des profils, stories et pages générales en fenêtre intégrée (X-Frame-Options: DENY).",
      };
    }

    if (
      host === "facebook.com" ||
      host === "m.facebook.com" ||
      host === "web.facebook.com" ||
      host === "fb.watch"
    ) {
      if (
        host === "fb.watch" ||
        path.includes("/reel/") ||
        path.includes("/videos/") ||
        path.startsWith("/watch")
      ) {
        return {
          iframeUrl: `https://www.facebook.com/plugins/video.php?href=${encodeURIComponent(
            rawUrl
          )}&show_text=true&width=500`,
          embedKind: "social",
          likelyBlocked: false,
        };
      }

      if (
        path.includes("/posts/") ||
        path.includes("/permalink") ||
        path.includes("/photos/") ||
        parsed.searchParams.has("story_fbid")
      ) {
        return {
          iframeUrl: `https://www.facebook.com/plugins/post.php?href=${encodeURIComponent(
            rawUrl
          )}&show_text=true&width=500`,
          embedKind: "social",
          likelyBlocked: false,
        };
      }

      return {
        iframeUrl: rawUrl,
        embedKind: "none",
        likelyBlocked: true,
        blockReason:
          "Facebook bloque l'affichage direct de cette page en iframe (ERR_BLOCKED_BY_RESPONSE).",
      };
    }

    const blockedDomains = [
      "twitter.com",
      "x.com",
      "linkedin.com",
      "github.com",
      "medium.com",
      "reddit.com",
      "notion.so",
      "google.com",
      "tiktok.com",
      "threads.net",
    ];
    const likelyBlocked = blockedDomains.some(
      (d) => host === d || host.endsWith(`.${d}`)
    );

    return {
      iframeUrl: rawUrl,
      embedKind: "none",
      likelyBlocked,
      blockReason: likelyBlocked
        ? `${host} interdit l'affichage intégré en iframe (politique X-Frame-Options / CSP).`
        : undefined,
    };
  } catch {
    return { iframeUrl: rawUrl, embedKind: "none", likelyBlocked: false };
  }
}

export function LinkPreviewModal({
  isOpen,
  bookmark,
  onClose,
  onEdit,
}: LinkPreviewModalProps) {
  const [activeTab, setActiveTab] = useState<PreviewTab>("reader");
  const [copied, setCopied] = useState(false);
  const [imgError, setImgError] = useState(false);
  const [proxyAttempted, setProxyAttempted] = useState(false);
  const [scrapedImgAttempted, setScrapedImgAttempted] = useState(false);
  const [screenshotAttempted, setScreenshotAttempted] = useState(false);
  const [faviconAttempted, setFaviconAttempted] = useState(false);
  const [savedImageFailed, setSavedImageFailed] = useState(false);
  const [isSmallIcon, setIsSmallIcon] = useState(false);
  const [overrideHeroSrc, setOverrideHeroSrc] = useState<string | null>(null);
  const [iframeLoading, setIframeLoading] = useState(true);
  const [screenshotLoading, setScreenshotLoading] = useState(true);
  const [screenshotError, setScreenshotError] = useState(false);
  const [scrapeLoading, setScrapeLoading] = useState(false);
  const [scrapeError, setScrapeError] = useState<string | null>(null);
  const [scrapedData, setScrapedData] = useState<ScrapedPreviewData | null>(null);
  const [favoriteBusy, setFavoriteBusy] = useState(false);
  const lastSavedPreviewRef = useRef<Record<string, string>>({});

  const embedInfo: EmbedResolution = bookmark
    ? getEmbeddableUrl(bookmark.url)
    : { iframeUrl: "", embedKind: "none", likelyBlocked: false };

  useEffect(() => {
    if (!isOpen || !bookmark) return;

    const resolved = getEmbeddableUrl(bookmark.url);
    setImgError(false);
    setProxyAttempted(false);
    setScrapedImgAttempted(false);
    setScreenshotAttempted(false);
    setFaviconAttempted(false);
    setSavedImageFailed(false);
    setIsSmallIcon(false);
    setOverrideHeroSrc(null);
    setCopied(false);
    setScrapedData(null);
    setScrapeError(null);
    setIframeLoading(true);
    setScreenshotLoading(true);
    setScreenshotError(false);
    setActiveTab(resolved.embedKind !== "none" ? "iframe" : "reader");

    const controller = new AbortController();
    const loadPreview = async () => {
      setScrapeLoading(true);
      try {
        const res = await fetch("/api/scrape", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ url: bookmark.url }),
          signal: controller.signal,
        });
        if (!res.ok) {
          throw new Error("Impossible d'extraire le contenu de la page.");
        }
        const json = await res.json();
        if (json?.ok && json?.data) {
          const data: ScrapedPreviewData = json.data;
          setScrapedData(data);

          // Auto-save scraped image/metadata immediately if bookmark currently lacks a real preview
          const hasRealImage =
            Boolean(bookmark.imageUrl) && !isFaviconOrIconUrl(bookmark.imageUrl);
          const candidateImg =
            data.imageUrl && !isFaviconOrIconUrl(data.imageUrl)
              ? data.imageUrl
              : data.screenshotUrl || "";
          const updates: Partial<Bookmark> = {};
          if (
            !hasRealImage &&
            candidateImg &&
            candidateImg !== bookmark.imageUrl &&
            lastSavedPreviewRef.current[bookmark.id] !== candidateImg
          ) {
            updates.imageUrl = candidateImg;
            lastSavedPreviewRef.current[bookmark.id] = candidateImg;
          }
          if (!bookmark.description && data.description) {
            updates.description = data.description;
          }
          if (!bookmark.summary && data.summary) {
            updates.summary = data.summary;
          }
          if (Object.keys(updates).length > 0) {
            updateBookmarkInFirestore(bookmark.id, updates).catch((saveErr) => {
              console.warn("Impossible de sauvegarder l'aperçu récupéré:", saveErr);
            });
          }
        }
      } catch (err: any) {
        if (err?.name !== "AbortError") {
          setScrapeError(
            "Aperçu complet indisponible pour cette page (affichage des données sauvegardées)."
          );
        }
      } finally {
        if (!controller.signal.aborted) {
          setScrapeLoading(false);
        }
      }
    };

    loadPreview();
    return () => controller.abort();
  }, [isOpen, bookmark?.id, bookmark?.url]);

  useEffect(() => {
    if (!isOpen) return;
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape") onClose();
    };
    window.addEventListener("keydown", handleKeyDown);
    return () => window.removeEventListener("keydown", handleKeyDown);
  }, [isOpen, onClose]);

  if (!isOpen || !bookmark) return null;

  const domain = (() => {
    try {
      return new URL(bookmark.url).hostname.replace(/^www\./, "");
    } catch {
      return bookmark.url;
    }
  })();

  const pageScreenshotUrl = `/api/page-screenshot?url=${encodeURIComponent(bookmark.url)}`;
  const hasRealSavedImage =
    Boolean(bookmark.imageUrl) && !isFaviconOrIconUrl(bookmark.imageUrl);
  const scrapedCandidateImage =
    scrapedData?.imageUrl && !isFaviconOrIconUrl(scrapedData.imageUrl)
      ? scrapedData.imageUrl
      : scrapedData?.screenshotUrl || "";
  const rawHeroImage =
    hasRealSavedImage && !savedImageFailed
      ? bookmark.imageUrl
      : scrapedCandidateImage ||
        (!isSocialPageUrl(bookmark.url) && (scrapedData !== null || Boolean(scrapeError))
          ? pageScreenshotUrl
          : bookmark.imageUrl || "");
  const heroImageUrl =
    overrideHeroSrc ?? getInitialPreviewSrc(rawHeroImage, bookmark.url);
  const heroIsIcon = isSmallIcon || isFaviconOrIconUrl(heroImageUrl);
  const articleBody = scrapedData?.articleText?.trim() || "";
  const effectiveSummary = bookmark.summary || scrapedData?.summary || "";
  const effectiveDescription = bookmark.description || scrapedData?.description || "";
  const effectiveLikelyBlocked =
    embedInfo.likelyBlocked || Boolean(scrapedData?.frameBlocked);
  const effectiveBlockReason =
    embedInfo.blockReason || scrapedData?.frameBlockReason;

  const persistRecoveredImage = (candidateUrl: string) => {
    const cleanCandidate = (candidateUrl || "").trim();
    if (!cleanCandidate || cleanCandidate.length > 4096 || isFaviconOrIconUrl(cleanCandidate)) {
      return;
    }
    const shouldSave =
      (!hasRealSavedImage || savedImageFailed) &&
      cleanCandidate !== bookmark.imageUrl &&
      lastSavedPreviewRef.current[bookmark.id] !== cleanCandidate;

    if (!shouldSave) return;
    lastSavedPreviewRef.current[bookmark.id] = cleanCandidate;
    updateBookmarkInFirestore(bookmark.id, { imageUrl: cleanCandidate }).catch((err) => {
      console.warn("Impossible de sauvegarder l'aperçu du lien:", err);
    });
  };

  const handleCopy = async () => {
    try {
      await navigator.clipboard.writeText(bookmark.url);
      setCopied(true);
      setTimeout(() => setCopied(false), 2000);
    } catch {
      // ignore clipboard errors
    }
  };

  const handleToggleFavorite = async () => {
    if (favoriteBusy) return;
    setFavoriteBusy(true);
    try {
      await updateBookmarkInFirestore(bookmark.id, {
        favorite: !bookmark.favorite,
      });
    } catch (err) {
      console.error(err);
    } finally {
      setFavoriteBusy(false);
    }
  };

  const handleRefreshScrape = async () => {
    setScrapeLoading(true);
    setScrapeError(null);
    setImgError(false);
    setOverrideHeroSrc(null);
    setProxyAttempted(false);
    setScrapedImgAttempted(false);
    setScreenshotAttempted(false);
    setFaviconAttempted(false);
    try {
      const res = await fetch("/api/scrape", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ url: bookmark.url }),
      });
      if (!res.ok) throw new Error("Échec de l'extraction.");
      const json = await res.json();
      if (json?.ok && json?.data) {
        const data: ScrapedPreviewData = json.data;
        setScrapedData(data);
        const freshImg =
          data.imageUrl && !isFaviconOrIconUrl(data.imageUrl)
            ? data.imageUrl
            : data.screenshotUrl ||
              (!isSocialPageUrl(bookmark.url) && pageScreenshotUrl.length <= 4096
                ? pageScreenshotUrl
                : "");
        if (freshImg && freshImg !== bookmark.imageUrl) {
          lastSavedPreviewRef.current[bookmark.id] = freshImg;
          updateBookmarkInFirestore(bookmark.id, { imageUrl: freshImg }).catch((err) => {
            console.warn("Impossible de mettre à jour l'image du lien:", err);
          });
        }
      }
    } catch {
      setScrapeError("Impossible d'actualiser l'aperçu de cette URL.");
    } finally {
      setScrapeLoading(false);
    }
  };

  const iframeTabLabel =
    embedInfo.embedKind === "video"
      ? "Lecteur intégré"
      : embedInfo.embedKind === "social"
      ? "Post intégré"
      : "Vue Web";

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center p-3 sm:p-6 bg-ink/45 dark:bg-black/75"
      onClick={onClose}
      role="dialog"
      aria-modal="true"
      aria-labelledby="link-preview-title"
    >
      <div
        onClick={(e) => e.stopPropagation()}
        className="w-full max-w-4xl h-[88vh] max-h-[820px] bg-panel border border-line rounded-card flex flex-col overflow-hidden"
      >
        {/* Modal Header */}
        <div className="px-5 py-4 border-b border-line flex flex-col sm:flex-row sm:items-center justify-between gap-3 bg-panel shrink-0">
          <div className="min-w-0 flex-1 space-y-1">
            <div className="flex items-center gap-2 text-[12px] text-mut min-w-0">
              <span className="font-bold text-ink dark:text-acc shrink-0">
                {bookmark.categoryName || "Général"}
              </span>
              <span aria-hidden="true">·</span>
              <span className="truncate">{scrapedData?.siteName || domain}</span>
              {scrapedData?.author && (
                <>
                  <span aria-hidden="true">·</span>
                  <span className="truncate">{scrapedData.author}</span>
                </>
              )}
            </div>
            <h2
              id="link-preview-title"
              className="text-[16px] sm:text-[18px] font-bold text-ink leading-snug line-clamp-1"
            >
              {bookmark.title || scrapedData?.title || domain}
            </h2>
          </div>

          <div className="flex items-center gap-2 shrink-0 flex-wrap justify-end">
            {/* Mode Switcher */}
            <div className="flex items-center p-0.5 bg-app border border-line rounded-ctl">
              <button
                type="button"
                onClick={() => setActiveTab("reader")}
                className={`px-3 py-1.5 rounded-[5px] text-[12px] font-semibold flex items-center gap-1.5 whitespace-nowrap shrink-0 transition-colors cursor-pointer ${
                  activeTab === "reader"
                    ? "bg-acc text-accink"
                    : "text-mut hover:text-ink"
                }`}
              >
                <FileText className="w-3.5 h-3.5" strokeWidth={1.9} />
                <span>Aperçu enrichi</span>
              </button>
              <button
                type="button"
                onClick={() => {
                  setIframeLoading(true);
                  setActiveTab("iframe");
                }}
                className={`px-3 py-1.5 rounded-[5px] text-[12px] font-semibold flex items-center gap-1.5 whitespace-nowrap shrink-0 transition-colors cursor-pointer ${
                  activeTab === "iframe"
                    ? "bg-acc text-accink"
                    : "text-mut hover:text-ink"
                }`}
              >
                <Monitor className="w-3.5 h-3.5" strokeWidth={1.9} />
                <span>{iframeTabLabel}</span>
              </button>
            </div>

            <button
              type="button"
              onClick={handleToggleFavorite}
              disabled={favoriteBusy}
              title={bookmark.favorite ? "Retirer des favoris" : "Ajouter aux favoris"}
              className={`p-2 rounded-ctl border transition-colors cursor-pointer ${
                bookmark.favorite
                  ? "bg-acc border-acc text-accink"
                  : "bg-wbg border-line text-mut hover:text-ink hover:bg-hov"
              }`}
            >
              <Star
                className={`w-4 h-4 ${bookmark.favorite ? "fill-current" : ""}`}
                strokeWidth={1.9}
              />
            </button>

            <button
              type="button"
              onClick={handleCopy}
              title="Copier le lien"
              className="p-2 rounded-ctl bg-wbg border border-line text-mut hover:text-ink hover:bg-hov transition-colors cursor-pointer"
            >
              {copied ? (
                <Check className="w-4 h-4 text-ok" strokeWidth={1.9} />
              ) : (
                <Copy className="w-4 h-4" strokeWidth={1.9} />
              )}
            </button>

            {onEdit && (
              <button
                type="button"
                onClick={() => onEdit(bookmark)}
                title="Modifier ce lien"
                className="p-2 rounded-ctl bg-wbg border border-line text-mut hover:text-ink hover:bg-hov transition-colors cursor-pointer"
              >
                <Edit2 className="w-4 h-4" strokeWidth={1.9} />
              </button>
            )}

            <a
              href={bookmark.url}
              target="_blank"
              rel="noopener noreferrer"
              className="px-3.5 py-2 rounded-ctl bg-acc text-accink hover:opacity-90 text-[12px] font-bold flex items-center gap-1.5 whitespace-nowrap shrink-0 transition-opacity"
            >
              <span>Ouvrir</span>
              <ExternalLink className="w-3.5 h-3.5" strokeWidth={1.9} />
            </a>

            <button
              type="button"
              onClick={onClose}
              aria-label="Fermer la prévisualisation"
              className="p-2 rounded-ctl text-mut hover:text-ink hover:bg-hov transition-colors cursor-pointer"
            >
              <X className="w-4 h-4" strokeWidth={1.9} />
            </button>
          </div>
        </div>

        {/* Body */}
        {activeTab === "reader" ? (
          <div className="flex-1 overflow-y-auto p-5 sm:p-6 space-y-6 bg-panel">
            {/* Hero Visual */}
            <div className="relative h-56 sm:h-64 w-full rounded-card overflow-hidden bg-wbg border border-line">
              {heroImageUrl && !imgError ? (
                heroIsIcon ? (
                  <div className="w-full h-full flex flex-col items-center justify-center bg-wbg p-6 text-center">
                    <div className="w-14 h-14 rounded-ctl bg-panel border border-line flex items-center justify-center mb-3 p-2.5 overflow-hidden">
                      <img
                        src={heroImageUrl}
                        alt={bookmark.title}
                        referrerPolicy="no-referrer"
                        onError={() => setImgError(true)}
                        className="w-8 h-8 object-contain"
                      />
                    </div>
                    <p className="text-[14px] font-bold text-ink max-w-md line-clamp-2">
                      {bookmark.title}
                    </p>
                    <span className="text-[12px] text-mut mt-1">{domain}</span>
                  </div>
                ) : (
                  <img
                    src={heroImageUrl}
                    alt={bookmark.title}
                    referrerPolicy="no-referrer"
                    onLoad={(e) => {
                      const { naturalWidth, naturalHeight } = e.currentTarget;
                      if (naturalWidth > 0 && naturalWidth <= 64 && naturalHeight <= 64) {
                        setIsSmallIcon(true);
                        return;
                      }
                      if (heroImageUrl === pageScreenshotUrl) {
                        persistRecoveredImage(pageScreenshotUrl);
                      } else if (
                        scrapedCandidateImage &&
                        (heroImageUrl === scrapedCandidateImage ||
                          heroImageUrl.includes(encodeURIComponent(scrapedCandidateImage)))
                      ) {
                        persistRecoveredImage(scrapedCandidateImage);
                      } else if (
                        heroImageUrl.startsWith("/api/image-proxy") &&
                        !isSocialPageUrl(bookmark.url)
                      ) {
                        persistRecoveredImage(scrapedCandidateImage || pageScreenshotUrl);
                      }
                    }}
                    onError={() => {
                      if (hasRealSavedImage && !savedImageFailed) {
                        setSavedImageFailed(true);
                      }
                      if (
                        !scrapedImgAttempted &&
                        scrapedCandidateImage &&
                        scrapedCandidateImage !== bookmark.imageUrl
                      ) {
                        setScrapedImgAttempted(true);
                        setOverrideHeroSrc(
                          getInitialPreviewSrc(scrapedCandidateImage, bookmark.url)
                        );
                        return;
                      }
                      if (!proxyAttempted && !heroImageUrl.startsWith("/api/image-proxy")) {
                        setProxyAttempted(true);
                        setOverrideHeroSrc(buildImageProxyUrl(rawHeroImage, bookmark.url));
                        return;
                      }
                      if (
                        !screenshotAttempted &&
                        !isSocialPageUrl(bookmark.url) &&
                        heroImageUrl !== pageScreenshotUrl
                      ) {
                        setScreenshotAttempted(true);
                        setOverrideHeroSrc(pageScreenshotUrl);
                        return;
                      }
                      if (!faviconAttempted) {
                        const fav = getDomainFaviconUrl(bookmark.url);
                        if (fav) {
                          setFaviconAttempted(true);
                          setIsSmallIcon(true);
                          setOverrideHeroSrc(fav);
                          return;
                        }
                      }
                      setImgError(true);
                    }}
                    className="w-full h-full object-cover"
                  />
                )
              ) : (
                <div className="w-full h-full flex flex-col items-center justify-center bg-wbg p-6 text-center">
                  <div className="w-12 h-12 rounded-ctl bg-panel border border-line text-ink flex items-center justify-center mb-3">
                    <Globe className="w-6 h-6" strokeWidth={1.9} />
                  </div>
                  <p className="text-[14px] font-bold text-ink max-w-md line-clamp-2">
                    {bookmark.title}
                  </p>
                  <span className="text-[12px] text-mut mt-1">{domain}</span>
                </div>
              )}
            </div>

            {/* URL Line */}
            <div className="flex items-center justify-between gap-3 pb-4 border-b border-line">
              <a
                href={bookmark.url}
                target="_blank"
                rel="noopener noreferrer"
                className="text-[12px] font-medium text-ink hover:underline truncate"
              >
                {bookmark.url}
              </a>

              {bookmark.tags && bookmark.tags.length > 0 && (
                <div className="hidden sm:flex items-center gap-1.5 text-[11px] text-mut shrink-0">
                  {bookmark.tags.slice(0, 5).map((tag) => (
                    <span
                      key={tag}
                      className="px-2 py-0.5 rounded-[5px] bg-wbg border border-line font-semibold"
                    >
                      #{tag}
                    </span>
                  ))}
                </div>
              )}
            </div>

            {/* AI Summary & Description */}
            {(effectiveSummary || effectiveDescription) && (
              <div className="space-y-2">
                <div className="flex items-center gap-1.5 text-[11px] font-bold text-mut uppercase tracking-[0.06em]">
                  <Sparkles className="w-3.5 h-3.5 text-ink dark:text-acc" strokeWidth={1.9} />
                  <span>
                    {bookmark.summary ? "Résumé & Synthèse IA" : "Description de la page"}
                  </span>
                </div>
                {effectiveSummary && (
                  <p className="text-[13.5px] text-ink leading-relaxed">{effectiveSummary}</p>
                )}
                {effectiveDescription && effectiveDescription !== effectiveSummary && (
                  <p className="text-[12.5px] text-mut leading-relaxed">
                    {effectiveDescription}
                  </p>
                )}
              </div>
            )}

            {/* Personal Notes */}
            {bookmark.notes && (
              <div className="pt-4 border-t border-line space-y-1.5">
                <div className="flex items-center gap-1.5 text-[11px] font-bold text-mut uppercase tracking-[0.06em]">
                  <StickyNote className="w-3.5 h-3.5 text-ink dark:text-acc" strokeWidth={1.9} />
                  <span>Notes personnelles</span>
                </div>
                <p className="text-[13px] text-ink leading-relaxed whitespace-pre-line">
                  {bookmark.notes}
                </p>
              </div>
            )}

            {/* Live Extracted Content from Page */}
            <div className="pt-4 border-t border-line space-y-3">
              <div className="flex items-center justify-between gap-2">
                <div className="flex items-center gap-1.5 text-[11px] font-bold text-mut uppercase tracking-[0.06em]">
                  <FileText className="w-3.5 h-3.5" strokeWidth={1.9} />
                  <span>Extrait en direct de la page</span>
                </div>

                <button
                  type="button"
                  onClick={handleRefreshScrape}
                  disabled={scrapeLoading}
                  className="text-[12px] font-semibold text-mut hover:text-ink flex items-center gap-1 cursor-pointer whitespace-nowrap shrink-0"
                >
                  <RefreshCw
                    className={`w-3.5 h-3.5 ${scrapeLoading ? "animate-spin" : ""}`}
                    strokeWidth={1.9}
                  />
                  <span>Actualiser</span>
                </button>
              </div>

              {scrapeLoading ? (
                <div className="py-6 flex items-center gap-2.5 text-[12px] text-mut">
                  <Loader2 className="w-4 h-4 animate-spin text-ink dark:text-acc" strokeWidth={1.9} />
                  <span>Récupération de l'aperçu de la page...</span>
                </div>
              ) : articleBody ? (
                <div className="p-4 rounded-card bg-app border border-line text-[13px] text-ink leading-relaxed whitespace-pre-line max-h-72 overflow-y-auto">
                  {articleBody}
                </div>
              ) : (
                <div className="p-4 rounded-card bg-app border border-line text-[12px] text-mut flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                  <span>
                    {scrapeError ||
                      "Aucun texte long extractible automatiquement pour cette URL (les métadonnées disponibles restent affichées ci-dessus)."}
                  </span>
                  {effectiveLikelyBlocked ? (
                    <a
                      href={bookmark.url}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="text-ink font-bold hover:underline whitespace-nowrap shrink-0 inline-flex items-center gap-1"
                    >
                      <span>Ouvrir sur {domain}</span>
                      <ExternalLink className="w-3.5 h-3.5" strokeWidth={1.9} />
                    </a>
                  ) : (
                    <button
                      type="button"
                      onClick={() => {
                        setIframeLoading(true);
                        setActiveTab("iframe");
                      }}
                      className="text-ink font-bold hover:underline whitespace-nowrap shrink-0 cursor-pointer"
                    >
                      {embedInfo.embedKind === "social"
                        ? "Voir le post intégré →"
                        : "Essayer la vue Web intégrée →"}
                    </button>
                  )}
                </div>
              )}
            </div>
          </div>
        ) : embedInfo.embedKind === "none" && scrapeLoading && !scrapedData ? (
          <div className="flex-1 flex flex-col items-center justify-center p-6 bg-app gap-3">
            <Loader2 className="w-6 h-6 animate-spin text-ink dark:text-acc" strokeWidth={1.9} />
            <span className="text-[12px] text-mut">
              Vérification de la compatibilité d&apos;affichage intégré de {domain}...
            </span>
          </div>
        ) : effectiveLikelyBlocked ? (
          embedInfo.embedKind === "none" && !screenshotError ? (
            <div className="flex-1 flex flex-col bg-app overflow-hidden">
              <div className="px-4 py-2 border-b border-line bg-wbg text-[11px] text-mut flex flex-wrap items-center justify-between gap-2 shrink-0">
                <span className="flex items-center gap-1.5 min-w-0">
                  <ShieldAlert className="w-3.5 h-3.5 text-ink shrink-0" strokeWidth={1.9} />
                  <span className="truncate">
                    {effectiveBlockReason || `${domain} bloque l'iframe interactif`} — Aperçu visuel généré automatiquement.
                  </span>
                </span>
                <div className="flex items-center gap-3 shrink-0">
                  <button
                    type="button"
                    onClick={() => setActiveTab("reader")}
                    className="text-ink hover:underline font-medium cursor-pointer whitespace-nowrap"
                  >
                    Aperçu enrichi
                  </button>
                  <a
                    href={bookmark.url}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="text-ink hover:underline inline-flex items-center gap-1 whitespace-nowrap font-bold"
                  >
                    <span>Ouvrir sur {domain}</span>
                    <ExternalLink className="w-3 h-3" strokeWidth={1.9} />
                  </a>
                </div>
              </div>

              <div className="relative flex-1 w-full overflow-y-auto bg-app p-3 sm:p-5 flex justify-center items-start">
                {screenshotLoading && (
                  <div className="absolute inset-0 bg-app flex flex-col items-center justify-center gap-2 z-10">
                    <Loader2 className="w-6 h-6 animate-spin text-ink dark:text-acc" strokeWidth={1.9} />
                    <span className="text-[12px] text-mut">
                      Capture de la page {domain} en cours...
                    </span>
                  </div>
                )}
                <a
                  href={bookmark.url}
                  target="_blank"
                  rel="noopener noreferrer"
                  title={`Ouvrir ${domain} dans un nouvel onglet`}
                  className="block w-full max-w-4xl rounded-card overflow-hidden border border-line bg-panel hover:opacity-95 transition-opacity"
                >
                  <img
                    src={pageScreenshotUrl}
                    alt={`Aperçu visuel de ${bookmark.title || domain}`}
                    onLoad={() => {
                      setScreenshotLoading(false);
                      if (!hasRealSavedImage && !scrapedCandidateImage) {
                        persistRecoveredImage(pageScreenshotUrl);
                      }
                    }}
                    onError={() => {
                      setScreenshotLoading(false);
                      setScreenshotError(true);
                    }}
                    className="w-full h-auto block"
                  />
                </a>
              </div>
            </div>
          ) : (
            <div className="flex-1 flex flex-col items-center justify-center p-6 sm:p-10 bg-app text-center">
              <div className="max-w-md space-y-4">
                <div className="w-12 h-12 rounded-ctl bg-wbg border border-line text-ink flex items-center justify-center mx-auto">
                  <ShieldAlert className="w-6 h-6" strokeWidth={1.9} />
                </div>
                <div className="space-y-1.5">
                  <h3 className="text-[16px] font-bold text-ink">
                    Affichage intégré bloqué par {domain}
                  </h3>
                  <p className="text-[13px] text-mut leading-relaxed">
                    {effectiveBlockReason ||
                      `${domain} n'autorise pas le chargement de cette page dans une fenêtre intégrée (ERR_BLOCKED_BY_RESPONSE).`}
                  </p>
                </div>
                <div className="flex flex-wrap items-center justify-center gap-2.5 pt-2">
                  <a
                    href={bookmark.url}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="px-4 py-2 rounded-ctl bg-acc text-accink hover:opacity-90 text-[12px] font-bold inline-flex items-center gap-1.5 whitespace-nowrap transition-opacity"
                  >
                    <span>Ouvrir sur {domain}</span>
                    <ExternalLink className="w-3.5 h-3.5" strokeWidth={1.9} />
                  </a>
                  <button
                    type="button"
                    onClick={() => setActiveTab("reader")}
                    className="px-4 py-2 rounded-ctl bg-panel hover:bg-hov border border-line text-ink text-[12px] font-semibold whitespace-nowrap transition-colors cursor-pointer"
                  >
                    Revenir à l'aperçu enrichi
                  </button>
                </div>
              </div>
            </div>
          )
        ) : (
          <div className="flex-1 flex flex-col bg-app overflow-hidden">
            <div className="px-4 py-2 border-b border-line bg-wbg text-[11px] text-mut flex flex-wrap items-center justify-between gap-2 shrink-0">
              <span>
                {embedInfo.embedKind === "social"
                  ? `Lecteur officiel intégré (${domain})`
                  : embedInfo.embedKind === "video"
                  ? `Lecteur vidéo intégré (${domain})`
                  : `Vue intégrée de ${domain} — si la page reste bloquée, utilisez le bouton ci-contre.`}
              </span>
              <div className="flex items-center gap-3 shrink-0">
                <button
                  type="button"
                  onClick={() => setActiveTab("reader")}
                  className="text-ink hover:underline font-medium cursor-pointer whitespace-nowrap"
                >
                  Aperçu enrichi
                </button>
                <a
                  href={bookmark.url}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="text-ink hover:underline inline-flex items-center gap-1 whitespace-nowrap font-bold"
                >
                  <span>Ouvrir l'original</span>
                  <ExternalLink className="w-3 h-3" strokeWidth={1.9} />
                </a>
              </div>
            </div>

            <div
              className={`relative flex-1 w-full overflow-hidden ${
                embedInfo.embedKind === "social"
                  ? "p-3 sm:p-6 flex items-center justify-center bg-app"
                  : "bg-white"
              }`}
            >
              {iframeLoading && (
                <div className="absolute inset-0 bg-app flex flex-col items-center justify-center gap-2 z-10">
                  <Loader2 className="w-6 h-6 animate-spin text-ink dark:text-acc" strokeWidth={1.9} />
                  <span className="text-[12px] text-mut">Chargement de {domain}...</span>
                </div>
              )}
              <iframe
                key={embedInfo.iframeUrl}
                src={embedInfo.iframeUrl}
                title={`Prévisualisation de ${bookmark.title}`}
                onLoad={() => setIframeLoading(false)}
                sandbox="allow-scripts allow-same-origin allow-popups allow-popups-to-escape-sandbox allow-forms allow-presentation"
                referrerPolicy="no-referrer"
                className={
                  embedInfo.embedKind === "social"
                    ? "w-full max-w-[540px] h-full rounded-card border border-line bg-white"
                    : "w-full h-full border-0"
                }
              />
            </div>
          </div>
        )}
      </div>
    </div>
  );
}
