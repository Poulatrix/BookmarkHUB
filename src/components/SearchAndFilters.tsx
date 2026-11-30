import React, { useState, useMemo } from "react";
import {
  Search,
  Sparkles,
  LayoutGrid,
  List,
  Share2,
  Star,
  X,
  SlidersHorizontal,
  Loader2,
  Tag,
  Check,
  RotateCcw,
  ChevronDown,
  ChevronUp,
  Lock,
  Unlock,
} from "lucide-react";
import { ViewMode } from "../types";
import {
  buildSectionTree,
  flattenSectionTree,
  getEffectiveLockName,
  isPathProtected,
} from "../lib/sectionUtils";

export type SearchFieldTarget = "all" | "title" | "summary" | "description" | "tags";
export type TagMatchMode = "or" | "and";

interface SearchControlsBarProps {
  searchQuery: string;
  onSearchChange: (q: string) => void;
  searchFieldTarget: SearchFieldTarget;
  isVectorMode: boolean;
  onToggleVectorMode: (enabled: boolean) => void;
  isVectorSearching: boolean;
  selectedTagsCount: number;
  showAdvancedPanel: boolean;
  onToggleAdvancedPanel: () => void;
  viewMode: ViewMode;
  onToggleViewMode: (mode: ViewMode) => void;
  onlyFavorites: boolean;
  onToggleFavorites: () => void;
  sortBy: "recent" | "oldest" | "title";
  onSortChange: (sort: "recent" | "oldest" | "title") => void;
}

