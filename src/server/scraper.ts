import * as cheerio from "cheerio";

export interface ScrapedMetadata {
  title: string;
  description: string;
  summary: string;
  imageUrl: string;
  author?: string;
  siteName?: string;
  articleText: string;
  source: string;
  canonicalUrl?: string;
  keywords?: string[];
  sectionHint?: string;
  urlHints?: string[];
  searchQueryHint?: string;
  isBotBlocked?: boolean;
  frameBlocked?: boolean;
  frameBlockReason?: string;
  rawJsonLd?: any;
  screenshotUrl?: string;
}

const GENERIC_ICON_PATTERNS = [
  "rsrc.php",
  "favicon",
  "apple-touch-icon",
  "sprite",
  "logo-small",
];

export function isGenericIconUrl(urlStr: string): boolean {
  if (!urlStr) return true;
  const lower = urlStr.toLowerCase();
  return GENERIC_ICON_PATTERNS.some((p) => lower.includes(p));
}

// Decode HTML entities (numeric hex/dec and named)
export function decodeHtmlEntities(str: string): string {
  if (!str) return "";
  let res = str;

  // Hexadecimal entities &#x...;
  res = res.replace(/&#x([0-9a-fA-F]+);/gi, (_, hex) => {
    try {
      return String.fromCodePoint(parseInt(hex, 16));
    } catch {
      return "";
    }
  });

  // Decimal entities &#...;
  res = res.replace(/&#([0-9]+);/g, (_, dec) => {
    try {
      return String.fromCodePoint(parseInt(dec, 10));
    } catch {
      return "";
    }
  });

  // Common named HTML entities
  const entityMap: Record<string, string> = {
    "&quot;": '"',
    "&apos;": "'",
    "&#39;": "'",
    "&amp;": "&",
    "&lt;": "<",
    "&gt;": ">",
    "&nbsp;": " ",
    "&middot;": "·",
    "&bull;": "•",
    "&copy;": "©",
    "&reg;": "®",
    "&euro;": "€",
    "&pound;": "£",
    "&yen;": "¥",
    "&ndash;": "–",
    "&mdash;": "—",
    "&hellip;": "…",
    "&laquo;": "«",
    "&raquo;": "»",
  };
  res = res.replace(/&[a-zA-Z0-9]+;/g, (match) => entityMap[match.toLowerCase()] ?? match);
  res = res.replace(/[\u00A0\u200B-\u200D\uFEFF]/g, " ");
  return res.replace(/\s+/g, " ").trim();
}

