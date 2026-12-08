import express from "express";
import path from "path";
import { GoogleGenAI, Type } from "@google/genai";
import "dotenv/config";
import { scrapeUrlWithCheerio, ScrapedMetadata, isGenericIconUrl } from "./src/server/scraper.js";

const app = express();
const PORT = 3000;

app.use(express.json({ limit: "10mb" }));

// Enable CORS for Chrome Extension and cross-origin requests
app.use((req, res, next) => {
  res.header("Access-Control-Allow-Origin", "*");
  res.header("Access-Control-Allow-Methods", "GET, POST, PUT, DELETE, PATCH, OPTIONS");
  res.header("Access-Control-Allow-Headers", "Origin, X-Requested-With, Content-Type, Accept, Authorization");
  if (req.method === "OPTIONS") {
    return res.sendStatus(200);
  }
  next();
});

// Extension ping endpoint to verify connectivity
app.get("/api/extension/ping", (_req, res) => {
  res.json({ ok: true, version: "1.0.0", message: "Bookmark Manager IA Extension API opérationnelle" });
});

// Lightweight health check for Vercel & uptime monitoring
app.get("/api/health", (_req, res) => {
  res.json({
    ok: true,
    status: "ok",
    runtime: process.env.VERCEL ? "vercel" : "node",
    aiConfigured: Boolean(process.env.GEMINI_API_KEY?.trim()),
    timestamp: new Date().toISOString(),
  });
});

// Structured error class for upstream Gemini API errors
class GeminiUpstreamError extends Error {
  status: number;
  code: string;

  constructor(status: number, code: string, message: string) {
    super(message);
    this.name = "GeminiUpstreamError";
    this.status = status;
    this.code = code;
  }
}

function classifyGeminiError(err: any): GeminiUpstreamError {
  if (err instanceof GeminiUpstreamError) {
    return err;
  }

  let rawMsg = String(err?.message || err?.error?.message || "").trim();
  let parsedStatus = Number(err?.status || err?.statusCode || err?.error?.code || err?.code || 0);
  let parsedCodeStr = String(err?.error?.status || err?.code || "").toUpperCase();

  // @google/genai often serializes the upstream JSON error inside err.message
  if (rawMsg.startsWith("{")) {
    try {
      const parsed = JSON.parse(rawMsg);
      const inner = parsed?.error || parsed;
      if (inner?.message) rawMsg = String(inner.message);
      if (inner?.code && !parsedStatus) parsedStatus = Number(inner.code) || 0;
      if (inner?.status) parsedCodeStr = String(inner.status).toUpperCase();
    } catch {
      // keep rawMsg as is
    }
  }

  const lower = rawMsg.toLowerCase();

  if (
    parsedStatus === 403 ||
    parsedCodeStr === "PERMISSION_DENIED" ||
    lower.includes("permission_denied") ||
    lower.includes("reported as leaked") ||
    lower.includes("403")
  ) {
    return new GeminiUpstreamError(
      403,
      "PERMISSION_DENIED",
      "La clé API Gemini configurée côté serveur a été refusée ou signalée comme invalide (403 PERMISSION_DENIED). Veuillez vérifier ou sélectionner une autre clé API dans le panneau Settings > Secrets."
    );
  }

  if (
    (parsedStatus === 400 &&
      (lower.includes("api_key_invalid") || lower.includes("api key not valid"))) ||
    lower.includes("api_key_invalid") ||
    lower.includes("api key not valid")
  ) {
    return new GeminiUpstreamError(
      400,
      "API_KEY_INVALID",
      "La clé API Gemini configurée côté serveur est invalide (400 API_KEY_INVALID). Veuillez la vérifier dans le panneau Settings > Secrets."
    );
  }

  if (
    parsedStatus === 429 ||
    parsedCodeStr === "RESOURCE_EXHAUSTED" ||
    lower.includes("resource_exhausted") ||
    lower.includes("quota") ||
    lower.includes("429")
  ) {
    return new GeminiUpstreamError(
      429,
      "RESOURCE_EXHAUSTED",
      "Quota de l'API Gemini dépassé (429 RESOURCE_EXHAUSTED). Réessayez dans un instant ou vérifiez votre clé dans Settings > Secrets."
    );
  }

  if (
    parsedStatus === 404 ||
    parsedCodeStr === "NOT_FOUND" ||
    lower.includes("not_found") ||
    lower.includes("no longer available")
  ) {
    return new GeminiUpstreamError(
      404,
      "NOT_FOUND",
      `Modèle Gemini introuvable ou indisponible (${rawMsg || "NOT_FOUND"}).`
    );
  }

  if (
    parsedStatus === 500 ||
    parsedStatus === 502 ||
    parsedStatus === 503 ||
    parsedStatus === 504 ||
    parsedCodeStr === "INTERNAL" ||
    parsedCodeStr === "UNAVAILABLE" ||
    parsedCodeStr === "DEADLINE_EXCEEDED"
  ) {
    return new GeminiUpstreamError(
      502,
      parsedCodeStr || "UPSTREAM_ERROR",
      rawMsg
        ? `Le service Gemini est temporairement indisponible (${rawMsg}). Réessayez dans un instant ou utilisez « Ajouter quand même (sans IA) ».`
        : "Le service Gemini a rencontré une erreur interne temporaire. Réessayez dans un instant ou utilisez « Ajouter quand même (sans IA) »."
    );
  }

  return new GeminiUpstreamError(
    parsedStatus >= 400 && parsedStatus < 600 ? parsedStatus : 502,
    parsedCodeStr || "UPSTREAM_ERROR",
    rawMsg || "Erreur lors de la communication avec l'API Gemini."
  );
}

function isRetryableError(err: any): boolean {
  const classified = classifyGeminiError(err);
  if (
    classified.status === 400 ||
    classified.status === 401 ||
    classified.status === 403 ||
    classified.status === 404
  ) {
    return false;
  }
  const msg = String(err?.message || "").toLowerCase();
  return (
    classified.status === 429 ||
    classified.status === 500 ||
    classified.status === 503 ||
    msg.includes("fetch failed") ||
    msg.includes("econnreset") ||
    msg.includes("etimedout")
  );
}

async function withExponentialBackoff<T>(fn: () => Promise<T>, maxRetries = 2): Promise<T> {
  let attempt = 0;
  while (true) {
    try {
      return await fn();
    } catch (err: any) {
      if (attempt >= maxRetries || !isRetryableError(err)) {
        throw classifyGeminiError(err);
      }
      const delayMs = 900 * Math.pow(2, attempt);
      await new Promise((resolve) => setTimeout(resolve, delayMs));
      attempt++;
    }
  }
}

// Lazy Google Gen AI client helper
function getGeminiClient() {
  const apiKey = process.env.GEMINI_API_KEY;
  if (!apiKey || !apiKey.trim()) {
    throw new GeminiUpstreamError(
      503,
      "MISSING_API_KEY",
      "La variable d'environnement GEMINI_API_KEY est manquante. Veuillez configurer votre clé API dans le panneau Settings > Secrets."
    );
  }
  return new GoogleGenAI({
    apiKey: apiKey.trim(),
    httpOptions: {
      headers: {
        "User-Agent": "aistudio-build",
      },
    },
  });
}

// Active Gemini models from @google/genai guidance
const GEMINI_MODEL = "gemini-4-hydrogen";
const EMBEDDING_MODEL = "gemini-embedding-2";

async function callGeminiGenerateContent(ai: GoogleGenAI, params: { contents: any; config?: any }) {
  return await withExponentialBackoff(() =>
    ai.models.generateContent({
      model: GEMINI_MODEL,
      contents: params.contents,
      config: params.config,
    })
  );
}

// Embedding extractor using gemini-embedding-2 (with graceful fallback only on non-auth/non-quota errors)
async function getEmbeddingVector(ai: GoogleGenAI, text: string): Promise<number[]> {
  if (!text || !text.trim()) return [];

  try {
    const embedResp = await withExponentialBackoff(() =>
      ai.models.embedContent({
        model: EMBEDDING_MODEL,
        contents: text,
      })
    );

    const firstValues =
      (embedResp as any).embedding?.values ||
      (embedResp.embeddings && embedResp.embeddings[0]?.values);

    if (Array.isArray(firstValues) && firstValues.length > 0) {
      return firstValues;
    }
    return generateFallbackEmbedding(text);
  } catch (err: any) {
    const classified = classifyGeminiError(err);
    if (
      classified.code === "PERMISSION_DENIED" ||
      classified.code === "API_KEY_INVALID" ||
      classified.code === "MISSING_API_KEY" ||
      classified.code === "RESOURCE_EXHAUSTED" ||
      classified.code === "NOT_FOUND"
    ) {
      throw classified;
    }
    console.warn("Embedding fallback applied after transient upstream error:", classified.message);
    return generateFallbackEmbedding(text);
  }
}