export function SearchControlsBar({
  searchQuery,
  onSearchChange,
  searchFieldTarget,
  isVectorMode,
  onToggleVectorMode,
  isVectorSearching,
  selectedTagsCount,
  showAdvancedPanel,
  onToggleAdvancedPanel,
  viewMode,
  onToggleViewMode,
  onlyFavorites,
  onToggleFavorites,
  sortBy,
  onSortChange,
}: SearchControlsBarProps) {
  return (
    <div className="flex flex-col md:flex-row gap-2 items-stretch md:items-center justify-between">
      {/* Main Search Input */}
      <div className="relative flex-1 min-w-0">
        <div className="absolute left-3 top-1/2 -translate-y-1/2 flex items-center text-mut pointer-events-none">
          {isVectorSearching ? (
            <Loader2 className="w-4 h-4 animate-spin text-ink dark:text-acc" strokeWidth={1.9} />
          ) : isVectorMode ? (
            <Sparkles className="w-4 h-4 text-ink dark:text-acc" strokeWidth={1.9} />
          ) : (
            <Search className="w-4 h-4" strokeWidth={1.9} />
          )}
        </div>

        <input
          id="main-search-input"
          type="text"
          value={searchQuery}
          onChange={(e) => onSearchChange(e.target.value)}
          placeholder={
            isVectorMode
              ? "Recherche sémantique IA (ex: outils de performance web, tutoriels TypeScript)..."
              : searchFieldTarget === "all"
              ? "Rechercher par mots-clés dans le titre, résumé IA, description ou tags..."
              : `Rechercher dans : ${searchFieldTarget}...`
          }
          className={`w-full h-9 pl-9 pr-32 bg-app border rounded-ctl text-[13px] text-ink placeholder:text-mut focus:outline-none transition-colors ${
            isVectorMode
              ? "border-ink dark:border-acc"
              : "border-line focus:border-ink dark:focus:border-acc"
          }`}
        />

        {searchQuery && (
          <button
            type="button"
            onClick={() => onSearchChange("")}
            className="absolute right-[104px] top-1/2 -translate-y-1/2 text-mut hover:text-ink p-1 cursor-pointer"
            title="Effacer la recherche"
          >
            <X className="w-3.5 h-3.5" strokeWidth={1.9} />
          </button>
        )}

        {/* Mode toggle button inside search input */}
        <div className="absolute right-1.5 top-1/2 -translate-y-1/2 flex items-center">
          <button
            type="button"
            onClick={() => onToggleVectorMode(!isVectorMode)}
            className={`px-2 py-1 text-[11px] font-semibold rounded-[5px] flex items-center gap-1 transition-colors cursor-pointer whitespace-nowrap ${
              isVectorMode
                ? "bg-acc text-accink"
                : "bg-wbg text-mut hover:text-ink border border-line"
            }`}
            title={
              isVectorMode
                ? "Mode vectoriel actif (embeddings gemini-embedding-2)"
                : "Activer la recherche sémantique IA"
            }
          >
            <Sparkles className="w-3 h-3" strokeWidth={1.9} />
            <span>{isVectorMode ? "Vector IA" : "Mots-clés"}</span>
          </button>
        </div>
      </div>

      {/* Action icons, Sort & View Controls */}
      <div className="flex items-center gap-1.5 sm:gap-2 justify-end overflow-x-auto scrollbar-none shrink-0">
        {/* Advanced Filters Button */}
        <button
          type="button"
          onClick={onToggleAdvancedPanel}
          className={`h-9 flex items-center gap-1.5 px-2.5 sm:px-3 rounded-ctl text-[12px] font-semibold border transition-colors cursor-pointer whitespace-nowrap shrink-0 ${
            showAdvancedPanel || selectedTagsCount > 0 || searchFieldTarget !== "all"
              ? "bg-wbg border-ink/30 dark:border-acc/50 text-ink"
              : "bg-panel border-line text-mut hover:text-ink hover:bg-hov"
          }`}
          title="Filtres avancés & sélection multiple de tags"
        >
          <SlidersHorizontal className="w-4 h-4" strokeWidth={1.9} />
          <span>Filtres</span>
          {selectedTagsCount > 0 && (
            <span className="px-1.5 py-0.5 rounded-[4px] bg-acc text-accink text-[10px] font-bold tabular-nums leading-none">
              {selectedTagsCount}
            </span>
          )}
          {showAdvancedPanel ? (
            <ChevronUp className="w-3.5 h-3.5" strokeWidth={1.9} />
          ) : (
            <ChevronDown className="w-3.5 h-3.5" strokeWidth={1.9} />
          )}
        </button>

        {/* Favorites filter */}
        <button
          type="button"
          onClick={onToggleFavorites}
          className={`h-9 flex items-center gap-1.5 px-2.5 sm:px-3 rounded-ctl text-[12px] font-semibold border transition-colors cursor-pointer whitespace-nowrap shrink-0 ${
            onlyFavorites
              ? "bg-acc border-acc text-accink"
              : "bg-panel border-line text-mut hover:text-ink hover:bg-hov"
          }`}
          title="Filtrer par favoris"
        >
          <Star
            className={`w-4 h-4 ${onlyFavorites ? "fill-current" : ""}`}
            strokeWidth={1.9}
          />
          <span className="hidden sm:inline">Favoris</span>
        </button>

        {/* Sort dropdown */}
        <select
          value={sortBy}
          onChange={(e) => onSortChange(e.target.value as "recent" | "oldest" | "title")}
          className="h-9 px-2.5 bg-panel border border-line rounded-ctl text-[12px] font-medium text-ink focus:outline-none focus:border-ink dark:focus:border-acc cursor-pointer shrink-0"
        >
          <option value="recent">Plus récents</option>
          <option value="oldest">Plus anciens</option>
          <option value="title">Alphabétique</option>
        </select>

        {/* View mode toggle */}
        <div className="flex bg-panel p-0.5 rounded-ctl border border-line h-9 items-center shrink-0">
          <button
            type="button"
            onClick={() => onToggleViewMode("grid")}
            className={`w-8 h-full rounded-[5px] flex items-center justify-center transition-colors cursor-pointer ${
              viewMode === "grid"
                ? "bg-acc text-accink"
                : "text-mut hover:text-ink"
            }`}
            title="Vue Grille"
          >
            <LayoutGrid className="w-4 h-4" strokeWidth={1.9} />
          </button>
          <button
            type="button"
            onClick={() => onToggleViewMode("list")}
            className={`w-8 h-full rounded-[5px] flex items-center justify-center transition-colors cursor-pointer ${
              viewMode === "list"
                ? "bg-acc text-accink"
                : "text-mut hover:text-ink"
            }`}
            title="Vue Liste"
          >
            <List className="w-4 h-4" strokeWidth={1.9} />
          </button>
          <button
            type="button"
            onClick={() => onToggleViewMode("graph")}
            className={`w-8 h-full rounded-[5px] flex items-center justify-center transition-colors cursor-pointer ${
              viewMode === "graph"
                ? "bg-acc text-accink"
                : "text-mut hover:text-ink"
            }`}
            title="Vue Graphe de Connaissance (Interconnexions sémantiques & thématiques)"
          >
            <Share2 className="w-4 h-4" strokeWidth={1.9} />
          </button>
        </div>
      </div>
    </div>
  );
}

