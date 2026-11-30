# Prompt à donner à Google AI Studio – Refonte visuelle d’Ecomi Drive

> Joindre aussi le fichier `ecomi-drive-v2.html` comme **référence visuelle** (ouvre-le dans un navigateur pour voir le rendu cible).

---

## 1. Mission

Refais **uniquement l’habillage visuel** (UI) de l’application existante pour qu’il corresponde exactement au design décrit ci-dessous et à la maquette `ecomi-drive-v2.html`.

**Ne modifie pas** : la logique métier, les services (`src/services`, `src/server`, `api/`), les types, les utilitaires, Firebase, l’authentification, les calculs, les textes fonctionnels et les noms de menus. Tout ce qui marche aujourd’hui doit continuer à marcher à l’identique.

Stack actuelle à conserver : React 19, Vite, Tailwind CSS 4, lucide-react, thème clair/sombre via la classe `dark` sur `<html>`.

## 2. Principes de design

- Look **professionnel, sobre, dense** (outil de gestion d’usine), pas « jouet » : **aucun arrondi en pilule**, aucun `rounded-full` sur les boutons, champs, badges, cartes.
- **Une seule couleur d’accent** : lime en mode clair, orange en mode sombre. Le vert et le rouge servent uniquement aux statuts (OK / anomalie).
- **Cartes KPI toutes neutres** (même fond que les autres panneaux). Interdit : cartes KPI de couleurs différentes (violet, bleu, vert…).
- Remplacer **toutes** les couleurs codées en dur `sky-*`, `indigo-*`, `violet-*`, `purple-*`, `blue-*`, `amber-*` (hors statuts) par les variables ci-dessous.
- **Mode clair : sidebar claire (blanche) uniquement.** Pas de sidebar foncée en mode clair.

## 3. Typographie

- Police unique : **Plus Jakarta Sans** (Google Fonts, graisses 400, 500, 600, 700, 800). Remplace Inter et JetBrains Mono partout, y compris pour les chiffres.
- Chiffres alignés : `font-variant-numeric: tabular-nums` sur tout le body.
- Taille de base **13px**, interligne 1.45.

| Élément | Taille / graisse | Détails |
|---|---|---|
| Titre de page (h1) | 21px / 800 | letter-spacing -0.02em |
| Valeur KPI | 26px / 800 | letter-spacing -0.03em |
| Titre de panneau | 14px / 700 | |
| Libellé KPI / menu | 12–13px / 600 | |
| En-tête de tableau | 10.5px / 700 | MAJUSCULES, letter-spacing 0.06em, couleur `--mut` |
| Label de section (« Menu principal ») | 10px / 700 | MAJUSCULES, letter-spacing 0.08em |
| Badge de statut | 11px / 700 | |
| Texte secondaire | 11–12px / 500 | couleur `--mut` |

## 4. Couleurs (variables CSS)

Mets ceci dans `src/index.css` (Tailwind 4) :