// Clean social media noise (engagement counters, metrics, site suffixes, leading emoji bullets)
export function cleanSocialMediaNoise(text: string): string {
  if (!text) return "";
  let clean = decodeHtmlEntities(text);

  // 1. Remove leading social metric patterns
  clean = clean.replace(
    /^[\s\d,.]+[KMkmb]?\s*(vues|views|réactions|reactions|j'aime|likes|abonnés|followers|partages|shares|commentaires|comments)[^|•·\n\r]*[|•·\-]\s*/gi,
    ""
  );

  // 2. Remove metric patterns anywhere at the start before a separator
  clean = clean.replace(
    /^[^|•·\n\r]*\b(vues|views|réactions|reactions|likes|followers)\b[^|•·\n\r]*[|•·\-]\s*/gi,
    ""
  );

  // 3. Instagram engagement prefix: "1,234 likes, 56 comments - username on Date: \"Caption...\""
  const instaEngagementMatch = clean.match(
    /^[\d,.]+[KMkmb]?\s*(?:likes|j'aime|views|vues)[^:]*:\s*["“«]?([\s\S]+?)["”»]?$/i
  );
  if (instaEngagementMatch && instaEngagementMatch[1].length > 10) {
    clean = instaEngagementMatch[1];
  }

  // 4. Remove leading decorative emojis often used as bullet points
  clean = clean.replace(/^[\p{Emoji_Presentation}\p{Extended_Pictographic}\s|•·\-]+/u, "");

  // 5. Remove trailing site identifiers: "| Facebook", "- YouTube", "• Instagram", "| TikTok"
  clean = clean.replace(
    /\s*[|•·\-]\s*(Facebook|Instagram|YouTube|Twitter|X|LinkedIn|TikTok|Reddit|Medium|Substack)\b/gi,
    ""
  );

  // 6. Remove trailing hashtags block (#chatgpt #ia #prompt...)
  clean = clean.replace(/(\s*#[a-zA-Z0-9_\u00C0-\u017F]+)+$/g, "");

  return clean.replace(/\s+/g, " ").trim();
}

// Checks if scraped text is a generic login wall, bot challenge, or unhelpful placeholder
export function isBlockedSocialTitle(text: string): boolean {
  if (!text) return true;
  const lower = text.toLowerCase().trim();
  return (
    lower === "facebook" ||
    lower === "instagram" ||
    lower === "meta" ||
    lower === "google" ||
    lower === "google search" ||
    lower === "recherche google" ||
    lower === "bol" ||
    lower === "bol.com" ||
    lower === "fnac" ||
    lower === "fnac.be" ||
    lower.includes("se connecter") ||
    lower.includes("connectez-vous") ||
    lower.includes("connexion") ||
    lower.includes("log in") ||
    lower.includes("log into") ||
    lower.includes("login") ||
    lower.includes("inscription") ||
    lower.includes("créer un compte") ||
    lower.includes("regarder sur facebook") ||
    lower.includes("watch on facebook") ||
    lower.includes("page introuvable") ||
    lower.includes("impossible d’afficher") ||
    lower.includes("contenu indisponible") ||
    lower.includes("just a moment") ||
    lower.includes("attention required") ||
    lower.includes("access denied") ||
    lower.includes("403 forbidden") ||
    lower.includes("pardon our interruption") ||
    lower.includes("robot or human") ||
    lower.includes("are you a robot") ||
    lower.includes("verify you are human") ||
    lower.includes("before you continue") ||
    lower.includes("avant d'accéder") ||
    lower.includes("cloudflare") ||
    lower.includes("captcha")
  );
}

// Detect source from URL
export function detectPlatformSource(urlStr: string): string {
  try {
    const parsed = new URL(urlStr);
    const host = parsed.hostname.toLowerCase();
    if (host.includes("github.com")) return "github";
    if (host.includes("youtube.com") || host.includes("youtu.be")) return "youtube";
    if (host.includes("facebook.com") || host.includes("fb.watch") || host.includes("fb.me")) return "facebook";
    if (host.includes("instagram.com") || host.includes("instagr.am")) return "instagram";
    if (host.includes("twitter.com") || host.includes("x.com")) return "x";
    if (host.includes("linkedin.com")) return "linkedin";
    if (host.includes("tiktok.com")) return "tiktok";
    if (host.includes("reddit.com")) return "reddit";
    if (host.includes("medium.com")) return "medium";
    return "web";
  } catch {
    return "web";
  }
}

function parseInstagramTitle(rawTitle: string): { author?: string; caption?: string } {
  if (!rawTitle) return {};
  const match = rawTitle.match(/^(.+?)\s+(?:on Instagram|sur Instagram)\s*:\s*["“«]?([\s\S]+?)["”»]?$/i);
  if (match) {
    return {
      author: match[1].trim(),
      caption: match[2].trim(),
    };
  }
  return {};
}

const IGNORED_URL_SEGMENTS = new Set([
  "www",
  "http",
  "https",
  "html",
  "htm",
  "php",
  "asp",
  "aspx",
  "index",
  "post",
  "posts",
  "reel",
  "reels",
  "watch",
  "share",
  "story",
  "article",
  "articles",
  "news",
  "blog",
  "p",
  "dp",
  "gp",
  "be",
  "nl",
  "fr",
  "en",
  "de",
  "es",
  "it",
  "uk",
  "com",
  "org",
  "net",
  "search",
  "product",
  "products",
  "lo",
]);

function extractUrlHintsAndQuery(parsedUrl: URL): { urlHints: string[]; searchQueryHint?: string } {
  const hints: string[] = [];
  const pushHint = (seg: string) => {
    const clean = seg.toLowerCase().trim();
    if (
      clean.length >= 2 &&
      clean.length <= 32 &&
      !/^\d+$/.test(clean) &&
      !/^mp\d+$/i.test(clean) &&
      !IGNORED_URL_SEGMENTS.has(clean) &&
      !hints.includes(clean)
    ) {
      hints.push(clean);
    }
  };

  // Extract query terms from search URLs (Google, Bing, DuckDuckGo, site search)
  let searchQueryHint: string | undefined;
  const queryKeys = ["q", "query", "search", "keywords", "k", "term", "text"];
  for (const key of queryKeys) {
    const val = parsedUrl.searchParams.get(key);
    if (val && val.trim().length > 1) {
      searchQueryHint = val.replace(/\+/g, " ").trim();
      searchQueryHint.split(/[\s\-_+/,.;:]+/).forEach((tok) => pushHint(tok));
      break;
    }
  }

  // Extract readable words from URL path/slug (up to 20 meaningful words)
  parsedUrl.pathname
    .split(/[\/\-_+.]+/)
    .forEach((raw) => {
      try {
        pushHint(decodeURIComponent(raw));
      } catch {
        pushHint(raw);
      }
    });

  return {
    urlHints: hints.slice(0, 20),
    searchQueryHint,
  };
}

function isSearchEngineResultsUrl(parsedUrl: URL): boolean {
  const host = parsedUrl.hostname.toLowerCase();
  const path = parsedUrl.pathname.toLowerCase();
  return (
    ((host.includes("google.") || host.includes("bing.com") || host.includes("duckduckgo.com")) &&
      (path === "/search" || path === "/" && parsedUrl.searchParams.has("q")))
  );
}

async function fetchInstagramEmbedMetadata(
  parsedUrl: URL
): Promise<{ title?: string; description?: string; imageUrl?: string; author?: string }> {
  const igMatch = parsedUrl.pathname.match(/\/(p|reel|reels|tv)\/([A-Za-z0-9_-]+)/i);
  if (!igMatch) return {};
  const rawType = igMatch[1].toLowerCase();
  const normType = rawType === "reels" ? "reel" : rawType;
  const code = igMatch[2];

  const embedUrls = [
    `https://www.instagram.com/${normType}/${code}/embed/captioned/`,
    `https://www.instagram.com/${normType}/${code}/embed/`,
  ];

  for (const embedUrl of embedUrls) {
    try {
      const controller = new AbortController();
      const timeoutId = setTimeout(() => controller.abort(), 3500);
      const resp = await fetch(embedUrl, {
        signal: controller.signal,
        headers: {
          "User-Agent":
            "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/126.0.0.0 Safari/537.36",
          "Accept": "text/html,application/xhtml+xml,application/xml;q=0.9,*/*;q=0.8",
          "Accept-Language": "fr-FR,fr;q=0.9,en;q=0.8",
        },
      });
      clearTimeout(timeoutId);
      if (!resp.ok) continue;
      const html = await resp.text();
      const $ = cheerio.load(html);

      const imgSrc =
        $("img.EmbeddedMediaImage").attr("src") ||
        $("img[src*='scontent']").first().attr("src") ||
        $('meta[property="og:image"]').attr("content") ||
        "";
      const caption =
        $(".Caption").clone().find(".CaptionUsername").remove().end().text().trim() ||
        "";
      const author =
        $(".UsernameText").first().text().trim() ||
        $(".CaptionUsername").first().text().trim() ||
        "";

      if (imgSrc || caption || author) {
        return {
          imageUrl: imgSrc ? decodeHtmlEntities(imgSrc) : undefined,
          description: caption ? decodeHtmlEntities(caption) : undefined,
          author: author ? decodeHtmlEntities(author) : undefined,
          title: author && caption ? `${author} : ${caption.slice(0, 90)}` : undefined,
        };
      }
    } catch {
      // continue
    }
  }

  return {};
}

// Secours externe : Microlink renvoie titre, description et image pour les sites qui bloquent les serveurs.
// Optionnel : MICROLINK_API_KEY (variable d'environnement) pour dépasser la limite gratuite.
async function fetchMicrolinkMetadata(
  urlStr: string
): Promise<{ title?: string; description?: string; imageUrl?: string; author?: string; siteName?: string; screenshotUrl?: string }> {
  try {
    const apiKey = process.env.MICROLINK_API_KEY;
    const endpoint = apiKey ? "https://pro.microlink.io/" : "https://api.microlink.io/";
    const controller = new AbortController();
    const timeoutId = setTimeout(() => controller.abort(), 4500);
    const resp = await fetch(`${endpoint}?url=${encodeURIComponent(urlStr)}&screenshot=true`, {
      signal: controller.signal,
      headers: apiKey ? { "x-api-key": apiKey } : {},
    });
    clearTimeout(timeoutId);
    if (!resp.ok) return {};
    const json: any = await resp.json();
    const d = json?.data;
    if (!d) return {};
    const img = typeof d.image?.url === "string" ? d.image.url : "";
    return {
      title: typeof d.title === "string" ? d.title : undefined,
      description: typeof d.description === "string" ? d.description : undefined,
      imageUrl: img && !isGenericIconUrl(img) ? img : undefined,
      author: typeof d.author === "string" ? d.author : undefined,
      siteName: typeof d.publisher === "string" ? d.publisher : undefined,
      screenshotUrl: typeof d.screenshot?.url === "string" ? d.screenshot.url : undefined,
    };
  } catch {
    return {};
  }
}

// Secours externe sans quota strict : Jina Reader extrait titre, description et texte propre (y compris pages JS/protégées).
async function fetchJinaReaderMetadata(
  urlStr: string
): Promise<{ title?: string; description?: string; content?: string; imageUrl?: string }> {
  try {
    const controller = new AbortController();
    const timeoutId = setTimeout(() => controller.abort(), 5000);
    const resp = await fetch(`https://r.jina.ai/${urlStr}`, {
      signal: controller.signal,
      headers: {
        Accept: "application/json",
        "X-Return-Format": "markdown",
        "X-With-Images-Summary": "true",
      },
    });
    clearTimeout(timeoutId);
    if (!resp.ok) return {};
    const json: any = await resp.json();
    const d = json?.data;
    if (!d) return {};

    let img = "";
    if (d.images && typeof d.images === "object") {
      const candidates = Object.values(d.images).filter(
        (v): v is string => typeof v === "string" && /^https?:\/\//i.test(v) && !isGenericIconUrl(v)
      );
      if (candidates.length > 0) img = candidates[0];
    }

    const rawContent = typeof d.content === "string" ? d.content : "";
    const cleanedContent = rawContent
      .replace(/!\[[^\]]*\]\([^)]*\)/g, "")
      .replace(/\[([^\]]+)\]\([^)]*\)/g, "$1")
      .replace(/#{1,6}\s*/g, "")
      .replace(/\n{3,}/g, "\n\n")
      .trim()
      .slice(0, 3000);

    return {
      title: typeof d.title === "string" ? d.title.trim() : undefined,
      description: typeof d.description === "string" ? d.description.trim() : undefined,
      content: cleanedContent.length >= 60 ? cleanedContent : undefined,
      imageUrl: img || undefined,
    };
  } catch {
    return {};
  }
}

function detectFrameBlocking(
  headers: Headers,
  hostname: string
): { frameBlocked: boolean; frameBlockReason?: string } {
  const xfo = (headers.get("x-frame-options") || "").trim().toLowerCase();
  if (xfo === "deny" || xfo === "sameorigin" || xfo.startsWith("allow-from")) {
    return {
      frameBlocked: true,
      frameBlockReason: `${hostname} interdit l'affichage intégré en iframe (X-Frame-Options: ${xfo.toUpperCase()}).`,
    };
  }

  const csp = (headers.get("content-security-policy") || "").toLowerCase();
  const faMatch = csp.match(/frame-ancestors\s+([^;]+)/i);
  if (faMatch && faMatch[1]) {
    const directive = faMatch[1].trim();
    if (!directive.includes("*")) {
      return {
        frameBlocked: true,
        frameBlockReason: `${hostname} interdit l'affichage intégré en iframe (CSP frame-ancestors).`,
      };
    }
  }

  return { frameBlocked: false };
}

// Specialized scraper using Cheerio and multi-strategy crawler
export async function scrapeUrlWithCheerio(urlStr: string): Promise<ScrapedMetadata> {
  let parsedUrl: URL;
  try {
    parsedUrl = new URL(
      urlStr.startsWith("http://") || urlStr.startsWith("https://") ? urlStr : `https://${urlStr}`
    );
  } catch {
    throw new Error(`Invalid URL format: "${urlStr}"`);
  }

  const normalizedUrl = parsedUrl.toString();
  const source = detectPlatformSource(normalizedUrl);
  const isSocial = source === "facebook" || source === "instagram";
  const { urlHints, searchQueryHint } = extractUrlHintsAndQuery(parsedUrl);

  // Skip scraping Google/Bing/DuckDuckGo search result pages directly (consent wall / no real content)
  if (isSearchEngineResultsUrl(parsedUrl) && searchQueryHint) {
    return {
      title: "",
      description: "",
      summary: "",
      imageUrl: "",
      articleText: "",
      source,
      canonicalUrl: normalizedUrl,
      keywords: urlHints,
      urlHints,
      searchQueryHint,
      isBotBlocked: false,
    };
  }

  // Crawler User-Agents:
  // Instagram/Facebook respond well to Slackbot-LinkExpanding or facebookexternalhit
  const userAgents = isSocial
    ? [
        "Slackbot-LinkExpanding 1.0 (+https://api.slack.com/robots)",
        "facebookexternalhit/1.1 (+http://www.facebook.com/externalhit_uatext.php)",
        "Twitterbot/1.0",
      ]
    : [
        "Slackbot-LinkExpanding 1.0 (+https://api.slack.com/robots)",
        "facebookexternalhit/1.1 (+http://www.facebook.com/externalhit_uatext.php)",
        "Twitterbot/1.0",
        "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/126.0.0.0 Safari/537.36",
      ];

  let rawHtml = "";
  let finalUrl = normalizedUrl;
  let isBotBlocked = false;
  let frameBlocked = false;
  let frameBlockReason: string | undefined;

  const uaDeadline = Date.now() + 6000; // évite de dépasser la limite d'une fonction Vercel
  for (const ua of userAgents) {
    if (Date.now() > uaDeadline) break;
    try {
      const controller = new AbortController();
      const timeoutId = setTimeout(() => controller.abort(), 2500);

      const resp = await fetch(normalizedUrl, {
        signal: controller.signal,
        headers: {
          "User-Agent": ua,
          "Accept": "text/html,application/xhtml+xml,application/xml;q=0.9,image/avif,image/webp,*/*;q=0.8",
          "Accept-Language": "fr-FR,fr;q=0.9,en-US;q=0.8,en;q=0.7",
          "Cache-Control": "no-cache",
          "Sec-Fetch-Dest": "document",
          "Sec-Fetch-Mode": "navigate",
        },
      });
      clearTimeout(timeoutId);

      const frameCheck = detectFrameBlocking(resp.headers, parsedUrl.hostname.replace(/^www\./, ""));
      if (frameCheck.frameBlocked) {
        frameBlocked = true;
        frameBlockReason = frameCheck.frameBlockReason;
      }

      if (resp.ok) {
        const text = await resp.text();
        finalUrl = resp.url || normalizedUrl;
        if (text && text.length > 200) {
          rawHtml = text;
          // Extract <title> or og:title quickly to detect login/bot challenge pages
          const quickTitle =
            text.match(/property=["']og:title["'][^>]+content=["']([^"']+)["']/i)?.[1] ||
            text.match(/<title[^>]*>([^<]+)<\/title>/i)?.[1] ||
            "";
          const decodedQuickTitle = decodeHtmlEntities(quickTitle);
          const blockedChallenge =
            (decodedQuickTitle && isBlockedSocialTitle(decodedQuickTitle)) ||
            (isSocial && !decodedQuickTitle) ||
            /just a moment\.\.\.|attention required!|access denied|datadome|cf-browser-verification/i.test(
              text.slice(0, 4000)
            );
          if (!blockedChallenge) {
            isBotBlocked = false;
            break;
          }
          isBotBlocked = true;
        }
      } else if (
        resp.status === 401 ||
        resp.status === 403 ||
        resp.status === 404 ||
        resp.status === 429 ||
        resp.status === 503
      ) {
        // Bloqué avec ce User-Agent : on essaie le suivant (bots d'aperçu autorisés par beaucoup de sites)
        isBotBlocked = true;
      }
    } catch {
      // Continue to next UA fallback
    }
  }

  // Fallback: For Instagram, try embed/captioned endpoint when main page is blocked or missing metadata
  let igEmbedData: { title?: string; description?: string; imageUrl?: string; author?: string } = {};
  if (source === "instagram" && (!rawHtml || isBotBlocked)) {
    igEmbedData = await fetchInstagramEmbedMetadata(parsedUrl);
  }

  // Fallback: If Meta returned a strict login wall or blocked page, try noembed oEmbed API
  let oembedData: { title?: string; author_name?: string; provider_name?: string; thumbnail_url?: string } | null = null;
  if (isSocial && (!rawHtml || isBotBlocked) && !igEmbedData.imageUrl) {
    try {
      const oembedUrl = `https://noembed.com/embed?url=${encodeURIComponent(normalizedUrl)}`;
      const controller = new AbortController();
      const timeoutId = setTimeout(() => controller.abort(), 3000);
      const oembedResp = await fetch(oembedUrl, { signal: controller.signal });
      clearTimeout(timeoutId);
      if (oembedResp.ok) {
        const json = await oembedResp.json();
        if (json && (json.title || json.author_name || json.thumbnail_url)) {
          oembedData = json;
        }
      }
    } catch {
      // ignore oembed failure
    }
  }

  // Fallback : page bloquée ou vide -> Microlink + Jina Reader en parallèle
  let microlinkData: { title?: string; description?: string; imageUrl?: string; author?: string; siteName?: string; screenshotUrl?: string } = {};
  let microlinkAttempted = false;
  let jinaData: { title?: string; description?: string; content?: string; imageUrl?: string } = {};
  let jinaAttempted = false;
  if (!rawHtml || isBotBlocked) {
    jinaAttempted = true;
    microlinkAttempted = true;
    const [ml, jn] = await Promise.all([
      fetchMicrolinkMetadata(normalizedUrl),
      fetchJinaReaderMetadata(normalizedUrl),
    ]);
    microlinkData = ml;
    jinaData = jn;
  }

  // Load DOM using Cheerio
  const $ = cheerio.load(rawHtml || "<html><head></head><body></body></html>");

  // 1. Title Extraction via Cheerio
  let extractedTitle =
    $('meta[property="og:title"]').attr("content") ||
    $('meta[name="twitter:title"]').attr("content") ||
    $('meta[name="title"]').attr("content") ||
    $("title").first().text() ||
    $("h1").first().text() ||
    "";

  // 2. Description Extraction via Cheerio
  let extractedDesc =
    $('meta[property="og:description"]').attr("content") ||
    $('meta[name="twitter:description"]').attr("content") ||
    $('meta[name="description"]').attr("content") ||
    $('meta[itemprop="description"]').attr("content") ||
    "";

  // 3. Image Extraction via Cheerio (never treat generic icons / rsrc.php as primary post images)
  let extractedImage =
    $('meta[property="og:image"]').attr("content") ||
    $('meta[property="og:image:secure_url"]').attr("content") ||
    $('meta[name="twitter:image"]').attr("content") ||
    $('meta[name="twitter:image:src"]').attr("content") ||
    $('link[rel="image_src"]').attr("href") ||
    "";

  if (extractedImage && isGenericIconUrl(extractedImage)) {
    extractedImage = "";
  }

  const fallbackIconImage = !isSocial ? $('link[rel="apple-touch-icon"]').attr("href") || "" : "";

  // 4. Author & Site Name
  let extractedAuthor =
    $('meta[name="author"]').attr("content") ||
    $('meta[property="article:author"]').attr("content") ||
    $('meta[name="twitter:creator"]').attr("content") ||
    "";

  let extractedSiteName =
    $('meta[property="og:site_name"]').attr("content") ||
    $('meta[name="application-name"]').attr("content") ||
    "";

  // 4b. Keywords & Section hints
  const sectionHint =
    $('meta[property="article:section"]').attr("content") ||
    $('meta[name="category"]').attr("content") ||
    "";

  const extractedKeywords: string[] = [];
  const metaKeywords = $('meta[name="keywords"]').attr("content");
  if (metaKeywords) {
    metaKeywords.split(",").forEach((k) => {
      const clean = k.trim().toLowerCase();
      if (clean && clean.length > 1 && clean.length < 40) extractedKeywords.push(clean);
    });
  }
  $('meta[property="article:tag"]').each((_, elem) => {
    const tag = $(elem).attr("content")?.trim().toLowerCase();
    if (tag && tag.length > 1 && tag.length < 40 && !extractedKeywords.includes(tag)) {
      extractedKeywords.push(tag);
    }
  });

  // 5. Canonical URL
  const canonicalUrl =
    $('link[rel="canonical"]').attr("href") ||
    $('meta[property="og:url"]').attr("content") ||
    finalUrl;

  // 6. JSON-LD Structured Data Parsing
  let parsedJsonLd: any = null;
  $('script[type="application/ld+json"]').each((_, elem) => {
    try {
      const content = $(elem).html();
      if (!content) return;
      const parsed = JSON.parse(content.trim());

      const handleSchema = (obj: any) => {
        if (!obj || typeof obj !== "object") return;
        parsedJsonLd = obj;

        if ((!extractedTitle || isBlockedSocialTitle(extractedTitle)) && (obj.headline || obj.name || obj.caption)) {
          extractedTitle = obj.headline || obj.name || obj.caption;
        }
        if (!extractedDesc && (obj.description || obj.articleBody || obj.text)) {
          extractedDesc = obj.description || obj.articleBody || obj.text;
        }
        if (!extractedImage && obj.image) {
          let candidate = "";
          if (typeof obj.image === "string") candidate = obj.image;
          else if (Array.isArray(obj.image) && obj.image[0]) {
            candidate = typeof obj.image[0] === "string" ? obj.image[0] : obj.image[0].url;
          } else if (obj.image.url) candidate = obj.image.url;
          if (candidate && !isGenericIconUrl(candidate)) {
            extractedImage = candidate;
          }
        }
        if (!extractedAuthor && obj.author) {
          if (typeof obj.author === "string") extractedAuthor = obj.author;
          else if (Array.isArray(obj.author) && obj.author[0]?.name) extractedAuthor = obj.author[0].name;
          else if (obj.author.name) extractedAuthor = obj.author.name;
        }
      };

      if (Array.isArray(parsed)) {
        parsed.forEach(handleSchema);
      } else if (parsed["@graph"] && Array.isArray(parsed["@graph"])) {
        parsed["@graph"].forEach(handleSchema);
      } else {
        handleSchema(parsed);
      }
    } catch {
      // ignore json parse error in script tag
    }
  });

  // 7. Specialized Dynamic Instagram Script Payload Search
  if (source === "instagram") {
    const instaParsed = parseInstagramTitle(extractedTitle);
    if (instaParsed.author && !extractedAuthor) {
      extractedAuthor = instaParsed.author;
    }
    if (instaParsed.caption && (!extractedDesc || isBlockedSocialTitle(extractedDesc))) {
      extractedDesc = instaParsed.caption;
    }

    $("script").each((_, elem) => {
      const text = $(elem).html() || "";
      if (
        text.includes("edge_media_to_caption") ||
        text.includes("shortcode_media") ||
        text.includes("display_url") ||
        text.includes("thumbnail_src")
      ) {
        try {
          const captionMatch = text.match(
            /"edge_media_to_caption":\s*\{\s*"edges":\s*\[\s*\{\s*"node":\s*\{\s*"text":\s*"([^"]+)"/
          );
          if (captionMatch && captionMatch[1]) {
            const rawCap = JSON.parse(`"${captionMatch[1]}"`);
            if (rawCap && !extractedDesc) {
              extractedDesc = rawCap;
            }
          }

          const userMatch = text.match(/"owner":\s*\{[^}]*"full_name":\s*"([^"]+)"/);
          if (userMatch && userMatch[1] && !extractedAuthor) {
            extractedAuthor = JSON.parse(`"${userMatch[1]}"`);
          }

          const imgMatch =
            text.match(/"display_url":\s*"([^"]+)"/) ||
            text.match(/"thumbnail_src":\s*"([^"]+)"/);
          if (imgMatch && imgMatch[1] && !extractedImage) {
            const candidateImg = JSON.parse(`"${imgMatch[1]}"`);
            if (candidateImg && !isGenericIconUrl(candidateImg)) {
              extractedImage = candidateImg;
            }
          }
        } catch {
          // ignore extraction error
        }
      }
    });
  }

  // 8. Specialized Dynamic Facebook Script Payload Search
  if (source === "facebook") {
    $("script").each((_, elem) => {
      const text = $(elem).html() || "";
      if (text.includes("ScheduledServerJS") || text.includes("message") || text.includes("creation_story")) {
        try {
          const msgMatch = text.match(/"message":\s*\{\s*"text":\s*"([^"]{15,500})"/);
          if (msgMatch && msgMatch[1] && (!extractedDesc || isBlockedSocialTitle(extractedDesc))) {
            extractedDesc = JSON.parse(`"${msgMatch[1]}"`);
          }

          const vidMatch = text.match(/"video":\s*\{[^}]*"title":\s*"([^"]{10,200})"/);
          if (vidMatch && vidMatch[1] && (!extractedTitle || isBlockedSocialTitle(extractedTitle))) {
            extractedTitle = JSON.parse(`"${vidMatch[1]}"`);
          }
        } catch {
          // ignore extraction error
        }
      }
    });
  }

  // 9. Integrate Instagram embed & oEmbed fallbacks
  if (igEmbedData) {
    if ((!extractedTitle || isBlockedSocialTitle(extractedTitle)) && igEmbedData.title) {
      extractedTitle = igEmbedData.title;
    }
    if ((!extractedDesc || isBlockedSocialTitle(extractedDesc)) && igEmbedData.description) {
      extractedDesc = igEmbedData.description;
    }
    if (!extractedAuthor && igEmbedData.author) {
      extractedAuthor = igEmbedData.author;
    }
    if (!extractedImage && igEmbedData.imageUrl && !isGenericIconUrl(igEmbedData.imageUrl)) {
      extractedImage = igEmbedData.imageUrl;
    }
  }

  if (oembedData) {
    if ((!extractedTitle || isBlockedSocialTitle(extractedTitle)) && oembedData.title) {
      extractedTitle = oembedData.title;
    }
    if (!extractedAuthor && oembedData.author_name) {
      extractedAuthor = oembedData.author_name;
    }
    if (!extractedImage && oembedData.thumbnail_url && !isGenericIconUrl(oembedData.thumbnail_url)) {
      extractedImage = oembedData.thumbnail_url;
    }
  }

  // Page accessible mais sans image exploitable : on demande quand même Microlink (image + capture d'écran)
  if (!extractedImage && !microlinkAttempted && !isSocial) {
    microlinkAttempted = true;
    microlinkData = await fetchMicrolinkMetadata(normalizedUrl);
  }

  if ((!extractedTitle || isBlockedSocialTitle(extractedTitle)) && microlinkData.title) {
    extractedTitle = microlinkData.title;
  }
  if ((!extractedDesc || isBlockedSocialTitle(extractedDesc)) && microlinkData.description) {
    extractedDesc = microlinkData.description;
  }
  if (!extractedAuthor && microlinkData.author) {
    extractedAuthor = microlinkData.author;
  }
  if (!extractedSiteName && microlinkData.siteName) {
    extractedSiteName = microlinkData.siteName;
  }
  if (!extractedImage && microlinkData.imageUrl) {
    extractedImage = microlinkData.imageUrl;
  }

  if (!extractedImage && microlinkData.screenshotUrl && !isSocial) {
    extractedImage = microlinkData.screenshotUrl;
  }

  if (!extractedImage && fallbackIconImage) {
    extractedImage = fallbackIconImage;
  }

  // 10. Extract Clean Main Article Text (preserving line breaks between blocks)
  $(
    "script, style, nav, footer, header, noscript, svg, iframe, button, form, [role='dialog'], [aria-hidden='true']"
  ).remove();

  // Add newlines before/after block elements so adjacent headings/prices/labels don't mash together
  $("p, h1, h2, h3, h4, h5, h6, li, blockquote, br, tr, article, section").each((_, el) => {
    $(el).append("\n");
  });

  let articleText = "";
  const contentSelectors = [
    "article",
    "main",
    "[role='main']",
    ".post-content",
    ".entry-content",
    ".article-body",
    ".story-content",
    "blockquote",
  ];

  for (const selector of contentSelectors) {
    const el = $(selector);
    if (el.length > 0) {
      const text = el
        .text()
        .replace(/[ \t]+/g, " ")
        .replace(/\n\s*\n+/g, "\n")
        .trim();
      if (text.length > 80) {
        articleText = text;
        break;
      }
    }
  }

  if (!articleText) {
    const paragraphs: string[] = [];
    $("p, h2, h3, li").each((_, elem) => {
      const pText = $(elem).text().replace(/\s+/g, " ").trim();
      if (pText.length > 30) {
        paragraphs.push(pText);
      }
    });
    if (paragraphs.length > 0) {
      articleText = paragraphs.slice(0, 20).join("\n");
    } else {
      articleText = $("body")
        .text()
        .replace(/[ \t]+/g, " ")
        .replace(/\n\s*\n+/g, "\n")
        .trim();
    }
  }

  articleText = decodeHtmlEntities(articleText).slice(0, 3000);

  // If articleText is empty/very short or noisy on a non-social SPA/e-commerce page, try Jina Reader
  if (!jinaAttempted && articleText.length < 180) {
    jinaData = await fetchJinaReaderMetadata(normalizedUrl);
  }

  if ((!extractedTitle || isBlockedSocialTitle(extractedTitle)) && jinaData.title) {
    extractedTitle = jinaData.title;
  }
  if ((!extractedDesc || isBlockedSocialTitle(extractedDesc)) && jinaData.description) {
    extractedDesc = jinaData.description;
  }
  if (!extractedImage && jinaData.imageUrl) {
    extractedImage = jinaData.imageUrl;
  }
  if (jinaData.content && (articleText.length < 180 || isBlockedSocialTitle(articleText))) {
    articleText = jinaData.content;
  }

  // Clean titles & descriptions
  let cleanTitle = cleanSocialMediaNoise(extractedTitle);
  let cleanDesc = cleanSocialMediaNoise(extractedDesc);

  if (isBlockedSocialTitle(cleanTitle)) cleanTitle = "";
  if (isBlockedSocialTitle(cleanDesc)) cleanDesc = "";
  if ((isSocial || isBotBlocked) && isBlockedSocialTitle(articleText)) articleText = "";

  // Resolve relative image URLs
  if (extractedImage && !extractedImage.startsWith("http://") && !extractedImage.startsWith("https://")) {
    try {
      extractedImage = new URL(extractedImage, normalizedUrl).toString();
    } catch {
      // keep
    }
  }

  // Build clean summary
  let summary = cleanDesc;
  if (!summary && cleanTitle) {
    summary = `${cleanTitle}${extractedAuthor ? ` par ${extractedAuthor}` : ""}. Contenu sauvegardé depuis ${parsedUrl.hostname}.`;
  }

  return {
    title: cleanTitle,
    description: cleanDesc,
    summary,
    imageUrl: extractedImage.trim(),
    author: extractedAuthor ? decodeHtmlEntities(extractedAuthor) : undefined,
    siteName: extractedSiteName ? decodeHtmlEntities(extractedSiteName) : undefined,
    articleText,
    source,
    canonicalUrl,
    keywords: extractedKeywords.slice(0, 10),
    sectionHint: sectionHint ? decodeHtmlEntities(sectionHint) : undefined,
    urlHints,
    searchQueryHint,
    isBotBlocked,
    frameBlocked,
    frameBlockReason,
    rawJsonLd: parsedJsonLd,
    screenshotUrl: microlinkData.screenshotUrl,
  };
}