interface SearchFiltersExtrasProps {
  showAdvancedPanel: boolean;
  searchQuery: string;
  onSearchChange: (q: string) => void;
  searchFieldTarget: SearchFieldTarget;
  onSearchFieldTargetChange: (target: SearchFieldTarget) => void;
  vectorThreshold: number;
  onVectorThresholdChange: (threshold: number) => void;
  categories: { name: string; count: number }[];
  selectedCategory: string;
  onSelectCategory: (cat: string) => void;
  allTags: { name: string; count: number }[];
  selectedTags: string[];
  onToggleTag: (tag: string) => void;
  onClearTags: () => void;
  tagMatchMode: TagMatchMode;
  onToggleTagMatchMode: () => void;
  onlyFavorites: boolean;
  onResetAllFilters: () => void;
  publicTotalCount?: number;
  protectedSections?: string[];
  unlockedSections?: string[];
  onOpenProtectSection?: () => void;
  onManageSectionLock?: (sectionName: string) => void;
}

export function SearchFiltersExtras({
  showAdvancedPanel,
  searchQuery,
  onSearchChange,
  searchFieldTarget,
  onSearchFieldTargetChange,
  vectorThreshold,
  onVectorThresholdChange,
  categories,
  selectedCategory,
  onSelectCategory,
  allTags,
  selectedTags,
  onToggleTag,
  onClearTags,
  tagMatchMode,
  onToggleTagMatchMode,
  onlyFavorites,
  onResetAllFilters,
  publicTotalCount,
  protectedSections = [],
  unlockedSections = [],
  onOpenProtectSection,
  onManageSectionLock,
}: SearchFiltersExtrasProps) {
  const [tagSearchInput, setTagSearchInput] = useState("");

  const protectedSet = useMemo(() => new Set(protectedSections), [protectedSections]);
  const unlockedSet = useMemo(() => new Set(unlockedSections), [unlockedSections]);

  const flatCategories = useMemo(
    () => flattenSectionTree(buildSectionTree(categories)),
    [categories]
  );

  const filteredTags = useMemo(() => {
    if (!tagSearchInput.trim()) return allTags;
    const q = tagSearchInput.toLowerCase().trim();
    return allTags.filter((t) => t.name.toLowerCase().includes(q));
  }, [allTags, tagSearchInput]);

  const hasActiveFilters =
    searchQuery.trim() !== "" ||
    selectedCategory !== "all" ||
    selectedTags.length > 0 ||
    onlyFavorites;

  return (
    <div className="space-y-3 mb-5">
      {/* Advanced Filters Drawer Panel */}
      {showAdvancedPanel && (
        <div className="p-4 bg-panel border border-line rounded-card space-y-4">
          <div className="grid grid-cols-1 lg:grid-cols-3 gap-4 items-start">
            {/* Field Target selector */}
            <div className="space-y-1.5">
              <label className="text-[11px] font-bold text-mut uppercase tracking-[0.06em] block">
                Cibler la recherche de mots-clés
              </label>
              <div className="grid grid-cols-2 gap-1.5">
                {[
                  { id: "all", label: "Partout" },
                  { id: "title", label: "Titre" },
                  { id: "summary", label: "Résumé IA" },
                  { id: "description", label: "Description" },
                ].map((f) => (
                  <button
                    key={f.id}
                    type="button"
                    onClick={() => onSearchFieldTargetChange(f.id as SearchFieldTarget)}
                    className={`px-2.5 py-1.5 rounded-ctl text-[12px] font-semibold border text-left transition-colors cursor-pointer ${
                      searchFieldTarget === f.id
                        ? "bg-acc text-accink border-acc"
                        : "bg-app border-line text-mut hover:text-ink hover:bg-hov"
                    }`}
                  >
                    {f.label}
                  </button>
                ))}
              </div>
            </div>

            {/* Semantic Vector Sensitivity */}
            <div className="space-y-1.5">
              <div className="flex items-center justify-between">
                <label className="text-[11px] font-bold text-mut uppercase tracking-[0.06em] flex items-center gap-1.5">
                  <Sparkles className="w-3.5 h-3.5 text-ink dark:text-acc" strokeWidth={1.9} />
                  <span>Seuil sémantique</span>
                </label>
                <span className="text-[12px] text-ink font-bold tabular-nums">
                  {Math.round(vectorThreshold * 100)}%
                </span>
              </div>
              <input
                type="range"
                min="0.10"
                max="0.75"
                step="0.05"
                value={vectorThreshold}
                onChange={(e) => onVectorThresholdChange(parseFloat(e.target.value))}
                className="w-full accent-[var(--acc)] cursor-pointer"
              />
              <p className="text-[11px] text-mut">
                Proximité cosinus minimale requise pour inclure les résultats vectoriels.
              </p>
            </div>

            {/* Multi-tag mode & reset */}
            <div className="space-y-1.5">
              <div className="flex items-center justify-between">
                <label className="text-[11px] font-bold text-mut uppercase tracking-[0.06em]">
                  Combinaison des tags
                </label>
                {selectedTags.length > 0 && (
                  <button
                    type="button"
                    onClick={onClearTags}
                    className="text-[11px] font-semibold text-ink hover:underline cursor-pointer"
                  >
                    Désélectionner ({selectedTags.length})
                  </button>
                )}
              </div>
              <div className="flex items-center gap-1.5">
                <button
                  type="button"
                  onClick={onToggleTagMatchMode}
                  className={`flex-1 py-1.5 px-2.5 rounded-ctl text-[12px] font-semibold border flex items-center justify-center cursor-pointer transition-colors ${
                    tagMatchMode === "and"
                      ? "bg-acc text-accink border-acc"
                      : "bg-app border-line text-mut hover:text-ink"
                  }`}
                >
                  <span>Tous (ET)</span>
                </button>
                <button
                  type="button"
                  onClick={onToggleTagMatchMode}
                  className={`flex-1 py-1.5 px-2.5 rounded-ctl text-[12px] font-semibold border flex items-center justify-center cursor-pointer transition-colors ${
                    tagMatchMode === "or"
                      ? "bg-acc text-accink border-acc"
                      : "bg-app border-line text-mut hover:text-ink"
                  }`}
                >
                  <span>Au moins un (OU)</span>
                </button>
              </div>
            </div>
          </div>

          {/* Tag Cloud with multiple selection */}
          <div className="pt-3 border-t border-line space-y-2">
            <div className="flex items-center justify-between gap-3">
              <span className="text-[11px] font-bold text-mut uppercase tracking-[0.06em] flex items-center gap-1.5">
                <Tag className="w-3.5 h-3.5" strokeWidth={1.9} />
                <span>Sélection multiple de tags ({allTags.length})</span>
              </span>
              <input
                type="text"
                placeholder="Filtrer les tags..."
                value={tagSearchInput}
                onChange={(e) => setTagSearchInput(e.target.value)}
                className="px-2.5 py-1 bg-app border border-line rounded-ctl text-[12px] text-ink placeholder:text-mut focus:outline-none focus:border-ink dark:focus:border-acc w-36 sm:w-48"
              />
            </div>

            <div className="flex flex-wrap gap-1.5 max-h-36 overflow-y-auto pr-1">
              {filteredTags.length === 0 ? (
                <span className="text-[12px] text-mut">Aucun tag trouvé.</span>
              ) : (
                filteredTags.map((tag) => {
                  const isSelected = selectedTags.includes(tag.name);
                  return (
                    <button
                      key={tag.name}
                      type="button"
                      onClick={() => onToggleTag(tag.name)}
                      className={`px-2 py-1 rounded-[5px] text-[11px] font-semibold flex items-center gap-1.5 border transition-colors cursor-pointer ${
                        isSelected
                          ? "bg-acc text-accink border-acc"
                          : "bg-wbg hover:bg-hov text-mut hover:text-ink border-line"
                      }`}
                    >
                      {isSelected ? (
                        <Check className="w-3 h-3" strokeWidth={2.2} />
                      ) : (
                        <span className="opacity-60">#</span>
                      )}
                      <span>{tag.name}</span>
                      <span
                        className={`text-[10px] px-1 py-0.2 rounded-[4px] tabular-nums ${
                          isSelected ? "bg-black/15" : "bg-panel border border-line"
                        }`}
                      >
                        {tag.count}
                      </span>
                    </button>
                  );
                })
              )}
            </div>
          </div>
        </div>
      )}

      {/* Active filters indicators bar */}
      {hasActiveFilters && (
        <div className="flex flex-wrap items-center gap-2 text-[12px]">
          <span className="text-mut text-[11px] font-semibold uppercase tracking-wider">
            Filtres actifs :
          </span>

          {searchQuery && (
            <span className="flex items-center gap-1.5 px-2.5 py-1 bg-panel border border-line text-ink rounded-[5px]">
              <span>
                Recherche : <strong>"{searchQuery}"</strong>
              </span>
              <button
                type="button"
                onClick={() => onSearchChange("")}
                className="text-mut hover:text-ink cursor-pointer"
              >
                <X className="w-3 h-3" strokeWidth={1.9} />
              </button>
            </span>
          )}

          {selectedTags.map((tag) => (
            <span
              key={tag}
              className="flex items-center gap-1.5 px-2.5 py-1 bg-acc text-accink font-semibold rounded-[5px]"
            >
              <Tag className="w-3 h-3" strokeWidth={1.9} />
              <span>#{tag}</span>
              <button
                type="button"
                onClick={() => onToggleTag(tag)}
                className="hover:opacity-70 cursor-pointer"
              >
                <X className="w-3 h-3" strokeWidth={1.9} />
              </button>
            </span>
          ))}

          {selectedCategory !== "all" && (
            <span className="flex items-center gap-1.5 px-2.5 py-1 bg-panel border border-line text-ink rounded-[5px]">
              <span>
                Section : <strong>{selectedCategory}</strong>
              </span>
              <button
                type="button"
                onClick={() => onSelectCategory("all")}
                className="text-mut hover:text-ink cursor-pointer"
              >
                <X className="w-3 h-3" strokeWidth={1.9} />
              </button>
            </span>
          )}

          <button
            type="button"
            onClick={onResetAllFilters}
            className="flex items-center gap-1 px-2.5 py-1 text-mut hover:text-ink hover:bg-hov border border-transparent hover:border-line rounded-ctl transition-colors ml-auto text-[11px] font-semibold cursor-pointer"
          >
            <RotateCcw className="w-3 h-3" strokeWidth={1.9} />
            <span>Réinitialiser</span>
          </button>
        </div>
      )}

      {/* Mobile/Tablet quick section & sub-folder switcher — Desktop uses Sidebar */}
      <div className="lg:hidden flex items-center gap-1.5 overflow-x-auto pb-1">
        <button
          type="button"
          onClick={() => onSelectCategory("all")}
          className={`px-3 py-1.5 rounded-ctl text-[12px] font-semibold whitespace-nowrap shrink-0 border transition-colors cursor-pointer ${
            selectedCategory === "all"
              ? "bg-acc text-accink border-acc"
              : "bg-panel hover:bg-hov text-mut hover:text-ink border-line"
          }`}
        >
          Toutes ({publicTotalCount ?? categories.reduce((acc, c) => acc + c.count, 0)})
        </button>

        {flatCategories.map((cat) => {
          const isProtected = isPathProtected(cat.fullPath, protectedSet);
          const isLocked = getEffectiveLockName(cat.fullPath, protectedSet, unlockedSet) !== null;
          const isUnlocked = isProtected && !isLocked;
          return (
            <button
              key={cat.fullPath}
              type="button"
              onClick={() => onSelectCategory(cat.fullPath)}
              title={
                isProtected
                  ? isUnlocked
                    ? "Section protégée (déverrouillée pour cette session)"
                    : "Section protégée par mot de passe (masquée de « Toutes »)"
                  : cat.fullPath
              }
              className={`px-3 py-1.5 rounded-ctl text-[12px] font-semibold whitespace-nowrap shrink-0 border transition-colors flex items-center gap-1.5 cursor-pointer ${
                selectedCategory === cat.fullPath
                  ? "bg-acc text-accink border-acc"
                  : "bg-panel hover:bg-hov text-mut hover:text-ink border-line"
              }`}
            >
              {isProtected &&
                (isUnlocked ? (
                  <Unlock className="w-3 h-3 text-ok shrink-0" strokeWidth={1.9} />
                ) : (
                  <Lock className="w-3 h-3 shrink-0" strokeWidth={1.9} />
                ))}
              <span>{cat.depth > 0 ? cat.fullPath : cat.label}</span>
              <span
                className={`text-[10px] px-1.5 py-0.2 rounded-[4px] tabular-nums ${
                  selectedCategory === cat.fullPath
                    ? "bg-black/15"
                    : "bg-wbg border border-line"
                }`}
              >
                {isLocked ? "•" : cat.totalCount}
              </span>
            </button>
          );
        })}

        {selectedCategory !== "all" &&
          onManageSectionLock &&
          protectedSet.has(selectedCategory) && (
            <button
              type="button"
              onClick={() => onManageSectionLock(selectedCategory)}
              className="px-2.5 py-1.5 rounded-ctl text-[12px] font-semibold whitespace-nowrap shrink-0 bg-panel hover:bg-hov text-ink border border-line flex items-center gap-1.5 transition-colors cursor-pointer"
            >
              <Lock className="w-3 h-3" strokeWidth={1.9} />
              <span>Gérer verrou</span>
            </button>
          )}

        {onOpenProtectSection && (
          <button
            type="button"
            onClick={() => {
              if (
                selectedCategory !== "all" &&
                protectedSet.has(selectedCategory) &&
                onManageSectionLock
              ) {
                onManageSectionLock(selectedCategory);
              } else {
                onOpenProtectSection();
              }
            }}
            className="ml-auto px-2.5 py-1.5 rounded-ctl text-[12px] font-semibold whitespace-nowrap shrink-0 bg-panel hover:bg-hov text-ink border border-line flex items-center gap-1.5 transition-colors cursor-pointer"
          >
            <Lock className="w-3 h-3" strokeWidth={1.9} />
            <span>Protéger</span>
          </button>
        )}
      </div>
    </div>
  );
}
