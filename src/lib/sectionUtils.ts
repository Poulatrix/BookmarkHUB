export const SECTION_SEPARATOR = " / ";

export interface SectionTreeNode {
  fullPath: string;
  label: string;
  depth: number;
  directCount: number;
  totalCount: number;
  children: SectionTreeNode[];
}

export interface FlattenedSectionItem {
  fullPath: string;
  label: string;
  depth: number;
  directCount: number;
  totalCount: number;
}

/**
 * Nettoie un nom individuel de dossier ou sous-dossier (interdit "/" interne).
 */
export function sanitizeFolderSegment(raw: string): string {
  return String(raw || "")
    .replace(/\//g, "-")
    .replace(/\s+/g, " ")
    .trim()
    .slice(0, 60);
}

/**
 * Normalise un chemin hiérarchique de section (ex: "Formule 1 / Technique").
 */
export function normalizeSectionPath(raw: string, maxLength = 120): string {
  const segments = String(raw || "")
    .split("/")
    .map((seg) => seg.replace(/\s+/g, " ").trim())
    .filter(Boolean);

  if (segments.length === 0) return "";
  const joined = segments.join(SECTION_SEPARATOR);
  if (joined.length <= maxLength) return joined;

  // Preserve as many clean segments as fit within maxLength
  const kept: string[] = [];
  for (const seg of segments) {
    const candidate = kept.length === 0 ? seg : `${kept.join(SECTION_SEPARATOR)}${SECTION_SEPARATOR}${seg}`;
    if (candidate.length <= maxLength) {
      kept.push(seg);
    } else if (kept.length === 0) {
      kept.push(seg.slice(0, maxLength).trim());
      break;
    } else {
      break;
    }
  }
  return kept.join(SECTION_SEPARATOR);
}

/**
 * Découpe un chemin de section en segments.
 */
export function splitSectionPath(sectionPath: string): string[] {
  const norm = normalizeSectionPath(sectionPath);
  if (!norm) return [];
  return norm.split(SECTION_SEPARATOR);
}

/**
 * Retourne le chemin du dossier parent ou null si racine.
 */
export function getParentSectionPath(sectionPath: string): string | null {
  const parts = splitSectionPath(sectionPath);
  if (parts.length <= 1) return null;
  return parts.slice(0, -1).join(SECTION_SEPARATOR);
}

/**
 * Retourne uniquement le nom du dossier feuille (ex: "Technique" pour "Formule 1 / Technique").
 */
export function getSectionLeafName(sectionPath: string): string {
  const parts = splitSectionPath(sectionPath);
  return parts[parts.length - 1] || sectionPath;
}

/**
 * Retourne tous les préfixes du chemin (de la racine jusqu'à sectionPath inclus).
 */
export function getSectionAncestors(sectionPath: string): string[] {
  const parts = splitSectionPath(sectionPath);
  const ancestors: string[] = [];
  for (let i = 0; i < parts.length; i++) {
    ancestors.push(parts.slice(0, i + 1).join(SECTION_SEPARATOR));
  }
  return ancestors;
}

/**
 * Construit un chemin enfant sous un dossier parent.
 */
export function buildChildSectionPath(parentPath: string, childName: string, maxLength = 120): string {
  const normParent = normalizeSectionPath(parentPath, maxLength);
  const cleanChild = sanitizeFolderSegment(childName);
  if (!cleanChild) return "";
  if (!normParent) return normalizeSectionPath(cleanChild, maxLength);
  return normalizeSectionPath(`${normParent}${SECTION_SEPARATOR}${cleanChild}`, maxLength);
}

/**
 * Vérifie si `candidateCategory` appartient exactement à `selectedSection` ou à l'un de ses sous-dossiers.
 */
export function isSectionOrDescendant(candidateCategory: string, selectedSection: string): boolean {
  if (selectedSection === "all") return true;
  const cand = normalizeSectionPath(candidateCategory) || "Général";
  const sel = normalizeSectionPath(selectedSection);
  if (!sel) return false;
  return cand === sel || cand.startsWith(`${sel}${SECTION_SEPARATOR}`);
}

/**
 * Vérifie si un chemin ou l'un de ses dossiers parents est protégé par mot de passe.
 */
export function isPathProtected(sectionPath: string, protectedSet: Set<string>): boolean {
  return getSectionAncestors(sectionPath).some((prefix) => protectedSet.has(prefix));
}

/**
 * Retourne le nom de la section/parent actuellement verrouillée qui bloque l'accès à `sectionPath`,
 * ou null si tout le chemin est public ou déverrouillé pour la session.
 */
export function getEffectiveLockName(
  sectionPath: string,
  protectedSet: Set<string>,
  unlockedSet: Set<string>
): string | null {
  for (const prefix of getSectionAncestors(sectionPath)) {
    if (protectedSet.has(prefix) && !unlockedSet.has(prefix)) {
      return prefix;
    }
  }
  return null;
}

/**
 * Construit l'arbre hiérarchique des sections et sous-dossiers avec compteurs directs et totaux.
 */
export function buildSectionTree(
  categories: { name: string; count: number }[]
): SectionTreeNode[] {
  const nodeMap = new Map<string, SectionTreeNode>();
  const roots: SectionTreeNode[] = [];

  const ensureNode = (rawPath: string): SectionTreeNode | null => {
    const norm = normalizeSectionPath(rawPath);
    if (!norm) return null;

    const existing = nodeMap.get(norm);
    if (existing) return existing;

    const parts = norm.split(SECTION_SEPARATOR);
    let currentParent: SectionTreeNode | null = null;

    for (let i = 0; i < parts.length; i++) {
      const prefix = parts.slice(0, i + 1).join(SECTION_SEPARATOR);
      let node = nodeMap.get(prefix);
      if (!node) {
        node = {
          fullPath: prefix,
          label: parts[i],
          depth: i,
          directCount: 0,
          totalCount: 0,
          children: [],
        };
        nodeMap.set(prefix, node);
        if (currentParent) {
          currentParent.children.push(node);
        } else {
          roots.push(node);
        }
      }
      currentParent = node;
    }

    return currentParent;
  };

  for (const cat of categories) {
    const node = ensureNode(cat.name);
    if (node) {
      node.directCount += cat.count;
    }
  }

  const finalize = (nodes: SectionTreeNode[]): number => {
    nodes.sort((a, b) => a.label.localeCompare(b.label, "fr", { sensitivity: "base" }));
    let sum = 0;
    for (const n of nodes) {
      const childSum = finalize(n.children);
      n.totalCount = n.directCount + childSum;
      sum += n.totalCount;
    }
    return sum;
  };

  finalize(roots);
  return roots;
}

/**
 * Aplatit l'arbre des sections en ordre hiérarchique pour les sélecteurs et filtres.
 */
export function flattenSectionTree(nodes: SectionTreeNode[]): FlattenedSectionItem[] {
  const result: FlattenedSectionItem[] = [];
  const walk = (list: SectionTreeNode[]) => {
    for (const n of list) {
      result.push({
        fullPath: n.fullPath,
        label: n.label,
        depth: n.depth,
        directCount: n.directCount,
        totalCount: n.totalCount,
      });
      if (n.children.length > 0) {
        walk(n.children);
      }
    }
  };
  walk(nodes);
  return result;
}
