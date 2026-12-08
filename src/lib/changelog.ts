export type ChangelogEntryType = "feature" | "improvement" | "fix";

export interface ChangelogChangeItem {
  type: ChangelogEntryType;
  label: string;
}

export interface AppReleaseEntry {
  version: string;
  date: string;
  title: string;
  status: "current" | "archived";
  summary: string;
  changes: ChangelogChangeItem[];
}

export const APP_VERSION = "1.0.0";

export const APP_RELEASES: AppReleaseEntry[] = [
  {
    version: "1.0.0",
    date: "2026-12-07",
    title: "Version initiale stable",
    status: "current",
    summary:
      "Lancement officiel de la version 1.0.0 avec gestion intelligente des liens, aperçus persistants, organisation hiérarchique et sauvegardes automatisées.",
    changes: [
      {
        type: "feature",
        label:
          "Analyse IA Gemini, résumés automatiques, tags thématiques et recherche sémantique vectorielle (768d).",
      },
      {
        type: "feature",
        label:
          "Sections et sous-dossiers hiérarchiques avec sélecteur de recherche rapide, glisser-déposer et verrouillage par mot de passe.",
      },
      {
        type: "feature",
        label:
          "Aperçus visuels persistants sur les cartes, mode Vue Web avec capture automatique pour les sites bloquant les iframes et sauvegarde à la volée.",
      },
      {
        type: "feature",
        label:
          "Sauvegarde automatique sur Google Drive, export/import local compressé (.zip / .json) sans doublons et synchronisation Meta / extension Chrome.",
      },
      {
        type: "improvement",
        label:
          "Application installable en PWA (mode hors-ligne partiel) et configuration prête pour le déploiement Vercel.",
      },
    ],
  },
];