```css
@import "tailwindcss";
@import url('https://fonts.googleapis.com/css2?family=Plus+Jakarta+Sans:wght@400;500;600;700;800&display=swap');

@variant dark (&:where(.dark, .dark *, [data-theme="dark"], [data-theme="dark"] *));

:root {
  --app: #f2f4f6;      /* fond de page */
  --panel: #ffffff;    /* cartes, panneaux, sidebar */
  --ink: #161b26;      /* texte principal */
  --mut: #7a8494;      /* texte secondaire */
  --line: #e3e7ec;     /* bordures */
  --hov: #f6f8fa;      /* survol de ligne / en-tête tableau */
  --wbg: #f1f3f6;      /* fond neutre (badges, pistes) */
  --acc: #c6f24e;      /* ACCENT (lime) */
  --accink: #161b26;   /* texte sur accent */
  --sbink: #5b6575;    /* texte menu sidebar */
  --sbhov: #f3f5f7;    /* survol menu sidebar */
  --ok: #15803d;  --okbg: #e7f6ec;
  --ko: #dc2626;  --kobg: #fdecec;
}
html.dark, [data-theme="dark"] {
  --app: #0c0a09;
  --panel: #171310;
  --ink: #f5efe9;
  --mut: #988c80;
  --line: #2a231d;
  --hov: #1d1814;
  --wbg: #221c17;
  --acc: #ff7a1a;      /* ACCENT (orange) */
  --accink: #1a0d03;
  --sbink: #a89b8e;
  --sbhov: #15110e;
  --ok: #4ade80;  --okbg: #12261a;
  --ko: #fb7185;  --kobg: #2c1417;
}
/* Sidebar en mode sombre : plus sombre que le fond (#080605), bordure #221c17 */

@theme inline {
  --color-app: var(--app);
  --color-panel: var(--panel);
  --color-ink: var(--ink);
  --color-mut: var(--mut);
  --color-line: var(--line);
  --color-hov: var(--hov);
  --color-wbg: var(--wbg);
  --color-acc: var(--acc);
  --color-accink: var(--accink);
  --color-ok: var(--ok);   --color-okbg: var(--okbg);
  --color-ko: var(--ko);   --color-kobg: var(--kobg);
  --font-sans: 'Plus Jakarta Sans', system-ui, sans-serif;
  --radius-card: 10px;
  --radius-ctl: 7px;
}

body {
  font-family: var(--font-sans);
  font-size: 13px; line-height: 1.45;
  font-variant-numeric: tabular-nums;
  background: var(--app); color: var(--ink);
}
```

Utilise ensuite des classes sémantiques : `bg-app`, `bg-panel`, `text-ink`, `text-mut`, `border-line`, `bg-acc text-accink`, `rounded-card`, `rounded-ctl`, etc. **Plus de couleur « slate-* » ni de `dark:` dispersés** : les variables gèrent déjà clair/sombre.

## 5. Géométrie

- Rayon : **10px** cartes/panneaux (`rounded-card`), **7px** boutons, champs, éléments de menu, icônes carrées (`rounded-ctl`), **5px** badges de statut, **4px** compteurs du menu.
- Bordures : **1px** `border-line` sur tous les panneaux. **Pas d’ombres** (ou `shadow-none`).
- Espacements : padding de page `22px 28px`, écart entre blocs **16px**, écart entre cartes KPI **12px**, padding de carte KPI `16px 18px`, en-tête de panneau `14px 18px`, cellules de tableau `11px 18px`.
- Icônes : lucide-react, **16px**, `strokeWidth={1.9}`.

## 6. Composants

**Sidebar** (largeur **236px**, fixe, pleine hauteur, fond `--panel` en clair / `#080605` en sombre, bordure droite 1px)
- Haut : logo existant (garde l’image actuelle) + « Ecomi Drive » 15px/800 + sous-titre « ERP · ODOO » 9.5px MAJ.
- Label de section « MENU PRINCIPAL ».
- Items de menu : hauteur ~34px, `padding 8px 10px`, gap 10px, `rounded-ctl`, 13px/600, texte `--sbink`, survol `--sbhov`. **Actif : fond `--acc`, texte `--accink`.** Compteurs à droite (rectangle 4px, 10.5px/700, fond `--wbg`) ; compteurs d’anomalies en `--ko` sur `--kobg`.
- Bas : séparateur 1px, avatar carré 30px `rounded-ctl` fond `--acc` avec initiales, nom 13px/600 + « Ecomi Admin » 10.5px `--mut`, boutons mode jour/nuit et déconnexion.

**En-tête de page (TopNav)** : à gauche h1 + sous-titre `--mut` 12px ; à droite champ de recherche (`rounded-ctl`, bordure `--line`, fond `--panel`, icône loupe, largeur min 230px) et bouton « Synchro Odoo » (fond `--acc`, texte `--accink`, `rounded-ctl`, 700, icône refresh). Cloche et réglages : boutons carrés `rounded-ctl` avec bordure. Plus de `backdrop-blur`, plus de `rounded-full`.

