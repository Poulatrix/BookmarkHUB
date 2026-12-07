export function isSocialCdnOrBlockedImage(imageUrl?: string): boolean {
  if (!imageUrl) return false;
  const lower = imageUrl.toLowerCase();
  return (
    lower.includes("cdninstagram.com") ||
    lower.includes("fbcdn.net") ||
    lower.includes("fbsbx.com") ||
    lower.includes("instagram.com") ||
    lower.includes("tiktokcdn.com") ||
    lower.includes("twimg.com") ||
    lower.includes("licdn.com")
  );
}

export function isSocialPageUrl(pageUrl?: string): boolean {
  if (!pageUrl) return false;
  const lower = pageUrl.toLowerCase();
  return (
    lower.includes("instagram.com") ||
    lower.includes("instagr.am") ||
    lower.includes("facebook.com") ||
    lower.includes("fb.watch") ||
    lower.includes("fb.me")
  );
}

export function isFaviconOrIconUrl(imageUrl?: string): boolean {
  if (!imageUrl) return false;
  const lower = imageUrl.toLowerCase();
  return (
    lower.includes("google.com/s2/favicons") ||
    lower.includes("icons.duckduckgo.com") ||
    lower.includes("favicon.ico") ||
    lower.includes("apple-touch-icon") ||
    lower.includes("rsrc.php")
  );
}

export function buildImageProxyUrl(imageUrl: string | undefined, pageUrl: string): string {
  const params = new URLSearchParams();
  if (imageUrl && imageUrl.trim()) {
    params.set("url", imageUrl.trim());
  }
  if (pageUrl && pageUrl.trim()) {
    params.set("pageUrl", pageUrl.trim());
  }
  return `/api/image-proxy?${params.toString()}`;
}

export function getInitialPreviewSrc(imageUrl: string | undefined, pageUrl: string): string {
  const cleanImg = (imageUrl || "").trim();

  // Route social CDN URLs (which frequently expire or send CORP: same-origin) through our proxy
  if (cleanImg && isSocialCdnOrBlockedImage(cleanImg)) {
    return buildImageProxyUrl(cleanImg, pageUrl);
  }

  // Upgrade empty or generic favicon/icon-only URLs via /api/image-proxy recovery (og:image / screenshot)
  if ((!cleanImg || isFaviconOrIconUrl(cleanImg)) && pageUrl) {
    return buildImageProxyUrl(undefined, pageUrl);
  }

  return cleanImg;
}

export function getDomainFaviconUrl(pageUrl: string): string {
  try {
    const hostname = new URL(pageUrl).hostname;
    return `https://www.google.com/s2/favicons?domain=${encodeURIComponent(hostname)}&sz=128`;
  } catch {
    return "";
  }
}