// Helper to determine source name from URL
function detectSource(urlStr: string): string {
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

// 768-dimensional fallback embedding generator (ensures vector search works even during API limits or key renewals)
function generateFallbackEmbedding(text: string): number[] {
  const dims = 768;
  const vector = new Array(dims).fill(0);
  if (!text) return vector;

  const clean = text.toLowerCase().replace(/[^\w\s\u00C0-\u017F]/g, " ");
  const tokens = clean.split(/\s+/).filter((t) => t.length > 2);

  // Hash each token and 3-char shingles into the 768-dim space
  for (const token of tokens) {
    let hash = 2166136261;
    for (let i = 0; i < token.length; i++) {
      hash ^= token.charCodeAt(i);
      hash = Math.imul(hash, 16777619);
    }
    const idx = Math.abs(hash) % dims;
    vector[idx] += 1.0;

    // Shingles
    if (token.length >= 3) {
      for (let i = 0; i <= token.length - 3; i++) {
        const shingle = token.substring(i, i + 3);
        let sHash = 2166136261;
        for (let j = 0; j < 3; j++) {
          sHash ^= shingle.charCodeAt(j);
          sHash = Math.imul(sHash, 16777619);
        }
        const sIdx = Math.abs(sHash) % dims;
        vector[sIdx] += 0.5;
      }
    }
  }

  // L2 normalize
  let norm = 0;
  for (let i = 0; i < dims; i++) {
    norm += vector[i] * vector[i];
  }
  if (norm > 0) {
    const sqrtNorm = Math.sqrt(norm);
    for (let i = 0; i < dims; i++) {
      vector[i] = vector[i] / sqrtNorm;
    }
  }

  return vector;
}

const BANNED_GENERIC_TAGS = new Set([
  "veille",
  "ressource",
  "ressources",
  "web",
  "lien",
  "liens",
  "article",
  "articles",
  "site",
  "internet",
  "contenu",
  "info",
  "infos",
  "page",
  "post",
  "publication",
  "favori",
  "favoris",
  "bookmark",
  "bookmarks",
  "general",
  "général",
  "divers",
  "autre",
  "autres",
  "news",
]);

function sanitizeTags(
  rawTags: unknown[],
  fallbackPool: string[] = [],
  categoryName?: string
): string[] {
  const cleaned: string[] = [];
  const seen = new Set<string>();

  const pushTag = (raw: unknown) => {
    const val = String(raw || "")
      .toLowerCase()
      .replace(/^#+/, "")
      .replace(/[^\w\s\u00C0-\u017F-]/g, " ")
      .replace(/\s+/g, "-")
      .replace(/^-+|-+$/g, "")
      .trim();

    if (!val || val.length < 2 || val.length > 32) return;
    if (BANNED_GENERIC_TAGS.has(val)) return;
    if (/^\d+$/.test(val)) return;
    if (!seen.has(val)) {
      seen.add(val);
      cleaned.push(val);
    }
  };

  for (const t of rawTags) {
    pushTag(t);
    if (cleaned.length >= 5) break;
  }

  // Fill up to 3 specific tags from scraped keywords / URL hints / category words if needed
  if (cleaned.length < 3) {
    for (const candidate of fallbackPool) {
      pushTag(candidate);
      if (cleaned.length >= 4) break;
    }
  }

  if (cleaned.length === 0 && categoryName) {
    categoryName
      .split(/[\s&/]+/)
      .filter((w) => w.length > 2)
      .forEach(pushTag);
  }

  return cleaned.slice(0, 5);
}

function normalizeCategoryName(rawCategory: string | undefined | null, fallback = "Actualités"): string {
  const trimmed = String(rawCategory || "").replace(/\s+/g, " ").trim();
  if (!trimmed) return fallback;
  const lower = trimmed.toLowerCase();
  if (
    lower === "veille & ressources" ||
    lower === "veille et ressources" ||
    lower === "général" ||
    lower === "general" ||
    lower === "divers" ||
    lower === "autre" ||
    lower === "autres"
  ) {
    return fallback !== "Veille & Ressources" ? fallback : trimmed;
  }
  return trimmed.charAt(0).toUpperCase() + trimmed.slice(1);
}

// Broad domain-aware categorization fallback + concrete hint tags
function heuristicCategorize(
  title: string,
  desc: string,
  url: string,
  extraHints: string[] = []
) {
  const full = `${title} ${desc} ${url} ${extraHints.join(" ")}`.toLowerCase();

  let domainHint = "";
  try {
    domainHint = new URL(url).hostname.replace(/^www\./, "").split(".")[0] || "";
  } catch {
    // ignore
  }

  const candidatePool = [...extraHints, domainHint].filter(Boolean);

  if (/\b(f1|formule 1|formula 1|formula1|verstappen|leclerc|hamilton|ferrari|red bull|mclaren|mercedes f1|grand prix|fia|pit stop|paddock|motogp|motorsport)\b/i.test(full)) {
    return {
      category: "Formule 1",
      tags: sanitizeTags(["formule-1", "motorsport", "grand-prix"], candidatePool),
    };
  }
  if (/\b(sport|football|soccer|tennis|nba|basket|rugby|cyclisme|tour de france|marathon|olymp|athlete|ligue 1|champions league)\b/i.test(full)) {
    return {
      category: "Sport",
      tags: sanitizeTags(["sport", "compétition"], candidatePool),
    };
  }
  if (/\b(auto|voiture|automobile|electrique|tesla|porsche|bmw|moteur|essai auto|suv)\b/i.test(full)) {
    return {
      category: "Automobile",
      tags: sanitizeTags(["automobile", "véhicule"], candidatePool),
    };
  }
  if (/\b(cinema|cinéma|film|films|série|séries|netflix|disney|acteur|bande-annonce|trailer|imdb|allocine)\b/i.test(full)) {
    return {
      category: "Cinéma & Séries",
      tags: sanitizeTags(["cinéma", "séries"], candidatePool),
    };
  }
  if (/\b(musique|music|spotify|album|concert|chanson|dj|synth|guitare|playlist)\b/i.test(full)) {
    return {
      category: "Musique",
      tags: sanitizeTags(["musique", "audio"], candidatePool),
    };
  }
  if (/\b(cuisine|recette|recettes|gastronomie|chef|patisserie|pâtisserie|restaurant|ingrédient|cuisson)\b/i.test(full)) {
    return {
      category: "Cuisine",
      tags: sanitizeTags(["cuisine", "recette"], candidatePool),
    };
  }
  if (/\b(jeu vidéo|jeux vidéo|gaming|playstation|xbox|nintendo|steam|esport|rpg|fps)\b/i.test(full)) {
    return {
      category: "Gaming",
      tags: sanitizeTags(["gaming", "jeux-vidéo"], candidatePool),
    };
  }
  if (/\b(voyage|travel|hôtel|vol|itinéraire|tourisme|roadtrip|vacances|destination)\b/i.test(full)) {
    return {
      category: "Voyage",
      tags: sanitizeTags(["voyage", "destination"], candidatePool),
    };
  }
  if (/\b(santé|médecine|nutrition|fitness|sommeil|bien-être|musculation|yoga)\b/i.test(full)) {
    return {
      category: "Santé & Bien-être",
      tags: sanitizeTags(["santé", "bien-être"], candidatePool),
    };
  }
  if (/\b(css|design|ux|ui|figma|tailwind|palette|icon|font|typography)\b/i.test(full)) {
    return {
      category: "Design & UX",
      tags: sanitizeTags(["design", "ux", "ui"], candidatePool),
    };
  }
  if (/\b(ai|ia|intelligence|gemini|gpt|llm|machine learning|deep learning|neural|vision|embedding)\b/i.test(full)) {
    return {
      category: "IA & Data",
      tags: sanitizeTags(["ia", "llm", "gemini"], candidatePool),
    };
  }
  if (/\b(kvm|usb-c|usb4|thunderbolt|displayport|hdmi|dock|docking|switch|monitor|moniteur|ecran|écran|startech|aten|delmark|hardware|clavier|souris|ssd|nvme)\b/i.test(full)) {
    return {
      category: "Hardware & Tech",
      tags: sanitizeTags(["hardware", "périphérique"], candidatePool),
    };
  }
  if (/\b(code|github|react|next|nextjs|dev|developer|typescript|javascript|api|backend|frontend|node|python|golang|rust|docker)\b/i.test(full)) {
    return {
      category: "Tech & Dév",
      tags: sanitizeTags(["développement", "programmation"], candidatePool),
    };
  }
  if (/\b(productiv|notion|task|todo|tool|workflow|automat|organisation|outil)\b/i.test(full)) {
    return {
      category: "Productivité & Outils",
      tags: sanitizeTags(["productivité", "workflow"], candidatePool),
    };
  }
  if (/\b(business|startup|finance|saas|pricing|croissance|investissement|bourse|crypto|économie)\b/i.test(full)) {
    return {
      category: "Business & Finance",
      tags: sanitizeTags(["business", "économie"], candidatePool),
    };
  }
  if (/\b(science|physique|astronomie|espace|nasa|biologie|histoire|éducation|cours|université|recherche)\b/i.test(full)) {
    return {
      category: "Sciences & Éducation",
      tags: sanitizeTags(["sciences", "culture"], candidatePool),
    };
  }

  // Dynamic fallback tags from actual title/URL keywords rather than ["veille", "ressources", "web"]
  const titleWords = `${title} ${desc}`
    .toLowerCase()
    .replace(/[^\w\s\u00C0-\u017F]/g, " ")
    .split(/\s+/)
    .filter((w) => w.length >= 4 && !BANNED_GENERIC_TAGS.has(w) && !["pour", "avec", "dans", "cette", "sur", "plus", "vous", "nous", "comment", "tout"].includes(w));

  return {
    category: "Actualités & Découvertes",
    tags: sanitizeTags(candidatePool, titleWords, "Actualités"),
  };
}
// Robust HTML entity decoder handling hex (&#x...;), decimal (&#...;), and named entities
function decodeHtmlEntities(s: string): string {
  if (!s) return "";
  let res = s;
  // Replace hex entities &#x...; (case-insensitive)
  res = res.replace(/&#x([0-9a-fA-F]+);/gi, (_, hex) => {
    try {
      const code = parseInt(hex, 16);
      return String.fromCodePoint(code);
    } catch {
      return "";
    }
  });
  // Replace decimal entities &#...;
  res = res.replace(/&#([0-9]+);/g, (_, dec) => {
    try {
      const code = parseInt(dec, 10);
      return String.fromCodePoint(code);
    } catch {
      return "";
    }
  });
  // Replace common named entities
  const map: Record<string, string> = {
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
  res = res.replace(/&[a-zA-Z0-9]+;/g, (match) => map[match.toLowerCase()] ?? match);
  // Non-breaking and zero-width spaces
  res = res.replace(/[\u00A0\u200B-\u200D\uFEFF]/g, " ");
  return res.replace(/\s+/g, " ").trim();
}

// Cleans social media metrics, emoji clutter and boilerplate from scraped text
function cleanSocialMediaNoise(text: string): string {
  if (!text) return "";
  let clean = decodeHtmlEntities(text);

  // 1. Remove leading social metric patterns like:
  // "728 K vues · 13 K réactions | "
  // "1,2 M vues · 45 K j'aime | "
  // "500K views • 12K likes | "
  // "12 000 vues | "
  clean = clean.replace(
    /^[\s\d,.]+[KMkmb]?\s*(vues|views|réactions|reactions|j'aime|likes|abonnés|followers|partages|shares)[^|•·\n\r]*[|•·\-]\s*/gi,
    ""
  );

  // 2. Remove metric patterns anywhere at the start before a separator
  clean = clean.replace(
    /^[^|•·\n\r]*\b(vues|views|réactions|reactions|likes)\b[^|•·\n\r]*[|•·\-]\s*/gi,
    ""
  );

  // 3. Remove leading decorative emojis often used as bullet points (e.g. 🤫, 📌, 🔥, 👉)
  clean = clean.replace(/^[\p{Emoji_Presentation}\p{Extended_Pictographic}\s|•·\-]+/u, "");

  // 4. Remove trailing site identifiers: "| Facebook", "- YouTube", "• Instagram", "| TikTok"
  clean = clean.replace(
    /\s*[|•·\-]\s*(Facebook|Instagram|YouTube|Twitter|X|LinkedIn|TikTok|Reddit|Medium|Substack)\b/gi,
    ""
  );

  // 5. Remove trailing hashtags (#chatgpt #ia #prompt...)
  clean = clean.replace(/(\s*#[a-zA-Z0-9_\u00C0-\u017F]+)+$/g, "");

  return clean.replace(/\s+/g, " ").trim();
}

// Checks if scraped text is a generic Facebook / Instagram login wall or blocked placeholder
function isBlockedSocialTitle(text: string): boolean {
  if (!text) return true;
  const lower = text.toLowerCase().trim();
  return (
    lower === "facebook" ||
    lower === "instagram" ||
    lower === "meta" ||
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
    lower.includes("contenu indisponible")
  );
}

// Strips noisy tracking query parameters before sending a URL to Gemini / search grounding
function cleanUrlForAnalysis(rawUrl: string): string {
  try {
    const parsed = new URL(rawUrl);
    const trackingKeys = new Set([
      "utm_source",
      "utm_medium",
      "utm_campaign",
      "utm_term",
      "utm_content",
      "utm_id",
      "referrer",
      "ref",
      "ref_src",
      "cid",
      "bltgh",
      "oref",
      "origin",
      "fbclid",
      "gclid",
      "igshid",
      "igsh",
      "client",
      "sourceid",
      "ie",
      "oe",
      "mc_cid",
      "mc_eid",
    ]);
    const cleanParams = new URLSearchParams();
    parsed.searchParams.forEach((value, key) => {
      if (!trackingKeys.has(key.toLowerCase())) {
        cleanParams.append(key, value);
      }
    });
    const qs = cleanParams.toString();
    return `${parsed.origin}${parsed.pathname}${qs ? `?${qs}` : ""}`;
  } catch {
    return rawUrl;
  }
}

// Safely parses JSON from Gemini responses (including markdown code blocks)
function extractJsonFromText(text: string): any {
  if (!text) return null;
  const trimmed = text.trim();
  try {
    return JSON.parse(trimmed);
  } catch {
    // continue
  }

  const jsonBlockMatch = trimmed.match(/```(?:json)?\s*([\s\S]*?)\s*```/i);
  if (jsonBlockMatch) {
    try {
      return JSON.parse(jsonBlockMatch[1].trim());
    } catch {
      // continue
    }
  }

  const firstBrace = trimmed.indexOf("{");
  const lastBrace = trimmed.lastIndexOf("}");
  if (firstBrace !== -1 && lastBrace > firstBrace) {
    try {
      return JSON.parse(trimmed.slice(firstBrace, lastBrace + 1));
    } catch {
      // continue
    }
  }

  return null;
}

// SSRF protection for image proxy
function isAllowedPublicHttpUrl(rawUrl: string): URL | null {
  try {
    const parsed = new URL(rawUrl);
    if (parsed.protocol !== "http:" && parsed.protocol !== "https:") return null;
    const host = parsed.hostname.toLowerCase();
    if (
      host === "localhost" ||
      host === "::1" ||
      host === "[::1]" ||
      host.endsWith(".local") ||
      host.endsWith(".internal") ||
      /^127\./.test(host) ||
      /^10\./.test(host) ||
      /^192\.168\./.test(host) ||
      /^169\.254\./.test(host) ||
      /^0\./.test(host) ||
      /^172\.(1[6-9]|2\d|3[0-1])\./.test(host)
    ) {
      return null;
    }
    return parsed;
  } catch {
    return null;
  }
}

function extractMetaFromHtml(html: string, urlStr: string) {
  let title = "";
  let description = "";
  let imageUrl = "";

  // Title extraction: og:title -> twitter:title -> <title> -> <h1>
  const ogTitleMatch = html.match(/<meta[^>]+property=["']og:title["'][^>]+content=["']([^"']+)["']/i) 
    || html.match(/<meta[^>]+content=["']([^"']+)["'][^>]+property=["']og:title["']/i);
  const twitterTitleMatch = html.match(/<meta[^>]+name=["']twitter:title["'][^>]+content=["']([^"']+)["']/i);
  const titleTagMatch = html.match(/<title[^>]*>([^<]+)<\/title>/i);
  const h1Match = html.match(/<h1[^>]*>([^<]+)<\/h1>/i);

  if (ogTitleMatch) title = ogTitleMatch[1];
  else if (twitterTitleMatch) title = twitterTitleMatch[1];
  else if (titleTagMatch) title = titleTagMatch[1];
  else if (h1Match) title = h1Match[1];

  // Description extraction: og:description -> meta[name="description"] -> twitter:description
  const ogDescMatch = html.match(/<meta[^>]+property=["']og:description["'][^>]+content=["']([^"']+)["']/i)
    || html.match(/<meta[^>]+content=["']([^"']+)["'][^>]+property=["']og:description["']/i);
  const metaDescMatch = html.match(/<meta[^>]+name=["']description["'][^>]+content=["']([^"']+)["']/i)
    || html.match(/<meta[^>]+content=["']([^"']+)["'][^>]+name=["']description["']/i);
  const twitterDescMatch = html.match(/<meta[^>]+name=["']twitter:description["'][^>]+content=["']([^"']+)["']/i);

  if (ogDescMatch) description = ogDescMatch[1];
  else if (metaDescMatch) description = metaDescMatch[1];
  else if (twitterDescMatch) description = twitterDescMatch[1];

  // Image extraction: og:image -> twitter:image -> apple-touch-icon
  const ogImageMatch = html.match(/<meta[^>]+property=["']og:image["'][^>]+content=["']([^"']+)["']/i)
    || html.match(/<meta[^>]+content=["']([^"']+)["'][^>]+property=["']og:image["']/i);
  const twitterImageMatch = html.match(/<meta[^>]+name=["']twitter:image["'][^>]+content=["']([^"']+)["']/i);
  const appleTouchMatch = html.match(/<link[^>]+rel=["']apple-touch-icon["'][^>]+href=["']([^"']+)["']/i);

  if (ogImageMatch) imageUrl = ogImageMatch[1];
  else if (twitterImageMatch) imageUrl = twitterImageMatch[1];
  else if (appleTouchMatch) imageUrl = appleTouchMatch[1];

  // Resolve relative image URL if needed
  if (imageUrl && !imageUrl.startsWith("http://") && !imageUrl.startsWith("https://")) {
    try {
      imageUrl = new URL(imageUrl, urlStr).toString();
    } catch {
      // keep as is
    }
  }

  // Extract clean visible article text from <article>, <main>, <p>, <h2>
  let articleText = "";
  try {
    const cleanedHtml = html
      .replace(/<script\b[^<]*(?:(?!<\/script>)<[^<]*)*<\/script>/gi, " ")
      .replace(/<style\b[^<]*(?:(?!<\/style>)<[^<]*)*<\/style>/gi, " ")
      .replace(/<nav\b[^<]*(?:(?!<\/nav>)<[^<]*)*<\/nav>/gi, " ")
      .replace(/<footer\b[^<]*(?:(?!<\/footer>)<[^<]*)*<\/footer>/gi, " ")
      .replace(/<header\b[^<]*(?:(?!<\/header>)<[^<]*)*<\/header>/gi, " ")
      .replace(/<svg\b[^<]*(?:(?!<\/svg>)<[^<]*)*<\/svg>/gi, " ")
      .replace(/<noscript\b[^<]*(?:(?!<\/noscript>)<[^<]*)*<\/noscript>/gi, " ");

    const matches = cleanedHtml.match(/<(p|h[1-4]|article|li)[^>]*>([^<]+)<\/\1>/gi);
    if (matches && matches.length > 0) {
      const textPieces = matches
        .map((m) => m.replace(/<[^>]+>/g, " ").trim())
        .filter((t) => t.length > 25);
      articleText = textPieces.slice(0, 15).join(" \n");
    }

    if (!articleText) {
      const bodyMatch = cleanedHtml.match(/<body[^>]*>([\s\S]*?)<\/body>/i);
      const rawBody = bodyMatch ? bodyMatch[1] : cleanedHtml;
      articleText = rawBody.replace(/<[^>]+>/g, " ").replace(/\s+/g, " ").trim();
    }

    articleText = articleText.slice(0, 2500);
  } catch {
    articleText = "";
  }

  return {
    title: decodeHtmlEntities(title),
    description: decodeHtmlEntities(description),
    imageUrl: imageUrl.trim(),
    articleText: decodeHtmlEntities(articleText),
  };
}

// Dedicated server-side scraping endpoint for inspection and external tools
app.all("/api/scrape", async (req, res) => {
  const targetUrl = (req.body?.url || req.query?.url) as string;
  if (!targetUrl || typeof targetUrl !== "string") {
    return res.status(400).json({ error: "Paramètre 'url' requis." });
  }

  try {
    const scraped = await scrapeUrlWithCheerio(targetUrl);
    res.json({
      ok: true,
      data: scraped,
    });
  } catch (err: any) {
    res.status(500).json({
      ok: false,
      error: err?.message || "Erreur lors de l'extraction des métadonnées.",
    });
  }
});

function isSocialWallHost(hostname: string): boolean {
  const host = hostname.toLowerCase();
  return (
    host.includes("instagram.com") ||
    host.includes("instagr.am") ||
    host.includes("facebook.com") ||
    host.includes("fb.watch") ||
    host.includes("fb.me") ||
    host.includes("linkedin.com")
  );
}

async function fetchThumIoSnapshot(
  targetUrl: string,
  width = 1280,
  height = 900
): Promise<{ buffer: Buffer; contentType: string } | null> {
  const snapshotEndpoint = `https://image.thum.io/get/width/${width}/crop/${height}/noanimate/${targetUrl}`;
  const controller = new AbortController();
  const timeoutId = setTimeout(() => controller.abort(), 9000);
  try {
    const resp = await fetch(snapshotEndpoint, {
      signal: controller.signal,
      headers: {
        "User-Agent":
          "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/126.0.0.0 Safari/537.36",
        Accept: "image/avif,image/webp,image/png,image/*,*/*;q=0.8",
      },
    });
    if (!resp.ok) return null;
    const contentType = (resp.headers.get("content-type") || "").toLowerCase();
    if (!contentType.startsWith("image/")) return null;
    const buf = Buffer.from(await resp.arrayBuffer());
    if (buf.byteLength < 1000 || buf.byteLength > 8 * 1024 * 1024) return null;
    return { buffer: buf, contentType };
  } catch {
    return null;
  } finally {
    clearTimeout(timeoutId);
  }
}

// Server-side image proxy with automatic expired-CDN recovery for Instagram/Facebook/blocked previews
app.get("/api/image-proxy", async (req, res) => {
  const rawImgUrl = typeof req.query.url === "string" ? req.query.url.trim() : "";
  const rawPageUrl = typeof req.query.pageUrl === "string" ? req.query.pageUrl.trim() : "";

  const safeImgUrl = rawImgUrl ? isAllowedPublicHttpUrl(rawImgUrl) : null;
  const safePageUrl = rawPageUrl ? isAllowedPublicHttpUrl(rawPageUrl) : null;

  if (!safeImgUrl && !safePageUrl) {
    return res.status(400).json({ error: "Paramètre 'url' ou 'pageUrl' invalide." });
  }

  const fetchImageBytes = async (target: URL, refererOrigin?: string) => {
    const controller = new AbortController();
    const timeoutId = setTimeout(() => controller.abort(), 4500);
    try {
      const resp = await fetch(target.toString(), {
        signal: controller.signal,
        headers: {
          "User-Agent":
            "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/126.0.0.0 Safari/537.36",
          "Accept": "image/avif,image/webp,image/apng,image/*,*/*;q=0.8",
          ...(refererOrigin ? { Referer: `${refererOrigin}/` } : {}),
        },
      });
      if (!resp.ok) return null;
      const contentType = (resp.headers.get("content-type") || "").toLowerCase();
      if (!contentType.startsWith("image/")) return null;

      const arrayBuf = await resp.arrayBuffer();
      if (!arrayBuf || arrayBuf.byteLength === 0 || arrayBuf.byteLength > 8 * 1024 * 1024) {
        return null;
      }

      return {
        buffer: Buffer.from(arrayBuf),
        contentType,
      };
    } catch {
      return null;
    } finally {
      clearTimeout(timeoutId);
    }
  };

  const sendImageResult = (
    result: { buffer: Buffer; contentType: string },
    maxAgeSeconds = 86400
  ) => {
    res.setHeader("Content-Type", result.contentType);
    res.setHeader("Cross-Origin-Resource-Policy", "cross-origin");
    res.setHeader(
      "Cache-Control",
      `public, max-age=${maxAgeSeconds}, stale-while-revalidate=604800`
    );
    return res.send(result.buffer);
  };

  try {
    // 1. Try direct saved imageUrl first (unless it's a generic icon/favicon we should try to upgrade)
    if (safeImgUrl && !isGenericIconUrl(safeImgUrl.toString())) {
      const directResult = await fetchImageBytes(
        safeImgUrl,
        safePageUrl ? safePageUrl.origin : safeImgUrl.origin
      );
      if (directResult) {
        return sendImageResult(directResult, 86400);
      }
    }

    // 2. Re-scrape pageUrl (handles expired Instagram/Facebook CDN URLs, missing images, or favicon-only links)
    let fallbackAppleIconUrl: URL | null = null;
    if (safePageUrl) {
      try {
        const scraped = await scrapeUrlWithCheerio(safePageUrl.toString());
        const candidates = [scraped.imageUrl, scraped.screenshotUrl]
          .filter((u): u is string => typeof u === "string" && u.trim().length > 0);

        for (const rawCandidate of candidates) {
          const candidateUrl = isAllowedPublicHttpUrl(rawCandidate);
          if (!candidateUrl || candidateUrl.toString() === safeImgUrl?.toString()) continue;
          if (isGenericIconUrl(candidateUrl.toString())) {
            if (!fallbackAppleIconUrl && /apple-touch-icon/i.test(candidateUrl.toString())) {
              fallbackAppleIconUrl = candidateUrl;
            }
            continue;
          }
          const freshResult = await fetchImageBytes(candidateUrl, safePageUrl.origin);
          if (freshResult) {
            return sendImageResult(freshResult, 21600);
          }
        }
      } catch {
        // continue to microlink/snapshot fallback
      }

      // 3. Try Microlink metadata + screenshot as secondary recovery attempt
      try {
        const apiKey = process.env.MICROLINK_API_KEY;
        const mlEndpoint = apiKey ? "https://pro.microlink.io/" : "https://api.microlink.io/";
        const controller = new AbortController();
        const timeoutId = setTimeout(() => controller.abort(), 3500);
        const mlResp = await fetch(
          `${mlEndpoint}?url=${encodeURIComponent(safePageUrl.toString())}&screenshot=true`,
          {
            signal: controller.signal,
            headers: apiKey ? { "x-api-key": apiKey } : {},
          }
        );
        clearTimeout(timeoutId);
        if (mlResp.ok) {
          const mlJson: any = await mlResp.json();
          const mlCandidates = [mlJson?.data?.image?.url, mlJson?.data?.screenshot?.url]
            .filter((u): u is string => typeof u === "string" && u.trim().length > 0);
          for (const rawMl of mlCandidates) {
            const mlUrl = isAllowedPublicHttpUrl(rawMl);
            if (mlUrl && !isGenericIconUrl(mlUrl.toString())) {
              const mlImgResult = await fetchImageBytes(mlUrl, safePageUrl.origin);
              if (mlImgResult) {
                return sendImageResult(mlImgResult, 21600);
              }
            }
          }
        }
      } catch {
        // ignore microlink failure
      }

      // 4. For non-social websites without og:image (or blocked by bot/CORS walls), capture live webpage snapshot
      if (!isSocialWallHost(safePageUrl.hostname)) {
        const snap = await fetchThumIoSnapshot(safePageUrl.toString(), 1200, 800);
        if (snap) {
          return sendImageResult(snap, 21600);
        }
      }

      // 5. Last resort: apple-touch-icon if site provided one and snapshot failed
      if (fallbackAppleIconUrl) {
        const iconResult = await fetchImageBytes(fallbackAppleIconUrl, safePageUrl.origin);
        if (iconResult) {
          return sendImageResult(iconResult, 21600);
        }
      }
    }

    res.setHeader("Cache-Control", "public, max-age=300");
    return res.status(404).json({ error: "Aperçu image indisponible." });
  } catch {
    return res.status(502).json({ error: "Erreur lors de la récupération de l'aperçu." });
  }
});

// Server-side webpage visual snapshot proxy (for iframe-blocked sites and visual card previews)
app.get("/api/page-screenshot", async (req, res) => {
  const rawUrl = typeof req.query.url === "string" ? req.query.url.trim() : "";
  const safeUrl = rawUrl ? isAllowedPublicHttpUrl(rawUrl) : null;
  if (!safeUrl) {
    return res.status(400).json({ error: "Paramètre 'url' invalide." });
  }

  const snap = await fetchThumIoSnapshot(safeUrl.toString(), 1280, 900);
  if (!snap) {
    return res.status(404).json({ error: "Capture visuelle indisponible." });
  }

  res.setHeader("Content-Type", snap.contentType);
  res.setHeader("Cross-Origin-Resource-Policy", "cross-origin");
  res.setHeader("Cache-Control", "public, max-age=21600, stale-while-revalidate=86400");
  return res.send(snap.buffer);
});

// Core reusable single URL analysis function
async function analyzeSingleUrl(inputUrl: string, targetSection?: string) {
  let parsedUrl: URL;
  try {
    parsedUrl = new URL(
      inputUrl.startsWith("http://") || inputUrl.startsWith("https://")
        ? inputUrl
        : `https://${inputUrl}`
    );
  } catch {
    throw new GeminiUpstreamError(400, "INVALID_URL", `Format d'URL invalide : "${inputUrl}"`);
  }

  const normalizedUrl = parsedUrl.toString();
  const cleanAnalysisUrl = cleanUrlForAnalysis(normalizedUrl);
  const source = detectSource(normalizedUrl);

  // 1. Run specialized Cheerio scraper with dynamic social media metadata handlers
  let scraped: ScrapedMetadata;
  try {
    scraped = await scrapeUrlWithCheerio(normalizedUrl);
  } catch (scrapeErr) {
    console.warn("Cheerio scraper fallback:", scrapeErr);
    scraped = {
      title: "",
      description: "",
      summary: "",
      imageUrl: "",
      articleText: "",
      source,
    };
  }

  const cleanedScrapedTitle = scraped.title;
  const cleanedScrapedDesc = scraped.description;
  let imageUrl = scraped.imageUrl;
  const rawArticleText = scraped.articleText;
  const extraHints = [
    ...(scraped.keywords || []),
    ...(scraped.urlHints || []),
    ...(scraped.sectionHint ? [scraped.sectionHint] : []),
  ];

  // Readable hint derived from search query (?q=...) or URL slug (for bot-protected e-commerce pages)
  const slugTitleHint = scraped.searchQueryHint
    ? scraped.searchQueryHint
    : (scraped.urlHints || []).length > 0
    ? (scraped.urlHints || []).join(" ")
    : "";

  // Fallback image if not found in OpenGraph / JSON-LD (social stays empty so image-proxy / clean brand preview handles it)
  if (!imageUrl || isGenericIconUrl(imageUrl)) {
    if (
      source === "facebook" ||
      source === "instagram" ||
      parsedUrl.hostname.includes("facebook.com") ||
      parsedUrl.hostname.includes("instagram.com") ||
      parsedUrl.hostname.includes("fb.watch")
    ) {
      imageUrl = "";
    } else {
      const encodedSnapshotUrl = `/api/page-screenshot?url=${encodeURIComponent(normalizedUrl)}`;
      imageUrl =
        scraped.screenshotUrl ||
        (encodedSnapshotUrl.length <= 4096
          ? encodedSnapshotUrl
          : `https://www.google.com/s2/favicons?domain=${parsedUrl.hostname}&sz=128`);
    }
  }

  const fallbackSlugTitle = slugTitleHint
    ? slugTitleHint.charAt(0).toUpperCase() + slugTitleHint.slice(1, 90)
    : source === "facebook"
    ? "Publication Facebook"
    : source === "instagram"
    ? "Publication Instagram"
    : parsedUrl.hostname;

  const cleanPreviewTitle = cleanedScrapedTitle
    ? cleanedScrapedTitle.replace(/\s*[-–—|]\s*[^–—|-]+$/g, "").trim() || cleanedScrapedTitle
    : fallbackSlugTitle;

  const heuristic = heuristicCategorize(
    cleanedScrapedTitle || slugTitleHint,
    cleanedScrapedDesc,
    normalizedUrl,
    extraHints
  );

  const aiResult = {
    title: cleanPreviewTitle,
    description:
      cleanedScrapedDesc ||
      scraped.summary ||
      (slugTitleHint
        ? `Ressource sur ${slugTitleHint} (${parsedUrl.hostname}).`
        : `Lien sauvegardé depuis ${parsedUrl.hostname}.`),
    summary:
      scraped.summary ||
      cleanedScrapedDesc ||
      (slugTitleHint
        ? `Contenu portant sur ${slugTitleHint}, provenant de ${parsedUrl.hostname}.`
        : `Contenu provenant de ${parsedUrl.hostname}.`),
    categoryName: heuristic.category,
    tags: heuristic.tags,
  };

  let hasSuccessfulAnalysis = false;
  let searchGroundingNotes = "";

  // 2. For social links, search result URLs, or bot-blocked pages without scraped title:
  // Use Gemini with Google Search Grounding (passing clean URL + slug/query hints)
  const isSocialLink =
    source === "facebook" ||
    source === "instagram" ||
    parsedUrl.hostname.includes("facebook.com") ||
    parsedUrl.hostname.includes("instagram.com") ||
    parsedUrl.hostname.includes("fb.watch");

  if (isSocialLink || !cleanedScrapedTitle || Boolean(scraped.searchQueryHint)) {
    try {
      const ai = getGeminiClient();
      const searchPrompt = `Effectue une recherche Google pour identifier et analyser précisément ce contenu ${
        isSocialLink ? "sur les réseaux sociaux" : scraped.searchQueryHint ? "de recherche web" : "web"
      } :
URL cible : ${cleanAnalysisUrl}
Domaine : ${parsedUrl.hostname}
${scraped.searchQueryHint ? `Requête de recherche exacte : ${scraped.searchQueryHint}` : ""}
${slugTitleHint && !scraped.searchQueryHint ? `Mots-clés extraits du lien : ${slugTitleHint}` : ""}
${extraHints.length > 0 ? `Indices extraits : ${extraHints.join(", ")}` : ""}

OBJECTIF TRÈS IMPORTANT :
1. Cherche le contenu public réel de cette page, fiche produit, publication, vidéo ou requête. Si l'URL pointe vers un produit (ex: Bol.com, Fnac, Amazon) ou une recherche Google, utilise la requête ou le nom du produit extrait du lien pour identifier précisément l'article, ses caractéristiques et son usage.
2. Identifie précisément le sujet exact (ex : Hardware & Tech, Formule 1, cuisine italienne, cinéma, React, etc.).
3. Ne mentionne JAMAIS d'écran de connexion, de login, de captcha, ni "accès bloqué".
4. "title" : Titre propre, précis et concis (4 à 10 mots maximum, sans hashtags ni métriques de vues/likes).
5. "description" : Synthèse en 1 ou 2 phrases concises du contenu réel.
6. "summary" : Résumé clair et informatif en français (2 à 3 phrases) utile pour classer le sujet dans un graphe de connaissance.
7. "categoryName" : Donne un nom de section COURT, PRÉCIS et adapté au VRAI thème du lien (1 à 3 mots, ex: "Hardware & Tech", "Formule 1", "Sport", "Cuisine", "Cinéma", "IA & Data", "Tech & Dév", "Design & UX", "Musique", "Automobile", "Finance", "Sciences"). N'utilise JAMAIS de fourre-tout comme "Veille & Ressources", "Général" ou "Divers".
8. "tags" : 3 à 5 mots-clés SPÉCIFIQUES au sujet réel en minuscules sans # (noms propres, marques, modèles, concepts précis). INTERDICTION stricte d'utiliser des tags génériques vides ("veille", "ressources", "web", "lien", "article", "info").

Réponds STRICTEMENT avec un objet JSON valide dans un bloc :
\`\`\`json
{
  "title": "...",
  "description": "...",
  "summary": "...",
  "categoryName": "...",
  "tags": ["mot-cle-1", "mot-cle-2", "mot-cle-3"]
}
\`\`\`
`;

      const searchResponse = await callGeminiGenerateContent(ai, {
        contents: searchPrompt,
        config: {
          tools: [{ googleSearch: {} }],
        },
      });

      searchGroundingNotes = (searchResponse.text || "").trim();
      const parsedSearch = extractJsonFromText(searchGroundingNotes);
      if (parsedSearch && parsedSearch.title && !isBlockedSocialTitle(parsedSearch.title)) {
        aiResult.title = cleanSocialMediaNoise(parsedSearch.title);
        if (parsedSearch.description) aiResult.description = cleanSocialMediaNoise(parsedSearch.description);
        if (parsedSearch.summary) aiResult.summary = decodeHtmlEntities(parsedSearch.summary);
        aiResult.categoryName = normalizeCategoryName(parsedSearch.categoryName, heuristic.category);
        if (Array.isArray(parsedSearch.tags) && parsedSearch.tags.length > 0) {
          aiResult.tags = sanitizeTags(parsedSearch.tags, extraHints, aiResult.categoryName);
        }
        hasSuccessfulAnalysis = true;
      }
    } catch (searchErr: any) {
      const classified = classifyGeminiError(searchErr);
      if (
        classified.code === "PERMISSION_DENIED" ||
        classified.code === "API_KEY_INVALID" ||
        classified.code === "MISSING_API_KEY" ||
        classified.code === "RESOURCE_EXHAUSTED" ||
        classified.code === "NOT_FOUND"
      ) {
        throw classified;
      }
      console.warn("Google Search grounding fallback to structured Gemini analysis:", classified.message);
    }
  }

  // 3. Schema-constrained Gemini JSON prompt if not already handled by search grounding
  if (!hasSuccessfulAnalysis) {
    const ai = getGeminiClient();

    const analysisPrompt = `
Tu es le moteur d'intelligence artificielle expert d'un Bookmark Manager intelligent.
Voici les informations disponibles pour le lien ciblé :
- URL nettoyée : ${cleanAnalysisUrl}
- Domaine : ${parsedUrl.hostname}
- Source détectée : ${source}
${scraped.searchQueryHint ? `- Requête de recherche Google : ${scraped.searchQueryHint}` : ""}
${slugTitleHint ? `- Sujet / mots-clés extraits du lien : ${slugTitleHint}` : ""}
${scraped.sectionHint ? `- Rubrique source détectée : ${scraped.sectionHint}` : ""}
${scraped.keywords && scraped.keywords.length > 0 ? `- Mots-clés HTML extraits : ${scraped.keywords.join(", ")}` : ""}
- Titre source brut : ${cleanedScrapedTitle || "Non extrait (site protégé ou requête)"}
- Description / Extrait brut : ${cleanedScrapedDesc || "Non spécifiée"}
${searchGroundingNotes ? `- Contexte issu de la recherche Google :\n${searchGroundingNotes.slice(0, 1500)}` : ""}
- Contenu extrait :
"""
${rawArticleText || cleanedScrapedDesc || slugTitleHint || "Contenu HTML bloqué, s'appuyer sur le domaine, l'URL, la requête et les mots-clés ci-dessus."}
"""

DIRECTIVES STRICTES DE QUALITÉ ET DE CLASSEMENT :
1. Ne mentionne JAMAIS que le site bloque le scraping, les captchas ou les écrans de connexion. Analyse directement le produit, le sujet ou la recherche identifiée par l'URL et ses mots-clés.
2. "title" : Formule un titre CONCIS, PROPRE et TRÈS LISIBLE en français ou fidèle au nom du produit (4 à 10 mots maximum, ~40 à 70 caractères), sans bruit ni suffixe de site.
3. "description" : 1 à 2 phrases concises décrivant précisément le sujet ou le produit du lien.
4. "summary" : Résumé fluide et informatif en français (2 à 3 phrases) mettant en avant les caractéristiques, thèmes, marques ou concepts clés.
5. "categoryName" : Section courte et précise (1 à 3 mots max) correspondant au VRAI domaine du lien : par exemple "Hardware & Tech", "Formule 1", "Sport", "Automobile", "Cinéma", "Cuisine", "Musique", "Gaming", "Tech & Dév", "IA & Data", "Design & UX", "Business & Finance", "Sciences & Éducation", "Productivité & Outils". INTERDICTION d'utiliser "Veille & Ressources", "Général", "Divers" ou "Autres".
6. "tags" : Tableau de 3 à 5 tags thématiques CONCRETS, PRÉCIS et UNIQUES à ce lien, en minuscules sans #. INTERDICTION STRICTE des mots génériques vides ("veille", "ressource", "ressources", "web", "lien", "article", "info", "page", "site", "contenu").
`;

    try {
      const geminiResponse = await callGeminiGenerateContent(ai, {
        contents: analysisPrompt,
        config: {
          responseMimeType: "application/json",
          responseSchema: {
            type: Type.OBJECT,
            properties: {
              title: { type: Type.STRING },
              description: { type: Type.STRING },
              summary: { type: Type.STRING },
              categoryName: { type: Type.STRING },
              tags: {
                type: Type.ARRAY,
                items: { type: Type.STRING },
              },
            },
            required: ["title", "description", "summary", "categoryName", "tags"],
          },
        },
      });

      const parsedAi = extractJsonFromText(geminiResponse.text || "") || {};
      if (parsedAi.title && !isBlockedSocialTitle(parsedAi.title)) {
        aiResult.title = cleanSocialMediaNoise(parsedAi.title);
      }
      if (parsedAi.description && !isBlockedSocialTitle(parsedAi.description)) {
        aiResult.description = cleanSocialMediaNoise(parsedAi.description);
      }
      if (parsedAi.summary) aiResult.summary = decodeHtmlEntities(parsedAi.summary);
      aiResult.categoryName = normalizeCategoryName(parsedAi.categoryName, heuristic.category);
      if (Array.isArray(parsedAi.tags) && parsedAi.tags.length > 0) {
        aiResult.tags = sanitizeTags(parsedAi.tags, extraHints, aiResult.categoryName);
      }
    } catch (geminiErr: any) {
      const classified = classifyGeminiError(geminiErr);
      if (
        classified.code === "PERMISSION_DENIED" ||
        classified.code === "API_KEY_INVALID" ||
        classified.code === "MISSING_API_KEY" ||
        classified.code === "RESOURCE_EXHAUSTED" ||
        classified.code === "NOT_FOUND"
      ) {
        throw classified;
      }
      throw classified;
    }
  }

  // Apply explicit user target section if provided (e.g. from Batch section picker)
  if (targetSection && targetSection.trim()) {
    aiResult.categoryName = targetSection.trim();
  }

  // Ensure tags are always clean and non-generic
  aiResult.tags = sanitizeTags(aiResult.tags, extraHints, aiResult.categoryName);

  // Generate vector embedding with gemini-embedding-2
  const textToEmbed = `${aiResult.title} | ${aiResult.categoryName} | ${aiResult.tags.join(", ")} | ${aiResult.summary} | ${aiResult.description}`;
  const ai = getGeminiClient();
  const embedding = await getEmbeddingVector(ai, textToEmbed);

  return {
    url: normalizedUrl.slice(0, 4096),
    title: (aiResult.title || "Sans titre").trim().slice(0, 500),
    description: (aiResult.description || "").trim().slice(0, 4000),
    summary: (aiResult.summary || "").trim().slice(0, 6000),
    imageUrl: (imageUrl || "").trim().slice(0, 4096),
    screenshotUrl: (scraped.screenshotUrl || "").trim().slice(0, 4096),
    categoryName: (aiResult.categoryName || "Tech & Dév").trim().slice(0, 120),
    tags: aiResult.tags.slice(0, 20).map((t) => String(t).slice(0, 40)),
    embedding,
    source: (source || "web").slice(0, 64),
  };
}

// Analyze Link endpoint: single URL analysis
app.post("/api/analyze-link", async (req, res) => {
  try {
    const { url, targetSection } = req.body || {};
    if (!url || typeof url !== "string" || !url.trim()) {
      res.status(400).json({ error: "L'URL est requise et doit être valide.", code: "INVALID_URL" });
      return;
    }

    const result = await analyzeSingleUrl(
      url.trim(),
      typeof targetSection === "string" ? targetSection.trim() : undefined
    );
    res.json(result);
  } catch (error: any) {
    console.error("[POST /api/analyze-link] error:", error);
    const classified = classifyGeminiError(error);
    const status = error instanceof GeminiUpstreamError ? error.status : classified.status;
    const message = error instanceof GeminiUpstreamError ? error.message : classified.message;
    res.status(status).json({ error: message, code: error?.code || classified.code });
  }
});

// Batch Link Analysis endpoint: processes multiple URLs with high-quality AI analysis
app.post("/api/analyze-links-batch", async (req, res) => {
  try {
    const { urls, targetSection } = req.body;
    if (!Array.isArray(urls) || urls.length === 0) {
      res.status(400).json({ error: "Le tableau d'URLs est requis." });
      return;
    }

    const targetUrls = urls.slice(0, 20);
    const results: any[] = [];
    const errors: { url: string; error: string }[] = [];
    const sectionOverride = typeof targetSection === "string" ? targetSection.trim() : undefined;

    for (const rawUrl of targetUrls) {
      try {
        const item = await analyzeSingleUrl(String(rawUrl).trim(), sectionOverride);
        results.push(item);
      } catch (itemErr: any) {
        if (
          itemErr instanceof GeminiUpstreamError &&
          (itemErr.code === "PERMISSION_DENIED" ||
            itemErr.code === "API_KEY_INVALID" ||
            itemErr.code === "MISSING_API_KEY")
        ) {
          res.status(itemErr.status).json({ error: itemErr.message, code: itemErr.code });
          return;
        }
        errors.push({
          url: String(rawUrl),
          error: itemErr?.message || "Erreur d'analyse pour ce lien.",
        });
      }
    }

    res.json({
      results,
      errors,
      totalRequested: targetUrls.length,
      totalSuccess: results.length,
    });
  } catch (error: any) {
    const status = error instanceof GeminiUpstreamError ? error.status : 500;
    res.status(status).json({ error: error?.message || "Erreur de traitement par lots.", code: error?.code });
  }
});

// Extension Clip endpoint: processes links submitted directly by the Chrome Extension
app.post("/api/extension/clip", async (req, res) => {
  try {
    const { userId, url, title, description, categoryName, tags, notes, favorite, imageUrl, source } = req.body;
    if (!url) {
      res.status(400).json({ error: "L'URL est requise." });
      return;
    }

    let parsedUrl: URL;
    try {
      parsedUrl = new URL(url.startsWith("http") ? url : `https://${url}`);
    } catch {
      res.status(400).json({ error: "URL invalide." });
      return;
    }

    const normalizedUrl = parsedUrl.toString();
    const detectedSrc = detectSource(normalizedUrl);
    const finalSource = source && source !== "chrome_extension" ? source : detectedSrc;

    // Use passed title and description from active tab if present, or analyze
    let cleanTitle = title || "";
    let cleanDesc = description || "";
    let finalImageUrl = imageUrl || "";
    let finalCategory = categoryName && categoryName !== "auto" ? categoryName : "";
    let finalTags = Array.isArray(tags) && tags.length > 0 ? tags : [];
    let finalSummary = "";
    let embedding: number[] = [];

    const isSocialOrBlocked =
      !cleanTitle ||
      isBlockedSocialTitle(cleanTitle) ||
      detectedSrc === "facebook" ||
      detectedSrc === "instagram" ||
      parsedUrl.hostname.includes("facebook.com") ||
      parsedUrl.hostname.includes("instagram.com");

    if (isSocialOrBlocked || !cleanDesc) {
      const fullAnalysis = await analyzeSingleUrl(normalizedUrl);
      if (!cleanTitle || isBlockedSocialTitle(cleanTitle)) {
        cleanTitle = fullAnalysis.title;
      }
      if (!cleanDesc || isBlockedSocialTitle(cleanDesc)) {
        cleanDesc = fullAnalysis.description;
      }
      finalSummary = fullAnalysis.summary;
      if (!finalCategory) finalCategory = fullAnalysis.categoryName;
      if (finalTags.length === 0) finalTags = fullAnalysis.tags;
      if (!finalImageUrl) finalImageUrl = fullAnalysis.imageUrl;
      embedding = fullAnalysis.embedding;
    } else {
      const heuristic = heuristicCategorize(cleanTitle, cleanDesc, normalizedUrl);
      if (!finalCategory) finalCategory = heuristic.category;
      if (finalTags.length === 0) finalTags = heuristic.tags;
      finalSummary = cleanDesc || `Page enregistrée depuis ${parsedUrl.hostname}`;
      if (!finalImageUrl) {
        const snapUrl = `/api/page-screenshot?url=${encodeURIComponent(normalizedUrl)}`;
        finalImageUrl =
          snapUrl.length <= 4096
            ? snapUrl
            : `https://www.google.com/s2/favicons?domain=${parsedUrl.hostname}&sz=128`;
      }

      // Prompt Gemini for summary
      const ai = getGeminiClient();
      const prompt = `
Analyse cette page web capturée via l'extension Chrome :
- URL : ${normalizedUrl}
- Titre réel : ${cleanTitle}
- Description réelle : ${cleanDesc}

Règles :
1. Rédige un résumé IA en français clair et informatif (2-3 phrases) basé strictement sur les informations réelles du lien.
2. Si la catégorie n'est pas imposée, propose un nom de section court et précis (1 à 3 mots) correspondant au vrai thème du lien (ex: "Formule 1", "Sport", "Cinéma", "Cuisine", "Tech & Dév", "IA & Data", "Design & UX", "Sciences", etc.). Évite les fourre-tout comme "Veille & Ressources".
3. Propose 3 à 5 tags thématiques SPÉCIFIQUES en minuscules sans #. Interdiction des tags génériques ("veille", "ressources", "web", "lien", "article").

Réponds en JSON :
{
  "summary": string,
  "categoryName": string,
  "tags": string[]
}
`;
      const gemResp = await callGeminiGenerateContent(ai, {
        contents: prompt,
        config: { responseMimeType: "application/json" },
      });
      const parsed = extractJsonFromText(gemResp.text || "") || {};
      if (parsed.summary) finalSummary = parsed.summary;
      if (!categoryName || categoryName === "auto") {
        finalCategory = normalizeCategoryName(parsed.categoryName, heuristic.category);
      }
      if (finalTags.length === 0 && Array.isArray(parsed.tags)) {
        finalTags = sanitizeTags(parsed.tags, [], finalCategory);
      }

      // Generate embedding
      const textToEmbed = `${cleanTitle} | ${finalCategory} | ${finalTags.join(", ")} | ${finalSummary} | ${cleanDesc}`;
      embedding = await getEmbeddingVector(ai, textToEmbed);
    }

    res.json({
      userId: String(userId || "").slice(0, 128),
      url: normalizedUrl.slice(0, 4096),
      title: (cleanTitle || "Sans titre").trim().slice(0, 500),
      description: (cleanDesc || "").trim().slice(0, 4000),
      summary: (finalSummary || "").trim().slice(0, 6000),
      imageUrl: (finalImageUrl || "").trim().slice(0, 4096),
      categoryName: (finalCategory || "Tech & Dév").trim().slice(0, 120),
      tags: finalTags.slice(0, 20).map((t: string) => String(t).slice(0, 40)),
      notes: String(notes || "").trim().slice(0, 4000),
      favorite: Boolean(favorite),
      embedding,
      source: String(finalSource || "web").slice(0, 64),
      createdAt: new Date().toISOString(),
    });
  } catch (err: any) {
    const status = err instanceof GeminiUpstreamError ? err.status : 500;
    res.status(status).json({ error: err?.message || "Erreur de capture extension.", code: err?.code });
  }
});

// Social Sync endpoint: Fetches Instagram/Facebook posts, runs Gemini analysis & embeddings
app.post("/api/social/sync", async (req, res) => {
  try {
    const { accessToken, sources = ["instagram", "facebook"], useDemoDataIfNoToken = true } = req.body;

    type RawSocialPost = {
      id: string;
      source: "instagram" | "facebook";
      permalink: string;
      caption: string;
      imageUrl: string;
      createdAt: string;
    };

    let rawPosts: RawSocialPost[] = [];

    // 1. Attempt Live Meta Graph API if access token is supplied
    if (accessToken && typeof accessToken === "string" && accessToken.trim().length > 10) {
      try {
        const token = accessToken.trim();
        // Instagram query
        if (sources.includes("instagram")) {
          const instaUrl = `https://graph.facebook.com/v19.0/me?fields=id,name,accounts{instagram_business_account{id,username,media{id,caption,media_type,media_url,permalink,timestamp}}}&access_token=${token}`;
          const instaResp = await fetch(instaUrl);
          if (instaResp.ok) {
            const data = await instaResp.json();
            const accounts = data.accounts?.data || [];
            for (const acc of accounts) {
              const mediaList = acc.instagram_business_account?.media?.data || [];
              for (const m of mediaList) {
                if (m.permalink) {
                  rawPosts.push({
                    id: m.id,
                    source: "instagram",
                    permalink: m.permalink,
                    caption: m.caption || "Publication Instagram",
                    imageUrl: m.media_url || "",
                    createdAt: m.timestamp || new Date().toISOString(),
                  });
                }
              }
            }
          }
        }

        // Facebook query
        if (sources.includes("facebook")) {
          const fbUrl = `https://graph.facebook.com/v19.0/me/posts?fields=id,message,story,created_time,full_picture,permalink_url&access_token=${token}`;
          const fbResp = await fetch(fbUrl);
          if (fbResp.ok) {
            const data = await fbResp.json();
            const posts = data.data || [];
            for (const p of posts) {
              if (p.permalink_url) {
                rawPosts.push({
                  id: p.id,
                  source: "facebook",
                  permalink: p.permalink_url,
                  caption: p.message || p.story || "Post Facebook",
                  imageUrl: p.full_picture || "",
                  createdAt: p.created_time || new Date().toISOString(),
                });
              }
            }
          }
        }
      } catch (graphErr) {
        console.warn("Meta Graph API live query warning:", graphErr);
      }
    }

    // 2. High-quality realistic sample posts for developer testing / sandbox
    if (rawPosts.length === 0 && useDemoDataIfNoToken) {
      const demoDate = new Date();
      rawPosts = [
        {
          id: "ig_post_1",
          source: "instagram",
          permalink: "https://www.instagram.com/p/C3mK9120xLq/",
          caption: "Architecture React 19 et Server Components : streaming HTML, Server Actions et suppression des re-renders inutiles grâce au nouveau compilateur React.",
          imageUrl: "https://images.unsplash.com/photo-1633356122544-f134324a6cee?w=800&auto=format&fit=crop&q=80",
          createdAt: new Date(demoDate.getTime() - 3600000 * 5).toISOString(),
        },
        {
          id: "ig_post_2",
          source: "instagram",
          permalink: "https://www.instagram.com/p/C9v8128OpM/",
          caption: "Guide de conception UI moderne : comment structurer un Design System évolutif avec les Design Tokens et variables Figma.",
          imageUrl: "https://images.unsplash.com/photo-1581291518857-4e27b48ff24e?w=800&auto=format&fit=crop&q=80",
          createdAt: new Date(demoDate.getTime() - 3600000 * 24).toISOString(),
        },
        {
          id: "fb_post_1",
          source: "facebook",
          permalink: "https://www.facebook.com/developer/posts/1029384756",
          caption: "Deep dive sur les vector databases et text-embedding-004 de Google Gen AI : comment implémenter une recherche sémantique à 768 dimensions ultra-rapide.",
          imageUrl: "https://images.unsplash.com/photo-1618005182384-a83a8bd57fbe?w=800&auto=format&fit=crop&q=80",
          createdAt: new Date(demoDate.getTime() - 3600000 * 48).toISOString(),
        },
      ];
    }

    // 3. Process each post through Gemini & embeddings
    const ai = getGeminiClient();
    const processedItems: any[] = [];

    for (const post of rawPosts) {
      const cleanCaption = cleanSocialMediaNoise(post.caption);
      const heuristic = heuristicCategorize(cleanCaption, "", post.permalink);
      let summary = cleanCaption.slice(0, 180);
      let title = cleanCaption.slice(0, 50).replace(/[\n\r]+/g, " ") + (cleanCaption.length > 50 ? "..." : "");
      let categoryName = heuristic.category;
      let tags = heuristic.tags;

      const prompt = `
Analyse cette publication ${post.source === "instagram" ? "Instagram" : "Facebook"} pour l'ajouter à un Bookmark Manager IA :
- Légende nettoyée : "${cleanCaption}"
- Lien permanent : ${post.permalink}

Consignes strictes :
1. "title" : Titre concis, lisible et professionnel (max 6 à 8 mots). Élimine tout bruit, compteurs de vues/réactions, et émojis parasites.
2. "summary" : Résumé clair et informatif en français (2 phrases) tiré des points clés de la légende.
3. "categoryName" : Nom de section court et précis (1 à 3 mots) correspondant au vrai sujet (ex: "Formule 1", "Sport", "Cuisine", "Cinéma", "Tech & Dév", "IA & Data", "Design & UX", etc.). Évite "Veille & Ressources".
4. "tags" : 3 à 5 tags spécifiques et concrets au sujet en minuscules sans #. Interdiction des mots génériques ("veille", "ressources", "web", "post").

JSON attendu :
{
  "title": string,
  "summary": string,
  "categoryName": string,
  "tags": string[]
}
`;
      const gemResp = await callGeminiGenerateContent(ai, {
        contents: prompt,
        config: { responseMimeType: "application/json" },
      });
      const parsed = extractJsonFromText(gemResp.text || "") || {};
      if (parsed.title) title = cleanSocialMediaNoise(parsed.title);
      if (parsed.summary) summary = decodeHtmlEntities(parsed.summary);
      categoryName = normalizeCategoryName(parsed.categoryName, heuristic.category);
      if (Array.isArray(parsed.tags) && parsed.tags.length > 0) {
        tags = sanitizeTags(parsed.tags, [], categoryName);
      }

      // Generate embedding vector
      const textToEmbed = `${title} | ${categoryName} | ${tags.join(", ")} | ${summary}`;
      const embedding = await getEmbeddingVector(ai, textToEmbed);

      processedItems.push({
        url: post.permalink,
        title,
        description: post.caption.slice(0, 200),
        summary,
        imageUrl: post.imageUrl || (post.source === "instagram" ? "https://images.unsplash.com/photo-1611162617213-7d7a39e9b1d7?w=800&auto=format&fit=crop&q=80" : "https://images.unsplash.com/photo-1563986768609-322da13575f3?w=800&auto=format&fit=crop&q=80"),
        categoryName,
        tags,
        embedding,
        source: post.source,
        favorite: false,
        notes: `Importé automatiquement depuis ${post.source === "instagram" ? "Instagram" : "Facebook"}`,
      });
    }

    res.json({
      success: true,
      count: processedItems.length,
      items: processedItems,
    });
  } catch (error: any) {
    const status = error instanceof GeminiUpstreamError ? error.status : 500;
    res.status(status).json({ error: error?.message || "Échec de la synchronisation des réseaux sociaux.", code: error?.code });
  }
});

// Query Embedding endpoint: converts search phrase to vector for semantic similarity
app.post("/api/query-embedding", async (req, res) => {
  try {
    const { query } = req.body;
    if (!query || typeof query !== "string") {
      res.status(400).json({ error: "La requête de recherche est requise." });
      return;
    }

    const ai = getGeminiClient();
    const values = await getEmbeddingVector(ai, query);
    res.json({ embedding: values });
  } catch (error: any) {
    const status = error instanceof GeminiUpstreamError ? error.status : 500;
    res.status(status).json({ error: error?.message || "Erreur lors de la génération de l'embedding.", code: error?.code });
  }
});

// Ask Bookmarks endpoint: Assistant conversational across user's saved links
app.post("/api/ask-bookmarks", async (req, res) => {
  try {
    const { question, bookmarks } = req.body;
    if (!question || typeof question !== "string") {
      res.status(400).json({ error: "Question requise." });
      return;
    }

    const bookmarksList = Array.isArray(bookmarks) ? bookmarks : [];

    // Prepare context from user's bookmarks (limit to top 30 to stay within comfortable prompt limits)
    const contextList = bookmarksList.slice(0, 30).map((b: any, idx: number) => {
      return `[${idx + 1}] Titre : "${b.title}"
URL : ${b.url}
Catégorie : ${b.categoryName}
Tags : ${(b.tags || []).join(", ")}
Résumé IA : ${b.summary || b.description || "N/A"}`;
    }).join("\n\n");

    const prompt = `
Tu es un assistant de gestion de connaissances personnel ("Second Brain AI"). L'utilisateur a sauvegardé une bibliothèque de liens et te pose une question.
Voici la liste des liens sauvegardés par l'utilisateur :

${contextList || "Aucun lien sauvegardé pour le moment."}

Question de l'utilisateur :
"${question}"

Consignes :
1. Réponds en français de façon fluide, structurée, bienveillante et professionnelle.
2. Si des liens correspondent à sa demande, cite explicitement le titre du lien et donne son URL entre crochets [Titre](URL).
3. Explique brièvement en quoi le lien répond à sa question grâce au résumé.
4. Si aucun lien ne correspond directement, indique-le poliment et offre une perspective ou recommandation générale tout en précisant ce qui manque.
`;

    const ai = getGeminiClient();
    const geminiResponse = await callGeminiGenerateContent(ai, {
      contents: prompt,
    });

    res.json({ answer: geminiResponse.text || "Je n'ai pas pu générer de réponse." });
  } catch (error: any) {
    const classified = classifyGeminiError(error);
    const status = error instanceof GeminiUpstreamError ? error.status : classified.status;
    res.status(status).json({ error: classified.message || "Échec de la réponse de l'assistant IA.", code: error?.code || classified.code });
  }
});

// Ensure any unhandled Express/middleware errors on /api/* always return clean JSON instead of HTML 500
app.use("/api", (err: any, _req: express.Request, res: express.Response, _next: express.NextFunction) => {
  console.error("[API unhandled error]", err);
  const classified = classifyGeminiError(err);
  const status =
    err?.statusCode && err.statusCode >= 400 && err.statusCode < 600
      ? err.statusCode
      : err instanceof GeminiUpstreamError
      ? err.status
      : 500;
  res.status(status).json({
    error: err?.message || classified.message || "Erreur serveur interne lors du traitement de la requête.",
    code: err?.code || classified.code || "INTERNAL_ERROR",
  });
});

// Start Express server and mount Vite middleware (skipped in Vercel serverless runtime)
async function startServer() {
  if (process.env.NODE_ENV !== "production" && !process.env.VERCEL) {
    const viteModule = "vite";
    const { createServer: createViteServer } = await import(/* @vite-ignore */ viteModule);
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: "spa",
    });
    app.use(vite.middlewares);
  } else if (!process.env.VERCEL) {
    const distPath = path.join(process.cwd(), "dist");
    app.use(express.static(distPath));
    app.get("*", (_req, res) => {
      res.sendFile(path.join(distPath, "index.html"));
    });
  }

  app.listen(PORT, "0.0.0.0", () => {
    console.log(`Bookmark Manager IA backend running on http://0.0.0.0:${PORT}`);
  });
}

if (!process.env.VERCEL) {
  startServer();
}

export default app;