**Cartes KPI** (4 colonnes) : fond `--panel`, bordure `--line`, `rounded-card`. En haut : pastille icône **28px `rounded-ctl`** (fond `--acc`, icône `--accink` en clair ; fond `#2b1a0d`, icône `--acc` en sombre) + libellé 12px/600 `--mut`. Puis la valeur 26px/800, puis une ligne 11.5px `--mut` (variation en `--ok`/`--ko` 700). Option : barre de progression 5px, fond `--wbg`, remplissage `--acc`.

**Panneaux** : en-tête (titre 14px/700 + à droite contrôle), bordure basse 1px, corps `padding 16px 18px`.

**Contrôle segmenté** (Mois / Trimestre / Année) : bordure `--line`, `rounded-ctl`, items 11.5px/600 `--mut`, actif fond `--ink` texte `--panel`.

**Graphique** : axe Y avec graduations à gauche, lignes de grille horizontales `--line`, barres `rounded-t-[3px]`, série principale `--acc`, série secondaire `--mut` à 40 % d’opacité, légende dessous. Pas de dégradés.

**Tableaux** : en-tête `--hov`, texte MAJ comme ci-dessus ; lignes séparées par 1px `--line` ; survol de ligne `--hov` ; montants alignés à droite ; première colonne « Référence » en 700 avec le client en dessous (11px `--mut`).

**Badges de statut** : inline-flex, gap 6px, `rounded-[5px]`, `padding 2px 8px`, 11px/700, **point rond de 6px** devant. OK = `--ok` sur `--okbg` ; anomalie = `--ko` sur `--kobg` ; neutre = `--mut` sur `--wbg`.

**Boutons** : primaire = fond `--acc`, texte `--accink`, `rounded-ctl`, `padding 8px 14px`, 700. Secondaire = fond `--panel`, bordure `--line`, texte `--ink`.

**Modales, formulaires, DataTable, vues Pointages / Moules / Facturation / Encours / Explorateur** : applique les **mêmes** tokens (fonds, bordures, rayons, badges, boutons). Aucun élément ne doit rester avec l’ancien style (bleu ciel, violet, coins très arrondis).

## 7. Ordre de travail (fais une étape à la fois et attends mon OK)

1. `src/index.css` : variables, police, `@theme`. Vérifie que le mode clair/sombre existant fonctionne toujours.
2. `src/components/Sidebar.tsx`.
3. `src/components/TopNav.tsx` (+ `Header.tsx` si utilisé).
4. `src/components/KpiSummaryCards.tsx` et `src/components/HomeDashboard/HomeDashboardView.tsx`.
5. `src/components/DataTable/DataTable.tsx` et les tableaux (badges, en-têtes, survol).
6. Vues : BillingReport, WipPurchasesOutflow, UninvoicedOrdersReport, TimesheetAudit, MouldWeightCheck.
7. Modales (`*Modal.tsx`), `LoginPage.tsx`.
8. Passe finale : recherche de `sky-`, `indigo-`, `violet-`, `purple-`, `rounded-full`, `rounded-2xl`, `rounded-3xl`, `shadow-` pour éliminer les restes.

## 8. Critères de validation

- [ ] Une seule police (Plus Jakarta Sans), chiffres alignés.
- [ ] Aucun élément en pilule ; rayons 10 / 7 / 5 px uniquement.
- [ ] Accent : lime en clair, orange en sombre ; pas d’autre couleur vive hors vert/rouge de statut.
- [ ] 4 cartes KPI identiques en fond, une icône d’accent chacune.
- [ ] Sidebar blanche en clair, quasi noire en sombre ; item actif plein `--acc`.
- [ ] Aucune régression fonctionnelle (connexion Odoo, exports, filtres, pointages).
- [ ] Rendu fidèle à `ecomi-drive-v2.html` en clair et en sombre, sur desktop et mobile.
