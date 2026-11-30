import { Bookmark } from "../types";

const TRACKING_PARAMS = new Set([
  "utm_source",
  "utm_medium",
  "utm_campaign",
  "utm_term",
  "utm_content",
  "utm_id",
  "fbclid",
  "gclid",
  "igshid",
  "igsh",
  "mc_cid",
  "mc_eid",
  "ref",
  "ref_src",
  "s",
]);

/**
 * Normalise une URL pour détecter de façon fiable les doublons lors de l'import
 * (insensible au protocole http/https, préfixe www., casse du domaine, slash final et paramètres de tracking).
 */
export function normalizeBookmarkUrl(rawUrl: string): string {
  const trimmed = rawUrl.trim();
  if (!trimmed) return "";

  const withProtocol = /^https?:\/\//i.test(trimmed)
    ? trimmed
    : `https://${trimmed}`;

  try {
    const parsed = new URL(withProtocol);
    const host = parsed.hostname.toLowerCase().replace(/^www\./, "");
    const pathname = parsed.pathname.replace(/\/+$/, "") || "/";

    const cleanParams = new URLSearchParams();
    parsed.searchParams.forEach((value, key) => {
      if (!TRACKING_PARAMS.has(key.toLowerCase())) {
        cleanParams.append(key, value);
      }
    });
    cleanParams.sort();
    const queryString = cleanParams.toString();

    return `${host}${pathname}${queryString ? `?${queryString}` : ""}`;
  } catch {
    return trimmed.toLowerCase().replace(/\/+$/, "");
  }
}

/**
 * Retourne le bookmark existant correspondant à l'URL donnée, ou undefined s'il n'existe pas.
 */
export function findDuplicateBookmark(
  rawUrl: string,
  existingBookmarks: Bookmark[]
): Bookmark | undefined {
  const normalizedTarget = normalizeBookmarkUrl(rawUrl);
  if (!normalizedTarget) return undefined;

  return existingBookmarks.find(
    (b) => normalizeBookmarkUrl(b.url) === normalizedTarget
  );
}
