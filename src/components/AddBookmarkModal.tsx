import React, { useState, useMemo, useEffect } from "react";
import {
  X,
  Sparkles,
  Globe,
  Tag,
  Check,
  AlertCircle,
  Loader2,
  Image as ImageIcon,
  Layers,
  Link as LinkIcon,
  Clipboard,
  Trash2,
  CheckCircle2,
  AlertTriangle,
  Clock,
  FolderInput,
  Info,
} from "lucide-react";
import { Bookmark, BookmarkAnalysisResult } from "../types";
import {
  addBookmarkToFirestore,
  batchUpdateBookmarksCategory,
  BOOKMARK_LIMITS,
} from "../lib/bookmarkService";
import { findDuplicateBookmark, normalizeBookmarkUrl } from "../lib/urlUtils";
import { normalizeSectionPath } from "../lib/sectionUtils";
import {
  buildImageProxyUrl,
  getInitialPreviewSrc,
  isFaviconOrIconUrl,
  isSocialPageUrl,
} from "../lib/imageUtils";
import { SectionSelector } from "./SectionSelector";

interface AddBookmarkModalProps {
  isOpen: boolean;
  onClose: () => void;
  userId: string;
  onSuccess: (newId: string) => void;
  existingCategories?: string[];
  existingBookmarks?: Bookmark[];
  defaultCategory?: string;
}

type ModalMode = "single" | "batch";
type SinglePipelineStep = "idle" | "fetching" | "gemini" | "embedding" | "preview" | "saving" | "done";

interface BatchItemState {
  url: string;
  bookmarkId?: string;
  selected?: boolean;
  status: "pending" | "analyzing" | "saving" | "success" | "duplicate" | "error";
  title?: string;
  summary?: string;
  categoryName?: string;
  tags?: string[];
  imageUrl?: string;
  duplicateReason?: string;
  error?: string;
  addedWithoutAi?: boolean;
}

function detectSourceLocal(urlStr: string): string {
  try {
    const hostname = new URL(urlStr).hostname.toLowerCase();
    if (hostname.includes("youtube.com") || hostname.includes("youtu.be")) return "youtube";
    if (hostname.includes("github.com")) return "github";
    if (hostname.includes("twitter.com") || hostname.includes("x.com")) return "x";
    if (hostname.includes("linkedin.com")) return "linkedin";
    if (hostname.includes("instagram.com")) return "instagram";
    if (hostname.includes("facebook.com")) return "facebook";
    if (hostname.includes("reddit.com")) return "reddit";
    if (hostname.includes("medium.com")) return "medium";
    if (hostname.includes("substack.com")) return "substack";
    if (hostname.includes("notion.site") || hostname.includes("notion.so")) return "notion";
    return "web";
  } catch {
    return "web";
  }
}

function isFatalAiKeyError(status: number, code?: string, message?: string): boolean {
  if (
    status === 401 ||
    status === 403 ||
    code === "PERMISSION_DENIED" ||
    code === "API_KEY_INVALID" ||
    code === "MISSING_API_KEY"
  ) {
    return true;
  }
  const lower = String(message || "").toLowerCase();
  return (
    lower.includes("403") ||
    lower.includes("permission_denied") ||
    lower.includes("reported as leaked") ||
    lower.includes("api_key_invalid") ||
    lower.includes("gemini_api_key")
  );
}

function capitalizePhrase(text: string): string {
  const clean = text.replace(/\s+/g, " ").trim();
  if (!clean) return "";
  return clean.charAt(0).toUpperCase() + clean.slice(1);
}

async function scrapeFallbackMetadata(
  rawUrl: string,
  targetSection?: string
): Promise<BookmarkAnalysisResult> {
  const normalizedUrl =
    /^https?:\/\//i.test(rawUrl.trim()) ? rawUrl.trim() : `https://${rawUrl.trim()}`;

  let scraped: any = null;
  try {
    const controller = new AbortController();
    const timeoutId = setTimeout(() => controller.abort(), 7000);
    const res = await fetch("/api/scrape", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ url: normalizedUrl }),
      signal: controller.signal,
    });
    clearTimeout(timeoutId);
    if (res.ok) {
      const json = await res.json().catch(() => null);
      if (json?.ok && json?.data) {
        scraped = json.data;
      }
    }
  } catch {
    // Fallback strictly to URL parsing below
  }

  let hostname = normalizedUrl;
  let queryHint = "";
  let pathSegments: string[] = [];

  try {
    const parsed = new URL(scraped?.canonicalUrl || normalizedUrl);
    hostname = parsed.hostname.replace(/^www\./, "");
    queryHint = parsed.searchParams.get("q") || parsed.searchParams.get("query") || "";
    pathSegments = parsed.pathname
      .split("/")
      .filter(Boolean)
      .map((seg) => {
        try {
          return decodeURIComponent(seg);
        } catch {
          return seg;
        }
      })
      .map((seg) => seg.replace(/[-_+]+/g, " ").trim())
      .filter(
        (seg) =>
          seg.length > 2 &&
          !/^\d+$/.test(seg) &&
          !/^[a-f0-9-]{16,}$/i.test(seg) &&
          !/^(dp|gp|product|p|nl|fr|en|be|watch|reel|reels|posts|status)$/i.test(seg)
      );
  } catch {
    // Keep defaults
  }

  const urlHints = Array.isArray(scraped?.urlHints) ? scraped.urlHints : [];
  const searchQueryHint =
    typeof scraped?.searchQueryHint === "string" ? scraped.searchQueryHint : "";

  const fallbackTitle =
    String(scraped?.title || "").trim() ||
    capitalizePhrase(searchQueryHint) ||
    capitalizePhrase(queryHint) ||
    capitalizePhrase(urlHints.slice(0, 8).join(" ")) ||
    capitalizePhrase(pathSegments.slice(0, 4).join(" ")) ||
    hostname;

  const description = String(scraped?.description || "").trim();
  const summary = String(scraped?.summary || description || "").trim();
  const resolvedUrl = String(scraped?.canonicalUrl || normalizedUrl).trim();
  let imageUrl = String(scraped?.imageUrl || "").trim();
  if (!imageUrl || isFaviconOrIconUrl(imageUrl)) {
    if (isSocialPageUrl(resolvedUrl)) {
      imageUrl = "";
    } else {
      const snapUrl = `/api/page-screenshot?url=${encodeURIComponent(resolvedUrl)}`;
      imageUrl =
        String(scraped?.screenshotUrl || "").trim() ||
        (snapUrl.length <= 4096 ? snapUrl : "");
    }
  }

  const resolvedCategory =
    normalizeSectionPath(targetSection || scraped?.sectionHint || "À classer") || "À classer";

  const rawKeywords: string[] = [
    ...(Array.isArray(scraped?.keywords) ? scraped.keywords : []),
    ...urlHints,
    ...pathSegments.flatMap((s) => s.split(/\s+/)),
  ];

  const tags: string[] = [];
  const seenTags = new Set<string>();
  const ignoredWords = new Set([
    "www",
    "http",
    "https",
    "html",
    "php",
    "com",
    "org",
    "net",
    "pour",
    "avec",
    "dans",
    "sur",
    "the",
    "and",
    "for",
  ]);

  for (const kw of rawKeywords) {
    const cleanTag = String(kw || "")
      .toLowerCase()
      .replace(/^#+/, "")
      .replace(/[^\w\u00C0-\u017F-]/g, "")
      .trim();
    if (
      cleanTag.length >= 3 &&
      cleanTag.length <= 28 &&
      !ignoredWords.has(cleanTag) &&
      !/^\d+$/.test(cleanTag) &&
      !seenTags.has(cleanTag)
    ) {
      seenTags.add(cleanTag);
      tags.push(cleanTag);
      if (tags.length >= 4) break;
    }
  }

  if (tags.length === 0) {
    const domainTag = hostname
      .split(".")[0]
      ?.toLowerCase()
      .replace(/[^\w-]/g, "");
    if (domainTag && domainTag.length >= 2) {
      tags.push(domainTag);
    }
  }

  return {
    url: resolvedUrl,
    title: fallbackTitle,
    description,
    summary,
    imageUrl,
    categoryName: resolvedCategory,
    tags,
    embedding: [],
    source: String(scraped?.source || detectSourceLocal(resolvedUrl)),
  };
}

const DEFAULT_CATEGORIES = [
  "Formule 1",
  "Sport",
  "Tech & Dév",
  "IA & Data",
  "Design & UX",
  "Productivité & Outils",
  "Business & Finance",
  "Sciences & Éducation",
];

export function extractUrls(text: string): string[] {
  if (!text) return [];
  const tokens = text.split(/[\r\n\t\s]+/).map((t) => t.trim()).filter(Boolean);
  const found: string[] = [];

  for (let token of tokens) {
    token = token.replace(/^[<(\["']+|[>)\],;."']+$/g, "");
    if (!token) continue;

    if (/^https?:\/\//i.test(token)) {
      try {
        new URL(token);
        found.push(token);
      } catch {}
    } else if (/^www\./i.test(token) || /^[a-zA-Z0-9-]+\.[a-zA-Z]{2,}(\/.*)?$/i.test(token)) {
      try {
        const full = `https://${token}`;
        new URL(full);
        found.push(full);
      } catch {}
    }
  }

  return Array.from(new Set(found));
}

export function AddBookmarkModal({
  isOpen,
  onClose,
  userId,
  onSuccess,
  existingCategories = [],
  existingBookmarks = [],
  defaultCategory,
}: AddBookmarkModalProps) {
  const [mode, setMode] = useState<ModalMode>("single");

  const activeDefaultSection = useMemo(
    () => normalizeSectionPath(defaultCategory || "", BOOKMARK_LIMITS.categoryNameMax),
    [defaultCategory]
  );

  const mergedCategories = useMemo(
    () =>
      Array.from(
        new Set(
          [
            ...(activeDefaultSection ? [activeDefaultSection] : []),
            ...existingCategories,
            ...DEFAULT_CATEGORIES,
          ]
            .map((c) => normalizeSectionPath(c, BOOKMARK_LIMITS.categoryNameMax))
            .filter(Boolean)
        )
      ).sort((a, b) => a.localeCompare(b, "fr", { sensitivity: "base" })),
    [activeDefaultSection, existingCategories]
  );

  // Single URL state
  const [singleUrl, setSingleUrl] = useState("");
  const [singleTargetSection, setSingleTargetSection] = useState("");
  const [singleStep, setSingleStep] = useState<SinglePipelineStep>("idle");
  const [singleAnalysis, setSingleAnalysis] = useState<BookmarkAnalysisResult | null>(null);
  const [singleError, setSingleError] = useState<string | null>(null);
  const [singleErrorCode, setSingleErrorCode] = useState<string | null>(null);
  const [isSingleFallbackLoading, setIsSingleFallbackLoading] = useState(false);
  const [singleDuplicateInfo, setSingleDuplicateInfo] = useState<Bookmark | null>(null);

  // Single URL form editing state
  const [title, setTitle] = useState("");
  const [categoryName, setCategoryName] = useState("");
  const [summary, setSummary] = useState("");
  const [tags, setTags] = useState<string[]>([]);
  const [tagInput, setTagInput] = useState("");
  const [notes, setNotes] = useState("");
  const [imageUrl, setImageUrl] = useState("");
  const [previewImgStage, setPreviewImgStage] = useState<"initial" | "proxy" | "error">("initial");

  // Batch URLs state
  const [batchText, setBatchText] = useState("");
  const [batchTargetSection, setBatchTargetSection] = useState("");

  useEffect(() => {
    if (isOpen) {
      setSingleTargetSection(activeDefaultSection);
      setBatchTargetSection(activeDefaultSection);
    }
  }, [isOpen, activeDefaultSection]);
  const [batchItems, setBatchItems] = useState<BatchItemState[]>([]);
  const [isBatchRunning, setIsBatchRunning] = useState(false);
  const [batchDone, setBatchDone] = useState(false);
  const [batchSuccessCount, setBatchSuccessCount] = useState(0);
  const [batchDuplicateCount, setBatchDuplicateCount] = useState(0);
  const [batchErrorCount, setBatchErrorCount] = useState(0);
  const [batchGlobalError, setBatchGlobalError] = useState<string | null>(null);
  const [postBatchSectionInput, setPostBatchSectionInput] = useState("");
  const [isAssigningBatchSection, setIsAssigningBatchSection] = useState(false);
  const [batchSectionNotice, setBatchSectionNotice] = useState<string | null>(null);

  // Detected URLs from batch text & live duplicate preview
  const detectedBatchUrls = useMemo(() => {
    return extractUrls(batchText);
  }, [batchText]);

  const batchPreviewStats = useMemo(() => {
    const seen = new Set<string>();
    let newCount = 0;
    let dupCount = 0;
    for (const url of detectedBatchUrls) {
      const norm = normalizeBookmarkUrl(url);
      if (seen.has(norm) || findDuplicateBookmark(url, existingBookmarks)) {
        dupCount++;
      } else {
        seen.add(norm);
        newCount++;
      }
    }
    return { total: detectedBatchUrls.length, newCount, dupCount };
  }, [detectedBatchUrls, existingBookmarks]);

  // Live duplicate hint in single mode
  const liveSingleDuplicate = useMemo(() => {
    if (mode !== "single" || !singleUrl.trim()) return null;
    const urls = extractUrls(singleUrl);
    if (urls.length !== 1) return null;
    return findDuplicateBookmark(urls[0], existingBookmarks) || null;
  }, [mode, singleUrl, existingBookmarks]);

  const succeededBatchItems = useMemo(
    () => batchItems.filter((item) => item.status === "success" && Boolean(item.bookmarkId)),
    [batchItems]
  );

  const selectedBatchBookmarkIds = useMemo(
    () =>
      batchItems
        .filter((item) => item.status === "success" && item.selected && item.bookmarkId)
        .map((item) => item.bookmarkId as string),
    [batchItems]
  );

  // Detect if user pasted multiple links into the single link input
  const detectedMultipleInSingle = useMemo(() => {
    if (mode !== "single" || !singleUrl.trim()) return 0;
    const urls = extractUrls(singleUrl);
    return urls.length > 1 ? urls.length : 0;
  }, [mode, singleUrl]);

  if (!isOpen) return null;

  const handlePasteClipboardSingle = async () => {
    try {
      const text = await navigator.clipboard.readText();
      if (text) {
        setSingleUrl(text.trim());
        setSingleDuplicateInfo(null);
      }
    } catch (err) {
      console.warn("Clipboard access denied:", err);
    }
  };

  const handlePasteClipboardBatch = async () => {
    try {
      const text = await navigator.clipboard.readText();
      if (text) {
        setBatchText((prev) => (prev ? `${prev}\n${text.trim()}` : text.trim()));
      }
    } catch (err) {
      console.warn("Clipboard access denied:", err);
    }
  };

  const switchToBatchWithDetected = () => {
    setBatchText(singleUrl);
    setMode("batch");
  };

  // Run single URL analysis (with duplicate guard)
  const runSingleAnalysis = async (e?: React.FormEvent) => {
    if (e) e.preventDefault();
    if (!singleUrl.trim()) return;

    const urls = extractUrls(singleUrl);
    if (urls.length > 1) {
      setBatchText(singleUrl);
      setMode("batch");
      return;
    }

    const candidateUrl = urls[0] || singleUrl.trim();
    setSingleError(null);
    setSingleErrorCode(null);
    setSingleDuplicateInfo(null);

    // 1. Check duplicate before calling AI API
    const existingMatch = findDuplicateBookmark(candidateUrl, existingBookmarks);
    if (existingMatch) {
      setSingleDuplicateInfo(existingMatch);
      return;
    }

    setSingleStep("fetching");
    const chosenSection = normalizeSectionPath(
      singleTargetSection,
      BOOKMARK_LIMITS.categoryNameMax
    );

    try {
      setSingleStep("gemini");
      const res = await fetch("/api/analyze-link", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          url: candidateUrl,
          ...(chosenSection ? { targetSection: chosenSection } : {}),
        }),
      });

      if (!res.ok) {
        const rawErrText = await res.text().catch(() => "");
        let errorData: any = {};
        if (rawErrText) {
          try {
            errorData = JSON.parse(rawErrText);
          } catch {
            errorData = {};
          }
        }
        const errCode =
          typeof errorData?.code === "string"
            ? errorData.code
            : res.status === 403
            ? "PERMISSION_DENIED"
            : null;
        const cleanPlainError =
          !errorData?.error && rawErrText && !/^\s*</.test(rawErrText)
            ? rawErrText.trim().slice(0, 220)
            : "";
        setSingleErrorCode(errCode);
        setSingleError(
          errorData?.error ||
            cleanPlainError ||
            (res.status === 403
              ? "Accès refusé par l'API Gemini (HTTP 403 PERMISSION_DENIED). Vérifiez ou remplacez la clé API dans Settings > Secrets."
              : `Échec de l'analyse du lien (HTTP ${res.status}). Vous pouvez réessayer ou ajouter le lien sans IA.`)
        );
        setSingleStep("idle");
        return;
      }

      setSingleStep("embedding");
      const data: BookmarkAnalysisResult = await res.json();

      // 2. Re-check duplicate against resolved canonical URL
      const canonicalDuplicate = findDuplicateBookmark(data.url, existingBookmarks);
      if (canonicalDuplicate) {
        setSingleDuplicateInfo(canonicalDuplicate);
        setSingleStep("idle");
        return;
      }

      setSingleAnalysis(data);
      setTitle(data.title || "");
      setCategoryName(chosenSection || data.categoryName || "Tech & Dév");
      setSummary(data.summary || "");
      setTags(data.tags || []);
      setImageUrl(data.imageUrl || "");
      setPreviewImgStage("initial");
      setSingleStep("preview");
    } catch (err: any) {
      console.warn("Erreur réseau lors de l'analyse du lien:", err);
      setSingleError(err?.message || "Une erreur réseau est survenue lors de l'analyse.");
      setSingleStep("idle");
    }
  };

  // Pure metadata fallback (no Gemini call) when AI is unavailable or refused
  const runSingleFallbackWithoutAi = async () => {
    if (!singleUrl.trim()) return;

    const urls = extractUrls(singleUrl);
    if (urls.length > 1) {
      setBatchText(singleUrl);
      setMode("batch");
      return;
    }

    const candidateUrl = urls[0] || singleUrl.trim();
    const existingMatch = findDuplicateBookmark(candidateUrl, existingBookmarks);
    if (existingMatch) {
      setSingleDuplicateInfo(existingMatch);
      return;
    }

    setIsSingleFallbackLoading(true);
    setSingleError(null);
    setSingleErrorCode(null);

    const chosenSection = normalizeSectionPath(
      singleTargetSection,
      BOOKMARK_LIMITS.categoryNameMax
    );

    try {
      const fallbackData = await scrapeFallbackMetadata(
        candidateUrl,
        chosenSection || undefined
      );

      const canonicalDuplicate = findDuplicateBookmark(fallbackData.url, existingBookmarks);
      if (canonicalDuplicate) {
        setSingleDuplicateInfo(canonicalDuplicate);
        setSingleStep("idle");
        return;
      }

      setSingleAnalysis(fallbackData);
      setTitle(fallbackData.title || "");
      setCategoryName(chosenSection || fallbackData.categoryName || "À classer");
      setSummary(fallbackData.summary || "");
      setTags(fallbackData.tags || []);
      setImageUrl(fallbackData.imageUrl || "");
      setPreviewImgStage("initial");
      setSingleStep("preview");
    } catch (err: any) {
      setSingleError(err?.message || "Impossible de préparer le lien manuellement.");
      setSingleStep("idle");
    } finally {
      setIsSingleFallbackLoading(false);
    }
  };

  const handleAddTag = () => {
    const clean = tagInput.trim().toLowerCase().replace(/^#/, "");
    if (clean && !tags.includes(clean)) {
      setTags([...tags, clean]);
      setTagInput("");
    }
  };

  const handleRemoveTag = (tagToRemove: string) => {
    setTags(tags.filter((t) => t !== tagToRemove));
  };

  const handleSaveSingleToFirestore = async () => {
    if (!singleAnalysis) return;

    const duplicate = findDuplicateBookmark(singleAnalysis.url, existingBookmarks);
    if (duplicate) {
      setSingleDuplicateInfo(duplicate);
      setSingleStep("idle");
      return;
    }

    setSingleStep("saving");
    setSingleError(null);

    try {
      const newId = await addBookmarkToFirestore({
        userId,
        url: singleAnalysis.url,
        title: title.trim() || singleAnalysis.title,
        description: singleAnalysis.description,
        summary: summary.trim() || singleAnalysis.summary,
        imageUrl: imageUrl.trim() || singleAnalysis.imageUrl,
        categoryName:
          normalizeSectionPath(categoryName, BOOKMARK_LIMITS.categoryNameMax) ||
          normalizeSectionPath(singleAnalysis.categoryName || "", BOOKMARK_LIMITS.categoryNameMax) ||
          "Général",
        tags: tags.length > 0 ? tags : singleAnalysis.tags,
        embedding: singleAnalysis.embedding || [],
        source: singleAnalysis.source || "web",
        favorite: false,
        notes: notes.trim(),
      });

      setSingleStep("done");
      onSuccess(newId);
      setTimeout(() => {
        handleResetAndClose();
      }, 900);
    } catch (err: any) {
      console.error("Erreur sauvegarde bookmark:", err);
      setSingleError("Erreur lors de la sauvegarde dans Firestore : " + err.message);
      setSingleStep("preview");
    }
  };

  // Run Batch Analysis with deduplication
  const processBatchIndices = async (
    itemsSnapshot: BatchItemState[],
    indicesToProcess: number[]
  ) => {
    const chosenSection = batchTargetSection.trim();

    setIsBatchRunning(true);
    setBatchDone(false);
    setBatchGlobalError(null);
    setBatchSectionNotice(null);

    let successes = itemsSnapshot.filter((it) => it.status === "success").length;
    let duplicates = itemsSnapshot.filter((it) => it.status === "duplicate").length;
    let errorsCount = 0;

    setBatchSuccessCount(successes);
    setBatchDuplicateCount(duplicates);
    setBatchErrorCount(0);

    const processedNormalizedUrls = new Set<string>([
      ...existingBookmarks.map((b) => normalizeBookmarkUrl(b.url)),
      ...itemsSnapshot
        .filter((it) => it.status === "success")
        .map((it) => normalizeBookmarkUrl(it.url)),
    ]);

    for (let step = 0; step < indicesToProcess.length; step++) {
      const i = indicesToProcess[step];
      const currentUrl = itemsSnapshot[i].url;
      const normCurrent = normalizeBookmarkUrl(currentUrl);

      const existingMatch = findDuplicateBookmark(currentUrl, existingBookmarks);
      if (existingMatch || processedNormalizedUrls.has(normCurrent)) {
        duplicates++;
        setBatchDuplicateCount(duplicates);
        setBatchItems((prev) =>
          prev.map((item, idx) =>
            idx === i
              ? {
                  ...item,
                  status: "duplicate",
                  title: existingMatch?.title || currentUrl,
                  categoryName: existingMatch?.categoryName,
                  duplicateReason: existingMatch
                    ? `Déjà présent dans « ${existingMatch.categoryName || "Général"} »`
                    : "Lien en double dans votre saisie",
                }
              : item
          )
        );
        continue;
      }

      if (step > 0) {
        await new Promise((r) => setTimeout(r, 250));
      }

      setBatchItems((prev) =>
        prev.map((item, idx) =>
          idx === i ? { ...item, status: "analyzing", error: undefined } : item
        )
      );

      try {
        const res = await fetch("/api/analyze-link", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            url: currentUrl,
            ...(chosenSection ? { targetSection: chosenSection } : {}),
          }),
        });

        if (!res.ok) {
          const rawErrText = await res.text().catch(() => "");
          let errData: any = {};
          if (rawErrText) {
            try {
              errData = JSON.parse(rawErrText);
            } catch {
              errData = {};
            }
          }
          const cleanPlainError =
            !errData?.error && rawErrText && !/^\s*</.test(rawErrText)
              ? rawErrText.trim().slice(0, 220)
              : "";
          const errMsg =
            errData?.error ||
            cleanPlainError ||
            `Impossible d'analyser cette URL (HTTP ${res.status}).`;
          const errCode = typeof errData?.code === "string" ? errData.code : undefined;

          if (isFatalAiKeyError(res.status, errCode, errMsg)) {
            setBatchGlobalError(errMsg);
            const remainingSet = new Set(indicesToProcess.slice(step));
            errorsCount += remainingSet.size;
            setBatchErrorCount(errorsCount);
            setBatchItems((prev) =>
              prev.map((item, idx) =>
                remainingSet.has(idx)
                  ? {
                      ...item,
                      status: "error",
                      error: errMsg,
                    }
                  : item
              )
            );
            break;
          }

          throw new Error(errMsg);
        }

        const data: BookmarkAnalysisResult = await res.json();
        const normCanonical = normalizeBookmarkUrl(data.url);
        const canonicalExisting = findDuplicateBookmark(data.url, existingBookmarks);

        if (canonicalExisting || processedNormalizedUrls.has(normCanonical)) {
          duplicates++;
          setBatchDuplicateCount(duplicates);
          setBatchItems((prev) =>
            prev.map((item, idx) =>
              idx === i
                ? {
                    ...item,
                    status: "duplicate",
                    title: canonicalExisting?.title || data.title || currentUrl,
                    categoryName: canonicalExisting?.categoryName,
                    duplicateReason: canonicalExisting
                      ? `Déjà présent dans « ${canonicalExisting.categoryName || "Général"} »`
                      : "URL canonique déjà importée dans ce lot",
                  }
                : item
            )
          );
          continue;
        }

        setBatchItems((prev) =>
          prev.map((item, idx) => (idx === i ? { ...item, status: "saving" } : item))
        );

        const resolvedCategory = chosenSection || data.categoryName || "Actualités & Découvertes";

        const newId = await addBookmarkToFirestore({
          userId,
          url: data.url,
          title: data.title || "Sans titre",
          description: data.description || "",
          summary: data.summary || "",
          imageUrl: data.imageUrl || "",
          categoryName: resolvedCategory,
          tags: data.tags || [],
          embedding: data.embedding || [],
          source: data.source || "web",
          favorite: false,
          notes: "",
        });

        processedNormalizedUrls.add(normCurrent);
        processedNormalizedUrls.add(normCanonical);

        successes++;
        setBatchSuccessCount(successes);
        onSuccess(newId);

        setBatchItems((prev) =>
          prev.map((item, idx) =>
            idx === i
              ? {
                  ...item,
                  bookmarkId: newId,
                  selected: false,
                  status: "success",
                  title: data.title,
                  summary: data.summary,
                  categoryName: resolvedCategory,
                  tags: data.tags,
                  imageUrl: data.imageUrl,
                  addedWithoutAi: false,
                }
              : item
          )
        );
      } catch (err: any) {
        errorsCount++;
        setBatchErrorCount(errorsCount);
        setBatchItems((prev) =>
          prev.map((item, idx) =>
            idx === i
              ? {
                  ...item,
                  status: "error",
                  error: err.message || "Erreur d'analyse.",
                }
              : item
          )
        );
      }
    }

    setIsBatchRunning(false);
    setBatchDone(true);
  };

  // Pure metadata batch import fallback (no Gemini API call)
  const importBatchIndicesWithoutAi = async (
    itemsSnapshot: BatchItemState[],
    indicesToImport: number[]
  ) => {
    const chosenSection = batchTargetSection.trim();

    setIsBatchRunning(true);
    setBatchDone(false);
    setBatchSectionNotice(null);

    let successes = itemsSnapshot.filter((it) => it.status === "success").length;
    let duplicates = itemsSnapshot.filter((it) => it.status === "duplicate").length;
    let errorsCount = 0;

    setBatchSuccessCount(successes);
    setBatchDuplicateCount(duplicates);
    setBatchErrorCount(0);

    const processedNormalizedUrls = new Set<string>([
      ...existingBookmarks.map((b) => normalizeBookmarkUrl(b.url)),
      ...itemsSnapshot
        .filter((it) => it.status === "success")
        .map((it) => normalizeBookmarkUrl(it.url)),
    ]);

    for (const i of indicesToImport) {
      const currentUrl = itemsSnapshot[i].url;
      const normCurrent = normalizeBookmarkUrl(currentUrl);

      const existingMatch = findDuplicateBookmark(currentUrl, existingBookmarks);
      if (existingMatch || processedNormalizedUrls.has(normCurrent)) {
        duplicates++;
        setBatchDuplicateCount(duplicates);
        setBatchItems((prev) =>
          prev.map((item, idx) =>
            idx === i
              ? {
                  ...item,
                  status: "duplicate",
                  title: existingMatch?.title || currentUrl,
                  categoryName: existingMatch?.categoryName,
                  duplicateReason: existingMatch
                    ? `Déjà présent dans « ${existingMatch.categoryName || "Général"} »`
                    : "Lien en double dans votre saisie",
                }
              : item
          )
        );
        continue;
      }

      setBatchItems((prev) =>
        prev.map((item, idx) =>
          idx === i ? { ...item, status: "analyzing", error: undefined } : item
        )
      );

      try {
        const data = await scrapeFallbackMetadata(currentUrl, chosenSection);
        const normCanonical = normalizeBookmarkUrl(data.url);
        const canonicalExisting = findDuplicateBookmark(data.url, existingBookmarks);

        if (canonicalExisting || processedNormalizedUrls.has(normCanonical)) {
          duplicates++;
          setBatchDuplicateCount(duplicates);
          setBatchItems((prev) =>
            prev.map((item, idx) =>
              idx === i
                ? {
                    ...item,
                    status: "duplicate",
                    title: canonicalExisting?.title || data.title || currentUrl,
                    categoryName: canonicalExisting?.categoryName,
                    duplicateReason: canonicalExisting
                      ? `Déjà présent dans « ${canonicalExisting.categoryName || "Général"} »`
                      : "URL canonique déjà importée dans ce lot",
                  }
                : item
            )
          );
          continue;
        }

        setBatchItems((prev) =>
          prev.map((item, idx) => (idx === i ? { ...item, status: "saving" } : item))
        );

        const resolvedCategory = chosenSection || data.categoryName || "À classer";

        const newId = await addBookmarkToFirestore({
          userId,
          url: data.url,
          title: data.title || "Sans titre",
          description: data.description || "",
          summary: data.summary || "",
          imageUrl: data.imageUrl || "",
          categoryName: resolvedCategory,
          tags: data.tags || [],
          embedding: [],
          source: data.source || "web",
          favorite: false,
          notes: "",
        });

        processedNormalizedUrls.add(normCurrent);
        processedNormalizedUrls.add(normCanonical);

        successes++;
        setBatchSuccessCount(successes);
        onSuccess(newId);

        setBatchItems((prev) =>
          prev.map((item, idx) =>
            idx === i
              ? {
                  ...item,
                  bookmarkId: newId,
                  selected: false,
                  status: "success",
                  title: data.title,
                  summary: data.summary,
                  categoryName: resolvedCategory,
                  tags: data.tags,
                  imageUrl: data.imageUrl,
                  addedWithoutAi: true,
                }
              : item
          )
        );
      } catch (err: any) {
        errorsCount++;
        setBatchErrorCount(errorsCount);
        setBatchItems((prev) =>
          prev.map((item, idx) =>
            idx === i
              ? {
                  ...item,
                  status: "error",
                  error: err?.message || "Erreur lors de l'enregistrement.",
                }
              : item
          )
        );
      }
    }

    if (errorsCount === 0) {
      setBatchGlobalError(null);
    }
    setIsBatchRunning(false);
    setBatchDone(true);
  };

  const runBatchAnalysisAndSave = async () => {
    const urls = detectedBatchUrls;
    if (urls.length === 0) return;

    const initialItems: BatchItemState[] = urls.map((u) => ({
      url: u,
      status: "pending",
      selected: false,
    }));
    setBatchItems(initialItems);
    await processBatchIndices(
      initialItems,
      initialItems.map((_, idx) => idx)
    );
  };

  const runBatchImportWithoutAi = async () => {
    const urls = detectedBatchUrls;
    if (urls.length === 0) return;

    setBatchGlobalError(null);
    const initialItems: BatchItemState[] = urls.map((u) => ({
      url: u,
      status: "pending",
      selected: false,
    }));
    setBatchItems(initialItems);
    await importBatchIndicesWithoutAi(
      initialItems,
      initialItems.map((_, idx) => idx)
    );
  };

  const retryFailedBatchItems = async () => {
    const failedIndices = batchItems
      .map((item, idx) => (item.status === "error" ? idx : -1))
      .filter((idx) => idx !== -1);
    if (failedIndices.length === 0) return;

    const resetSnapshot = batchItems.map((item) =>
      item.status === "error" ? { ...item, status: "pending" as const, error: undefined } : item
    );
    setBatchItems(resetSnapshot);
    await processBatchIndices(resetSnapshot, failedIndices);
  };

  const importFailedBatchWithoutAi = async () => {
    const failedIndices = batchItems
      .map((item, idx) => (item.status === "error" ? idx : -1))
      .filter((idx) => idx !== -1);
    if (failedIndices.length === 0) return;

    const resetSnapshot = batchItems.map((item) =>
      item.status === "error" ? { ...item, status: "pending" as const, error: undefined } : item
    );
    setBatchItems(resetSnapshot);
    await importBatchIndicesWithoutAi(resetSnapshot, failedIndices);
  };

  const handleToggleBatchItemSelect = (idx: number) => {
    setBatchItems((prev) =>
      prev.map((item, i) =>
        i === idx && item.status === "success" ? { ...item, selected: !item.selected } : item
      )
    );
  };

  const handleToggleSelectAllBatchItems = () => {
    const allSelected =
      succeededBatchItems.length > 0 && succeededBatchItems.every((i) => Boolean(i.selected));
    setBatchItems((prev) =>
      prev.map((item) =>
        item.status === "success" && item.bookmarkId ? { ...item, selected: !allSelected } : item
      )
    );
  };

  const handleAssignPostBatchSection = async (sectionOverride?: string) => {
    const target = (sectionOverride ?? postBatchSectionInput).trim();
    if (!target || selectedBatchBookmarkIds.length === 0) return;

    setIsAssigningBatchSection(true);
    setBatchSectionNotice(null);
    try {
      await batchUpdateBookmarksCategory(selectedBatchBookmarkIds, target);
      setBatchItems((prev) =>
        prev.map((item) =>
          item.selected && item.bookmarkId
            ? { ...item, categoryName: target, selected: false }
            : item
        )
      );
      setBatchSectionNotice(
        `${selectedBatchBookmarkIds.length} lien${selectedBatchBookmarkIds.length > 1 ? "s reliés" : " relié"} à « ${target} ».`
      );
      setPostBatchSectionInput("");
    } catch (err: any) {
      setBatchSectionNotice(err?.message || "Erreur lors de l'assignation à la section.");
    } finally {
      setIsAssigningBatchSection(false);
    }
  };

  const handleResetAndClose = () => {
    setSingleUrl("");
    setSingleTargetSection("");
    setSingleStep("idle");
    setSingleAnalysis(null);
    setSingleError(null);
    setSingleErrorCode(null);
    setIsSingleFallbackLoading(false);
    setSingleDuplicateInfo(null);
    setTitle("");
    setCategoryName("");
    setSummary("");
    setTags([]);
    setNotes("");
    setImageUrl("");

    setBatchText("");
    setBatchTargetSection("");
    setBatchItems([]);
    setIsBatchRunning(false);
    setBatchDone(false);
    setBatchSuccessCount(0);
    setBatchDuplicateCount(0);
    setBatchErrorCount(0);
    setBatchGlobalError(null);
    setPostBatchSectionInput("");
    setBatchSectionNotice(null);

    onClose();
  };

  const displayedSingleDuplicate = singleDuplicateInfo || liveSingleDuplicate;

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-ink/45 dark:bg-black/75">
      <div className="w-full max-w-2xl bg-panel border border-line rounded-card overflow-hidden flex flex-col max-h-[90vh]">
        {/* Modal Header */}
        <div className="px-6 py-4 border-b border-line flex items-center justify-between gap-3">
          <div className="flex items-center gap-3">
            <div className="w-8 h-8 rounded-ctl bg-acc text-accink flex items-center justify-center shrink-0">
              <Sparkles className="w-4 h-4" strokeWidth={2} />
            </div>
            <div>
              <h2 className="text-[15px] font-bold text-ink leading-tight">
                {singleStep === "preview"
                  ? "Vérification et enregistrement"
                  : isBatchRunning || batchDone
                  ? "Création des fiches par l'IA"
                  : "Ajouter des liens avec l'IA"}
              </h2>
              <p className="text-[12px] text-mut">
                {mode === "single"
                  ? "Analyse précise, vérification des doublons et indexation vectorielle"
                  : "Traitement par lot : crée une fiche complète pour chaque nouveau lien"}
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={handleResetAndClose}
            className="p-1.5 text-mut hover:text-ink rounded-ctl hover:bg-hov transition-colors cursor-pointer"
          >
            <X className="w-4 h-4" strokeWidth={1.9} />
          </button>
        </div>

        {/* Mode Selector Tabs */}
        {singleStep === "idle" && !isBatchRunning && !batchDone && (
          <div className="px-6 pt-3 pb-3 border-b border-line flex items-center gap-2 bg-app/50">
            <button
              type="button"
              onClick={() => setMode("single")}
              className={`flex items-center gap-2 px-3.5 py-1.5 rounded-ctl text-xs font-bold transition-colors cursor-pointer ${
                mode === "single"
                  ? "bg-acc text-accink"
                  : "bg-panel border border-line text-mut hover:text-ink hover:bg-hov"
              }`}
            >
              <LinkIcon className="w-4 h-4" strokeWidth={1.9} />
              <span>Lien unique</span>
            </button>
            <button
              type="button"
              onClick={() => setMode("batch")}
              className={`flex items-center gap-2 px-3.5 py-1.5 rounded-ctl text-xs font-bold transition-colors cursor-pointer ${
                mode === "batch"
                  ? "bg-acc text-accink"
                  : "bg-panel border border-line text-mut hover:text-ink hover:bg-hov"
              }`}
            >
              <Layers className="w-4 h-4" strokeWidth={1.9} />
              <span>Plusieurs liens (Batch)</span>
              {detectedBatchUrls.length > 0 && (
                <span
                  className={`px-1.5 py-0.5 rounded-[4px] text-[10px] font-bold tabular-nums ${
                    mode === "batch" ? "bg-accink/15 text-accink" : "bg-wbg text-ink"
                  }`}
                >
                  {detectedBatchUrls.length}
                </span>
              )}
            </button>
          </div>
        )}

        {/* Modal Body */}
        <div className="p-6 overflow-y-auto space-y-5 flex-1">
          {/* ================= MODE LIEN UNIQUE ================= */}
          {mode === "single" && (
            <>
              {singleError && (
                <div className="p-3.5 rounded-card bg-kobg border border-ko/30 text-ko text-xs space-y-2.5">
                  <div className="flex items-start gap-2.5">
                    <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" strokeWidth={1.9} />
                    <div className="space-y-1 flex-1 min-w-0">
                      <p className="font-semibold leading-relaxed">{singleError}</p>
                      {(singleErrorCode === "PERMISSION_DENIED" ||
                        singleErrorCode === "API_KEY_INVALID" ||
                        singleErrorCode === "MISSING_API_KEY") && (
                        <p className="text-[11px] opacity-90">
                          Vous pouvez toutefois enregistrer ce lien directement sans passer par l&apos;IA.
                        </p>
                      )}
                    </div>
                  </div>
                  {singleStep === "idle" && singleUrl.trim() && !displayedSingleDuplicate && (
                    <div className="flex items-center justify-end gap-2 pt-1">
                      <button
                        type="button"
                        onClick={runSingleFallbackWithoutAi}
                        disabled={isSingleFallbackLoading}
                        className="px-3 py-1.5 rounded-ctl bg-panel hover:bg-hov text-ink border border-line font-bold text-xs flex items-center gap-1.5 transition-colors cursor-pointer disabled:opacity-50"
                      >
                        {isSingleFallbackLoading ? (
                          <Loader2 className="w-3.5 h-3.5 animate-spin" />
                        ) : (
                          <LinkIcon className="w-3.5 h-3.5" strokeWidth={2} />
                        )}
                        <span>Ajouter quand même (sans IA)</span>
                      </button>
                    </div>
                  )}
                </div>
              )}

              {/* Duplicate informational banner */}
              {displayedSingleDuplicate && singleStep === "idle" && (
                <div className="p-3.5 rounded-card bg-wbg border border-line text-xs flex items-start gap-2.5">
                  <Info className="w-4 h-4 shrink-0 text-ink mt-0.5" strokeWidth={2} />
                  <div className="space-y-1 min-w-0">
                    <div className="flex items-center gap-2 flex-wrap">
                      <span className="px-1.5 py-0.5 rounded-[5px] bg-panel border border-line text-[10px] font-bold uppercase tracking-wider text-ink">
                        Doublon détecté
                      </span>
                      <span className="font-bold text-ink">
                        Ce lien existe déjà dans votre bibliothèque
                      </span>
                    </div>
                    <p className="text-mut">
                      Enregistré sous <strong className="text-ink">« {displayedSingleDuplicate.title} »</strong> dans la section{" "}
                      <strong className="text-ink">{displayedSingleDuplicate.categoryName || "Général"}</strong>. Il ne sera pas réimporté en double.
                    </p>
                  </div>
                </div>
              )}

              {/* Multiple URLs detected prompt */}
              {detectedMultipleInSingle > 1 && singleStep === "idle" && (
                <div className="p-3.5 rounded-card bg-wbg border border-line text-ink text-xs flex items-center justify-between gap-3">
                  <div className="flex items-center gap-2">
                    <Layers className="w-4 h-4 text-ink shrink-0" strokeWidth={1.9} />
                    <span>
                      <strong>{detectedMultipleInSingle} liens détectés</strong> dans votre saisie. Basculez en mode multiple pour tous les importer.
                    </span>
                  </div>
                  <button
                    type="button"
                    onClick={switchToBatchWithDetected}
                    className="px-3 py-1.5 rounded-ctl bg-acc text-accink font-bold text-xs whitespace-nowrap cursor-pointer"
                  >
                    Mode multiple
                  </button>
                </div>
              )}

              {singleStep === "idle" && (
                <div>
                  <label className="block text-[11px] font-bold text-mut mb-2 uppercase tracking-[0.06em]">
                    URL du lien à analyser
                  </label>
                  <div className="flex flex-col sm:flex-row gap-2">
                    <div className="relative flex-1">
                      <Globe className="w-4 h-4 text-mut absolute left-3 top-1/2 -translate-y-1/2" strokeWidth={1.9} />
                      <input
                        id="add-bookmark-url-input"
                        type="url"
                        value={singleUrl}
                        onChange={(e) => {
                          setSingleUrl(e.target.value);
                          setSingleDuplicateInfo(null);
                          setSingleError(null);
                          setSingleErrorCode(null);
                        }}
                        placeholder="https://..."
                        onKeyDown={(e) => {
                          if (e.key === "Enter") runSingleAnalysis();
                        }}
                        autoFocus
                        className="w-full pl-9 pr-20 py-2.5 bg-app border border-line rounded-ctl text-sm text-ink placeholder-mut focus:outline-none focus:border-ink"
                      />
                      <button
                        type="button"
                        onClick={handlePasteClipboardSingle}
                        className="absolute right-2 top-1/2 -translate-y-1/2 px-2.5 py-1 text-[11px] font-semibold text-mut hover:text-ink bg-panel hover:bg-hov rounded-[5px] border border-line transition-colors cursor-pointer"
                      >
                        Coller
                      </button>
                    </div>
                    <button
                      id="add-bookmark-analyze-btn"
                      type="button"
                      onClick={() => runSingleAnalysis()}
                      disabled={!singleUrl.trim() || Boolean(displayedSingleDuplicate)}
                      className="px-4 py-2.5 bg-acc text-accink font-bold text-xs rounded-ctl flex items-center justify-center gap-2 disabled:opacity-40 transition-opacity cursor-pointer whitespace-nowrap"
                    >
                      <Sparkles className="w-4 h-4" strokeWidth={2} />
                      <span>{displayedSingleDuplicate ? "Déjà enregistré" : "Analyser"}</span>
                    </button>
                  </div>

                  {singleUrl.trim() && !displayedSingleDuplicate && detectedMultipleInSingle <= 1 && (
                    <div className="mt-2 flex justify-end">
                      <button
                        type="button"
                        onClick={runSingleFallbackWithoutAi}
                        disabled={isSingleFallbackLoading}
                        className="text-[11px] font-semibold text-mut hover:text-ink underline underline-offset-2 flex items-center gap-1 cursor-pointer disabled:opacity-50"
                      >
                        {isSingleFallbackLoading && <Loader2 className="w-3 h-3 animate-spin" />}
                        <span>Ajouter sans analyse IA</span>
                      </button>
                    </div>
                  )}

                  {/* Target Section Selector (pre-selected if inside a section) */}
                  <div className="mt-4 p-3.5 rounded-card bg-app border border-line space-y-2">
                    <div className="flex items-center justify-between gap-2">
                      <label
                        htmlFor="single-target-section-input"
                        className="text-xs font-bold text-ink flex items-center gap-1.5"
                      >
                        <FolderInput className="w-3.5 h-3.5" strokeWidth={1.9} />
                        <span>Section cible</span>
                      </label>
                      {singleTargetSection ? (
                        <button
                          type="button"
                          onClick={() => setSingleTargetSection("")}
                          className="text-[11px] font-semibold text-mut hover:text-ink cursor-pointer"
                        >
                          Auto IA
                        </button>
                      ) : (
                        <span className="text-[11px] text-mut">Auto IA</span>
                      )}
                    </div>
                    <SectionSelector
                      inputId="single-target-section-input"
                      value={singleTargetSection}
                      onChange={setSingleTargetSection}
                      sections={mergedCategories}
                      allowAutoOption={true}
                      maxLength={BOOKMARK_LIMITS.categoryNameMax}
                      inputBgClass="bg-panel"
                      placeholder="Rechercher ou créer une section..."
                    />
                  </div>

                  {/* Sample Suggestions */}
                  <div className="mt-5 pt-4 border-t border-line">
                    <p className="text-[11px] font-semibold text-mut mb-2">Exemples de liens à tester :</p>
                    <div className="flex flex-wrap gap-2">
                      {[
                        { label: "Documentation Next.js", url: "https://nextjs.org/docs" },
                        { label: "Google AI Studio", url: "https://ai.google.dev" },
                        { label: "Tailwind CSS", url: "https://tailwindcss.com" },
                        { label: "GitHub Blog", url: "https://github.blog" },
                      ].map((sample) => (
                        <button
                          key={sample.url}
                          type="button"
                          onClick={() => {
                            setSingleUrl(sample.url);
                            setSingleDuplicateInfo(null);
                          }}
                          className="px-2.5 py-1.5 rounded-ctl bg-wbg hover:bg-hov border border-line text-xs font-medium text-ink transition-colors text-left cursor-pointer"
                        >
                          {sample.label}
                        </button>
                      ))}
                    </div>
                  </div>
                </div>
              )}

              {/* Single analysis in progress */}
              {(singleStep === "fetching" || singleStep === "gemini" || singleStep === "embedding") && (
                <div className="py-8 flex flex-col items-center justify-center text-center space-y-5">
                  <div className="relative">
                    <div className="w-14 h-14 rounded-card bg-wbg border border-line flex items-center justify-center text-ink">
                      <Loader2 className="w-6 h-6 animate-spin" strokeWidth={2} />
                    </div>
                  </div>

                  <div className="space-y-1">
                    <h3 className="text-sm font-bold text-ink">Traitement IA en cours...</h3>
                    <p className="text-xs text-mut max-w-sm">
                      {singleStep === "fetching" && "1/3 Récupération du contenu et nettoyage des métadonnées..."}
                      {singleStep === "gemini" && "2/3 Génération du titre concis, résumé lisible et catégorie par Gemini..."}
                      {singleStep === "embedding" && "3/3 Calcul du vecteur sémantique 768d pour recherche vectorielle..."}
                    </p>
                  </div>

                  <div className="flex items-center gap-2 text-xs">
                    {[
                      { id: "fetching", label: "1. Nettoyage" },
                      { id: "gemini", label: "2. Gemini IA" },
                      { id: "embedding", label: "3. Vecteur 768d" },
                    ].map((step) => (
                      <span
                        key={step.id}
                        className={`px-2.5 py-1 rounded-[5px] border font-semibold ${
                          singleStep === step.id
                            ? "bg-acc border-acc text-accink"
                            : "bg-wbg border-line text-mut"
                        }`}
                      >
                        {step.label}
                      </span>
                    ))}
                  </div>
                </div>
              )}

              {/* Single preview & edit */}
              {singleStep === "preview" && (
                <div className="space-y-4">
                  <div className="flex gap-4 items-start bg-app p-3.5 rounded-card border border-line">
                    {(() => {
                      const targetUrl = singleAnalysis?.url || singleUrl;
                      const initialSrc = getInitialPreviewSrc(imageUrl, targetUrl);
                      const displaySrc =
                        previewImgStage === "proxy"
                          ? buildImageProxyUrl(imageUrl, targetUrl)
                          : initialSrc;
                      if (!displaySrc || previewImgStage === "error") {
                        return (
                          <div className="w-20 h-20 rounded-ctl bg-panel border border-line flex flex-col items-center justify-center text-mut shrink-0">
                            <ImageIcon className="w-5 h-5 mb-1" strokeWidth={1.9} />
                            <span className="text-[10px]">Sans image</span>
                          </div>
                        );
                      }
                      return (
                        <img
                          src={displaySrc}
                          alt={title}
                          referrerPolicy="no-referrer"
                          onError={() => {
                            if (
                              previewImgStage === "initial" &&
                              !initialSrc.startsWith("/api/image-proxy")
                            ) {
                              setPreviewImgStage("proxy");
                            } else {
                              setPreviewImgStage("error");
                            }
                          }}
                          className="w-20 h-20 object-cover rounded-ctl border border-line shrink-0 bg-wbg"
                        />
                      );
                    })()}
                    <div className="flex-1 min-w-0 space-y-1">
                      <span className="text-[10px] font-bold text-ink uppercase tracking-[0.06em]">
                        Source : {singleAnalysis?.source || "web"}
                      </span>
                      <p className="text-xs text-mut truncate flex items-center gap-1">
                        <Globe className="w-3 h-3 shrink-0" strokeWidth={1.9} />
                        <span>{singleAnalysis?.url}</span>
                      </p>
                      <p className="text-xs text-ink font-semibold">
                        {(singleAnalysis?.embedding?.length ?? 0) > 0 ? (
                          <>
                            Indexation vectorielle :{" "}
                            <span className="text-ok">768 dimensions</span>
                          </>
                        ) : (
                          <>
                            Mode d&apos;ajout :{" "}
                            <span className="text-mut">Ajout manuel · Sans vecteur IA</span>
                          </>
                        )}
                      </p>
                    </div>
                  </div>

                  <div>
                    <label className="block text-[11px] font-bold text-mut mb-1.5 uppercase tracking-[0.06em]">
                      {(singleAnalysis?.embedding?.length ?? 0) > 0
                        ? "Titre concis (nettoyé par l'IA)"
                        : "Titre du lien"}
                    </label>
                    <input
                      id="preview-title-input"
                      type="text"
                      value={title}
                      onChange={(e) => setTitle(e.target.value)}
                      className="w-full px-3.5 py-2 bg-app border border-line rounded-ctl text-sm text-ink focus:outline-none focus:border-ink"
                    />
                  </div>

                  <div>
                    <label
                      htmlFor="preview-category-input"
                      className="block text-[11px] font-bold text-mut mb-1.5 uppercase tracking-[0.06em]"
                    >
                      Section / Sous-dossier
                    </label>
                    <SectionSelector
                      inputId="preview-category-input"
                      value={categoryName}
                      onChange={setCategoryName}
                      sections={mergedCategories}
                      maxLength={BOOKMARK_LIMITS.categoryNameMax}
                      placeholder="Rechercher ou créer une section (ex: Formule 1 / Technique)..."
                    />
                  </div>

                  <div>
                    <div className="flex items-center justify-between mb-1.5">
                      <label className="text-[11px] font-bold text-mut uppercase tracking-[0.06em] flex items-center gap-1.5">
                        <Sparkles className="w-3.5 h-3.5 text-ink" strokeWidth={1.9} />
                        <span>
                          {(singleAnalysis?.embedding?.length ?? 0) > 0
                            ? "Résumé IA structuré"
                            : "Description / Résumé (optionnel)"}
                        </span>
                      </label>
                      <span className="text-[10px] text-mut font-semibold">Modifiable</span>
                    </div>
                    <textarea
                      id="preview-summary-textarea"
                      rows={3}
                      value={summary}
                      onChange={(e) => setSummary(e.target.value)}
                      className="w-full px-3.5 py-2 bg-app border border-line rounded-ctl text-xs sm:text-sm text-ink focus:outline-none focus:border-ink leading-relaxed"
                    />
                  </div>

                  <div>
                    <label className="block text-[11px] font-bold text-mut mb-1.5 uppercase tracking-[0.06em] flex items-center gap-1.5">
                      <Tag className="w-3.5 h-3.5" strokeWidth={1.9} />
                      <span>Tags</span>
                    </label>
                    <div className="flex flex-wrap gap-1.5 mb-2">
                      {tags.map((t) => (
                        <span
                          key={t}
                          className="inline-flex items-center gap-1 px-2 py-0.5 rounded-[5px] text-xs font-semibold bg-wbg border border-line text-ink"
                        >
                          #{t}
                          <button
                            type="button"
                            onClick={() => handleRemoveTag(t)}
                            className="text-mut hover:text-ko ml-0.5 cursor-pointer"
                          >
                            ×
                          </button>
                        </span>
                      ))}
                    </div>
                    <div className="flex gap-2">
                      <input
                        type="text"
                        value={tagInput}
                        onChange={(e) => setTagInput(e.target.value)}
                        onKeyDown={(e) => {
                          if (e.key === "Enter") {
                            e.preventDefault();
                            handleAddTag();
                          }
                        }}
                        placeholder="Ajouter un tag (Entrée)..."
                        className="flex-1 px-3 py-2 bg-app border border-line rounded-ctl text-xs text-ink placeholder-mut focus:outline-none focus:border-ink"
                      />
                      <button
                        type="button"
                        onClick={handleAddTag}
                        className="px-3 py-2 bg-wbg hover:bg-hov text-ink text-xs font-semibold rounded-ctl border border-line cursor-pointer"
                      >
                        Ajouter
                      </button>
                    </div>
                  </div>

                  <div>
                    <label className="block text-[11px] font-bold text-mut mb-1.5 uppercase tracking-[0.06em]">
                      Notes personnelles (optionnel)
                    </label>
                    <input
                      type="text"
                      value={notes}
                      onChange={(e) => setNotes(e.target.value)}
                      placeholder="Ex: Idée pour projet, à tester..."
                      className="w-full px-3.5 py-2 bg-app border border-line rounded-ctl text-xs text-ink placeholder-mut focus:outline-none focus:border-ink"
                    />
                  </div>
                </div>
              )}

              {singleStep === "saving" && (
                <div className="py-12 flex flex-col items-center justify-center text-center space-y-4">
                  <Loader2 className="w-8 h-8 animate-spin text-ink" strokeWidth={2} />
                  <p className="text-sm font-semibold text-ink">Enregistrement dans Cloud Firestore...</p>
                </div>
              )}

              {singleStep === "done" && (
                <div className="py-12 flex flex-col items-center justify-center text-center space-y-3">
                  <div className="w-11 h-11 rounded-card bg-okbg border border-ok/30 text-ok flex items-center justify-center">
                    <Check className="w-5 h-5" strokeWidth={2.2} />
                  </div>
                  <p className="text-sm font-bold text-ink">
                    {(singleAnalysis?.embedding?.length ?? 0) > 0
                      ? "Fiche créée et indexée avec succès !"
                      : "Lien enregistré avec succès (sans analyse IA) !"}
                  </p>
                </div>
              )}
            </>
          )}

          {/* ================= MODE PLUSIEURS LIENS (BATCH) ================= */}
          {mode === "batch" && (
            <>
              {!isBatchRunning && !batchDone && (
                <div className="space-y-4">
                  <div className="flex items-center justify-between gap-2">
                    <label className="text-[11px] font-bold text-mut uppercase tracking-[0.06em] flex items-center gap-1.5">
                      <Layers className="w-4 h-4 text-ink" strokeWidth={1.9} />
                      <span>Collez vos liens (un par ligne ou séparés par un espace)</span>
                    </label>
                    <div className="flex items-center gap-2">
                      <button
                        type="button"
                        onClick={handlePasteClipboardBatch}
                        className="flex items-center gap-1 px-2.5 py-1 text-xs font-semibold text-ink bg-wbg hover:bg-hov rounded-ctl border border-line transition-colors cursor-pointer"
                      >
                        <Clipboard className="w-3 h-3" strokeWidth={1.9} />
                        <span>Coller</span>
                      </button>
                      {batchText && (
                        <button
                          type="button"
                          onClick={() => setBatchText("")}
                          className="flex items-center gap-1 px-2.5 py-1 text-xs font-semibold text-ko bg-kobg rounded-ctl border border-ko/25 transition-colors cursor-pointer"
                        >
                          <Trash2 className="w-3 h-3" strokeWidth={1.9} />
                          <span>Effacer</span>
                        </button>
                      )}
                    </div>
                  </div>

                  <textarea
                    id="batch-urls-textarea"
                    rows={7}
                    value={batchText}
                    onChange={(e) => setBatchText(e.target.value)}
                    placeholder={`https://instagram.com/reel/...
https://github.com/facebook/react
https://ai.google.dev/...
https://news.ycombinator.com`}
                    className="w-full p-3.5 bg-app border border-line rounded-ctl text-xs sm:text-sm text-ink placeholder-mut focus:outline-none focus:border-ink leading-relaxed resize-y"
                  />

                  {/* Detection Counter & Duplicate Notice Banner */}
                  <div className="flex flex-wrap items-center justify-between gap-2 p-3 rounded-card bg-app border border-line text-xs">
                    <div className="flex items-center gap-2 flex-wrap">
                      <span className="text-mut font-medium">Liens détectés :</span>
                      <span className="font-bold px-2 py-0.5 rounded-[5px] bg-panel border border-line text-ink tabular-nums">
                        {batchPreviewStats.newCount} nouveau{batchPreviewStats.newCount > 1 ? "x" : ""}
                      </span>
                      {batchPreviewStats.dupCount > 0 && (
                        <span className="font-bold px-2 py-0.5 rounded-[5px] bg-wbg border border-line text-mut tabular-nums">
                          {batchPreviewStats.dupCount} doublon{batchPreviewStats.dupCount > 1 ? "s" : ""} déjà présent{batchPreviewStats.dupCount > 1 ? "s" : ""} (sera ignoré)
                        </span>
                      )}
                    </div>
                    <span className="text-[11px] text-mut">
                      Les doublons existants ne seront pas réimportés
                    </span>
                  </div>

                  {/* Optional Target Section Before Launch */}
                  <div className="p-3.5 rounded-card bg-app border border-line space-y-2">
                    <div className="flex items-center justify-between gap-2">
                      <label
                        htmlFor="batch-target-section-input"
                        className="text-xs font-bold text-ink flex items-center gap-1.5"
                      >
                        <FolderInput className="w-3.5 h-3.5" strokeWidth={1.9} />
                        <span>Section cible pour tout le lot (optionnel)</span>
                      </label>
                      {batchTargetSection ? (
                        <button
                          type="button"
                          onClick={() => setBatchTargetSection("")}
                          className="text-[11px] font-semibold text-mut hover:text-ink cursor-pointer"
                        >
                          Auto IA
                        </button>
                      ) : (
                        <span className="text-[11px] text-mut">Auto IA</span>
                      )}
                    </div>
                    <SectionSelector
                      inputId="batch-target-section-input"
                      value={batchTargetSection}
                      onChange={setBatchTargetSection}
                      sections={mergedCategories}
                      allowAutoOption={true}
                      maxLength={BOOKMARK_LIMITS.categoryNameMax}
                      inputBgClass="bg-panel"
                      placeholder="Rechercher ou créer une section (ex : Formule 1 / Technique)..."
                    />
                  </div>

                  {/* Launch buttons */}
                  <div className="flex flex-col sm:flex-row gap-2">
                    <button
                      id="batch-analyze-launch-btn"
                      type="button"
                      onClick={runBatchAnalysisAndSave}
                      disabled={detectedBatchUrls.length === 0}
                      className="flex-1 py-3 px-4 bg-acc text-accink font-bold text-xs sm:text-sm rounded-ctl flex items-center justify-center gap-2 disabled:opacity-40 disabled:cursor-not-allowed transition-opacity cursor-pointer"
                    >
                      <Sparkles className="w-4 h-4" strokeWidth={2} />
                      <span>
                        {batchPreviewStats.newCount === 0 && batchPreviewStats.dupCount > 0
                          ? `Vérifier (${batchPreviewStats.dupCount} doublon${batchPreviewStats.dupCount > 1 ? "s" : ""} détecté${batchPreviewStats.dupCount > 1 ? "s" : ""})`
                          : `Analyser et importer ${batchPreviewStats.newCount > 0 ? batchPreviewStats.newCount : ""} nouveau${batchPreviewStats.newCount > 1 ? "x" : ""} lien${batchPreviewStats.newCount > 1 ? "s" : ""}`}
                      </span>
                    </button>

                    <button
                      type="button"
                      onClick={runBatchImportWithoutAi}
                      disabled={detectedBatchUrls.length === 0}
                      title="Extraire uniquement le titre et l'aperçu sans passer par Gemini"
                      className="py-3 px-4 bg-wbg hover:bg-hov text-ink border border-line font-bold text-xs sm:text-sm rounded-ctl flex items-center justify-center gap-2 disabled:opacity-40 disabled:cursor-not-allowed transition-colors cursor-pointer whitespace-nowrap"
                    >
                      <LinkIcon className="w-4 h-4" strokeWidth={2} />
                      <span>Importer sans l&apos;IA</span>
                    </button>
                  </div>
                </div>
              )}

              {/* Real-time Execution & Results Phase */}
              {(isBatchRunning || batchDone) && (
                <div className="space-y-4">
                  {batchGlobalError && (
                    <div className="p-3.5 rounded-card bg-kobg border border-ko/30 text-ko text-xs space-y-2.5">
                      <div className="flex items-start gap-2.5">
                        <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" strokeWidth={2} />
                        <div className="space-y-1 flex-1 min-w-0">
                          <p className="font-bold">Analyse IA interrompue</p>
                          <p className="leading-relaxed">{batchGlobalError}</p>
                        </div>
                      </div>
                      {!isBatchRunning && batchErrorCount > 0 && (
                        <div className="flex items-center justify-end gap-2">
                          <button
                            type="button"
                            onClick={importFailedBatchWithoutAi}
                            className="px-3.5 py-1.5 rounded-ctl bg-panel hover:bg-hov text-ink border border-line font-bold text-xs flex items-center gap-1.5 transition-colors cursor-pointer"
                          >
                            <LinkIcon className="w-3.5 h-3.5" strokeWidth={2} />
                            <span>Ajouter sans l&apos;IA ({batchErrorCount})</span>
                          </button>
                        </div>
                      )}
                    </div>
                  )}

                  <div className="p-4 rounded-card bg-app border border-line space-y-3">
                    <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
                      <div className="flex items-center gap-2">
                        {isBatchRunning ? (
                          <Loader2 className="w-4 h-4 animate-spin text-ink" strokeWidth={2} />
                        ) : (
                          <CheckCircle2 className="w-4 h-4 text-ok" strokeWidth={2} />
                        )}
                        <span className="font-bold text-ink">
                          {isBatchRunning
                            ? "Importation et vérification des doublons en cours..."
                            : "Import terminé"}
                        </span>
                      </div>
                      <div className="flex items-center gap-2 tabular-nums flex-wrap">
                        <span className="px-2 py-0.5 rounded-[5px] bg-okbg text-ok text-[11px] font-bold">
                          {batchSuccessCount} ajouté{batchSuccessCount > 1 ? "s" : ""}
                        </span>
                        {batchDuplicateCount > 0 && (
                          <span className="px-2 py-0.5 rounded-[5px] bg-wbg border border-line text-mut text-[11px] font-bold">
                            {batchDuplicateCount} doublon{batchDuplicateCount > 1 ? "s ignorés" : " ignoré"}
                          </span>
                        )}
                        {batchErrorCount > 0 && (
                          <span className="px-2 py-0.5 rounded-[5px] bg-kobg border border-ko/30 text-ko text-[11px] font-bold">
                            {batchErrorCount} erreur{batchErrorCount > 1 ? "s" : ""}
                          </span>
                        )}
                      </div>
                    </div>

                    <div className="w-full bg-wbg rounded-[4px] h-2 overflow-hidden border border-line">
                      <div
                        className="bg-acc h-full transition-all duration-300"
                        style={{
                          width: `${
                            batchItems.length > 0
                              ? Math.round(
                                  ((batchSuccessCount + batchDuplicateCount + batchErrorCount) /
                                    batchItems.length) *
                                    100
                                )
                              : 0
                          }%`,
                        }}
                      />
                    </div>
                  </div>

                  {/* Quick selection toolbar */}
                  {succeededBatchItems.length > 0 && (
                    <div className="flex items-center justify-between gap-2 text-xs px-1">
                      <button
                        type="button"
                        onClick={handleToggleSelectAllBatchItems}
                        className="text-ink underline underline-offset-2 font-semibold cursor-pointer"
                      >
                        {succeededBatchItems.every((i) => i.selected)
                          ? "Tout désélectionner"
                          : `Tout sélectionner (${succeededBatchItems.length})`}
                      </button>
                      {selectedBatchBookmarkIds.length > 0 && (
                        <span className="text-mut font-semibold tabular-nums">
                          {selectedBatchBookmarkIds.length} lien{selectedBatchBookmarkIds.length > 1 ? "s" : ""} sélectionné{selectedBatchBookmarkIds.length > 1 ? "s" : ""}
                        </span>
                      )}
                    </div>
                  )}

                  {/* Inline Post-Batch Section Assignment Bar */}
                  {selectedBatchBookmarkIds.length > 0 && (
                    <div className="p-3.5 rounded-card bg-app border border-line space-y-2.5">
                      <div className="flex items-center justify-between gap-2">
                        <span className="text-xs font-bold text-ink flex items-center gap-1.5">
                          <FolderInput className="w-3.5 h-3.5" strokeWidth={1.9} />
                          <span>
                            Relier {selectedBatchBookmarkIds.length} lien{selectedBatchBookmarkIds.length > 1 ? "s" : ""} à une section
                          </span>
                        </span>
                      </div>

                      <div className="flex flex-col sm:flex-row gap-2">
                        <div className="flex-1">
                          <SectionSelector
                            value={postBatchSectionInput}
                            onChange={setPostBatchSectionInput}
                            sections={mergedCategories}
                            disabled={isAssigningBatchSection}
                            maxLength={BOOKMARK_LIMITS.categoryNameMax}
                            inputBgClass="bg-panel"
                            placeholder="Rechercher ou créer une section (ex : Formule 1)..."
                          />
                        </div>
                        <button
                          type="button"
                          disabled={!postBatchSectionInput.trim() || isAssigningBatchSection}
                          onClick={() => handleAssignPostBatchSection()}
                          className="px-3.5 py-2 rounded-ctl bg-acc text-accink disabled:opacity-40 text-xs font-bold whitespace-nowrap shrink-0 cursor-pointer flex items-center justify-center gap-1.5"
                        >
                          {isAssigningBatchSection ? (
                            <Loader2 className="w-3.5 h-3.5 animate-spin" />
                          ) : (
                            <Check className="w-3.5 h-3.5" />
                          )}
                          <span>Assigner</span>
                        </button>
                      </div>
                    </div>
                  )}

                  {batchSectionNotice && (
                    <div className="px-3 py-2 rounded-ctl bg-okbg border border-ok/30 text-xs text-ok flex items-center gap-2 font-medium">
                      <CheckCircle2 className="w-3.5 h-3.5 shrink-0" />
                      <span>{batchSectionNotice}</span>
                    </div>
                  )}

                  {/* Scrollable list of processed cards */}
                  <div className="space-y-2 max-h-[300px] overflow-y-auto pr-1">
                    {batchItems.map((item, index) => (
                      <div
                        key={item.url + index}
                        onClick={() => item.status === "success" && handleToggleBatchItemSelect(index)}
                        className={`p-3 rounded-card border transition-colors text-xs ${
                          item.status === "success" ? "cursor-pointer" : ""
                        } ${
                          item.selected
                            ? "bg-acc/15 border-acc"
                            : item.status === "analyzing" || item.status === "saving"
                            ? "bg-panel border-ink"
                            : item.status === "success"
                            ? "bg-panel border-line hover:bg-hov"
                            : item.status === "duplicate"
                            ? "bg-wbg border-line"
                            : item.status === "error"
                            ? "bg-kobg border-ko/30"
                            : "bg-app border-line opacity-60"
                        }`}
                      >
                        <div className="flex items-start justify-between gap-3">
                          <div className="flex items-start gap-2.5 min-w-0 flex-1">
                            <div className="mt-0.5 shrink-0">
                              {item.status === "pending" && <Clock className="w-4 h-4 text-mut" />}
                              {(item.status === "analyzing" || item.status === "saving") && (
                                <Loader2 className="w-4 h-4 animate-spin text-ink" />
                              )}
                              {item.status === "success" && (
                                <span
                                  className={`w-4 h-4 rounded-[4px] border flex items-center justify-center transition-colors ${
                                    item.selected
                                      ? "bg-acc border-acc text-accink"
                                      : "bg-panel border-line text-transparent"
                                  }`}
                                >
                                  <Check className="w-3 h-3" strokeWidth={2.5} />
                                </span>
                              )}
                              {item.status === "duplicate" && (
                                <Info className="w-4 h-4 text-mut" strokeWidth={2} />
                              )}
                              {item.status === "error" && (
                                <AlertTriangle className="w-4 h-4 text-ko" />
                              )}
                            </div>

                            <div className="min-w-0 flex-1 space-y-1">
                              <div className="flex items-center justify-between gap-2">
                                <p className="font-bold text-ink truncate">
                                  {item.title || item.url}
                                </p>
                                {item.status === "duplicate" && (
                                  <span className="px-1.5 py-0.5 rounded-[5px] bg-panel border border-line text-[10px] font-bold text-mut shrink-0">
                                    Doublon ignoré
                                  </span>
                                )}
                              </div>

                              {item.status === "duplicate" && (
                                <p className="text-mut text-[11px]">
                                  {item.duplicateReason || "Ce lien est déjà enregistré dans votre bibliothèque."}
                                </p>
                              )}

                              {item.status === "analyzing" && (
                                <p className="text-mut text-[11px] flex items-center gap-1.5">
                                  <Sparkles className="w-3 h-3" />
                                  <span>Analyse du contenu et génération du titre concis...</span>
                                </p>
                              )}

                              {item.status === "saving" && (
                                <p className="text-mut text-[11px]">
                                  Indexation vectorielle et enregistrement...
                                </p>
                              )}

                              {item.status === "error" && (
                                <p className="text-ko text-[11px]">
                                  {item.error || "Erreur de traitement pour ce lien."}
                                </p>
                              )}

                              {item.status === "success" && (
                                <div className="flex items-center gap-1.5 pt-0.5 flex-wrap">
                                  {item.categoryName && (
                                    <span className="px-2 py-0.5 rounded-[5px] bg-okbg text-ok text-[10px] font-bold">
                                      {item.categoryName}
                                    </span>
                                  )}
                                  {item.addedWithoutAi && (
                                    <span className="px-1.5 py-0.5 rounded-[5px] bg-wbg border border-line text-[10px] font-semibold text-mut">
                                      Sans IA
                                    </span>
                                  )}
                                  {item.tags?.slice(0, 3).map((t) => (
                                    <span
                                      key={t}
                                      className="px-1.5 py-0.5 rounded-[5px] text-[10px] font-medium bg-wbg text-mut"
                                    >
                                      #{t}
                                    </span>
                                  ))}
                                </div>
                              )}
                            </div>
                          </div>
                        </div>
                      </div>
                    ))}
                  </div>

                  {/* Completed summary buttons */}
                  {batchDone && (
                    <div className="pt-3 border-t border-line flex flex-wrap items-center justify-between gap-2">
                      <div className="flex items-center gap-2 flex-wrap">
                        <button
                          type="button"
                          onClick={() => {
                            setBatchText("");
                            setBatchItems([]);
                            setBatchDone(false);
                            setBatchSuccessCount(0);
                            setBatchDuplicateCount(0);
                            setBatchErrorCount(0);
                            setBatchGlobalError(null);
                            setBatchSectionNotice(null);
                          }}
                          className="px-4 py-2 text-xs font-semibold text-ink bg-wbg hover:bg-hov border border-line rounded-ctl transition-colors cursor-pointer"
                        >
                          Ajouter d&apos;autres liens
                        </button>

                        {batchErrorCount > 0 && (
                          <>
                            <button
                              type="button"
                              onClick={importFailedBatchWithoutAi}
                              className="px-4 py-2 text-xs font-bold text-ink bg-wbg hover:bg-hov border border-line rounded-ctl transition-colors cursor-pointer flex items-center gap-1.5"
                            >
                              <LinkIcon className="w-3.5 h-3.5" strokeWidth={2} />
                              <span>Ajouter sans l&apos;IA ({batchErrorCount})</span>
                            </button>
                            <button
                              type="button"
                              onClick={retryFailedBatchItems}
                              className="px-3.5 py-2 text-xs font-semibold text-ko bg-kobg hover:opacity-90 border border-ko/30 rounded-ctl transition-opacity cursor-pointer"
                            >
                              Réessayer l&apos;IA ({batchErrorCount})
                            </button>
                          </>
                        )}
                      </div>

                      <button
                        type="button"
                        onClick={handleResetAndClose}
                        className="px-4 py-2 bg-acc text-accink font-bold text-xs rounded-ctl flex items-center gap-1.5 cursor-pointer"
                      >
                        <Check className="w-4 h-4" strokeWidth={2.2} />
                        <span>Terminer ({batchSuccessCount})</span>
                      </button>
                    </div>
                  )}
                </div>
              )}
            </>
          )}
        </div>

        {/* Modal Footer (Single preview mode) */}
        {mode === "single" && singleStep === "preview" && (
          <div className="px-6 py-3.5 border-t border-line bg-app flex items-center justify-between">
            <button
              type="button"
              onClick={() => setSingleStep("idle")}
              className="px-3.5 py-2 text-xs font-semibold text-mut hover:text-ink transition-colors cursor-pointer"
            >
              Recommencer
            </button>
            <button
              id="confirm-save-bookmark-btn"
              type="button"
              onClick={handleSaveSingleToFirestore}
              className="px-4 py-2 bg-acc text-accink text-xs font-bold rounded-ctl flex items-center gap-1.5 cursor-pointer"
            >
              <Check className="w-4 h-4" strokeWidth={2.2} />
              <span>Confirmer et Enregistrer</span>
            </button>
          </div>
        )}
      </div>
    </div>
  );
}
