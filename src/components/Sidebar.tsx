import React, { useState, useMemo, useRef, useEffect } from "react";
import { useAuth } from "../context/AuthContext";
import { PWAInstallButton } from "./PWAInstallButton";
import {
  Bookmark,
  Sparkles,
  LogOut,
  MessageSquareText,
  Laptop,
  Share2,
  Download,
  Layers,
  Star,
  Folder,
  FolderOpen,
  Lock,
  Unlock,
  X,
  FolderPlus,
  Check,
  ChevronRight,
  ChevronDown,
  Trash2,
  Settings,
} from "lucide-react";
import {
  SectionTreeNode,
  buildChildSectionPath,
  buildSectionTree,
  getEffectiveLockName,
  getSectionAncestors,
  isPathProtected,
} from "../lib/sectionUtils";

const SIDEBAR_WIDTH_KEY = "bm_sidebar_width";
const MIN_SIDEBAR_WIDTH = 220;
const MAX_SIDEBAR_WIDTH = 460;
const DEFAULT_SIDEBAR_WIDTH = 268;

function clampSidebarWidth(value: number): number {
  if (!Number.isFinite(value)) return DEFAULT_SIDEBAR_WIDTH;
  return Math.max(MIN_SIDEBAR_WIDTH, Math.min(MAX_SIDEBAR_WIDTH, Math.round(value)));
}

interface SidebarProps {
  isOpenMobile: boolean;
  onCloseMobile: () => void;
  onOpenAskAi: () => void;
  onOpenExtensionModal: () => void;
  onOpenMetaModal: () => void;
  onOpenSettings: () => void;
  isDriveConnected?: boolean;
  autoBackupPending?: boolean;
  onExportJson: () => void;
  accessibleCount: number;
  publicTotalCount: number;
  favoritesCount: number;
  onlyFavorites: boolean;
  onToggleFavorites: () => void;
  categories: { name: string; count: number }[];
  selectedCategory: string;
  onSelectCategory: (cat: string) => void;
  protectedSections: string[];
  unlockedSections: string[];
  onOpenProtectSection: (initialSection?: string) => void;
  onManageSectionLock: (sectionName: string) => void;
  onCreateSection: (sectionName: string) => void;
  onDeleteEmptySection?: (sectionName: string) => void;
  isDraggingBookmark: boolean;
  draggedBookmarkIds: string[];
  onDropBookmarksToSection: (bookmarkIds: string[], targetSection: string) => void;
  onDropBookmarksToFavorites: (bookmarkIds: string[]) => void;
}

export function Sidebar({
  isOpenMobile,
  onCloseMobile,
  onOpenAskAi,
  onOpenExtensionModal,
  onOpenMetaModal,
  onOpenSettings,
  isDriveConnected = false,
  autoBackupPending = false,
  onExportJson,
  accessibleCount,
  publicTotalCount,
  favoritesCount,
  onlyFavorites,
  onToggleFavorites,
  categories,
  selectedCategory,
  onSelectCategory,
  protectedSections,
  unlockedSections,
  onOpenProtectSection,
  onManageSectionLock,
  onCreateSection,
  onDeleteEmptySection,
  isDraggingBookmark,
  draggedBookmarkIds,
  onDropBookmarksToSection,
  onDropBookmarksToFavorites,
}: SidebarProps) {
  const { user, logout } = useAuth();
  const [dragOverTarget, setDragOverTarget] = useState<string | null>(null);
  const [showNewSectionInput, setShowNewSectionInput] = useState(false);
  const [newSectionName, setNewSectionName] = useState("");
  const [subFolderParent, setSubFolderParent] = useState<string | null>(null);
  const [newSubFolderName, setNewSubFolderName] = useState("");
  const [collapsedSections, setCollapsedSections] = useState<Set<string>>(() => new Set());
  const dragExpandTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  const [desktopWidth, setDesktopWidth] = useState<number>(() => {
    if (typeof window === "undefined") return DEFAULT_SIDEBAR_WIDTH;
    try {
      const saved = window.localStorage.getItem(SIDEBAR_WIDTH_KEY);
      if (saved) {
        return clampSidebarWidth(Number(saved));
      }
    } catch {
      // ignore storage errors
    }
    return DEFAULT_SIDEBAR_WIDTH;
  });
  const [isResizing, setIsResizing] = useState(false);
  const latestWidthRef = useRef(desktopWidth);

  useEffect(() => {
    latestWidthRef.current = desktopWidth;
  }, [desktopWidth]);

  const handleResizePointerDown = (e: React.PointerEvent<HTMLDivElement>) => {
    e.preventDefault();
    const startX = e.clientX;
    const startWidth = latestWidthRef.current;
    setIsResizing(true);

    const prevCursor = document.body.style.cursor;
    const prevUserSelect = document.body.style.userSelect;
    document.body.style.cursor = "col-resize";
    document.body.style.userSelect = "none";

    const handlePointerMove = (moveEvent: PointerEvent) => {
      const nextWidth = clampSidebarWidth(startWidth + (moveEvent.clientX - startX));
      latestWidthRef.current = nextWidth;
      setDesktopWidth(nextWidth);
    };

    const handlePointerUp = () => {
      setIsResizing(false);
      document.body.style.cursor = prevCursor;
      document.body.style.userSelect = prevUserSelect;
      window.removeEventListener("pointermove", handlePointerMove);
      window.removeEventListener("pointerup", handlePointerUp);
      try {
        window.localStorage.setItem(SIDEBAR_WIDTH_KEY, String(latestWidthRef.current));
      } catch {
        // ignore storage errors
      }
    };

    window.addEventListener("pointermove", handlePointerMove);
    window.addEventListener("pointerup", handlePointerUp);
  };

  const handleResetWidth = () => {
    setDesktopWidth(DEFAULT_SIDEBAR_WIDTH);
    latestWidthRef.current = DEFAULT_SIDEBAR_WIDTH;
    try {
      window.localStorage.setItem(SIDEBAR_WIDTH_KEY, String(DEFAULT_SIDEBAR_WIDTH));
    } catch {
      // ignore storage errors
    }
  };

  const protectedSet = useMemo(() => new Set(protectedSections), [protectedSections]);
  const unlockedSet = useMemo(() => new Set(unlockedSections), [unlockedSections]);
  const sectionTree = useMemo(() => buildSectionTree(categories), [categories]);

  // Auto-expand ancestor folders when a nested sub-folder is selected
  useEffect(() => {
    if (!selectedCategory || selectedCategory === "all") return;
    const ancestors = getSectionAncestors(selectedCategory);
    if (ancestors.length <= 1) return;
    setCollapsedSections((prev) => {
      let changed = false;
      const next = new Set(prev);
      for (const anc of ancestors.slice(0, -1)) {
        if (next.delete(anc)) changed = true;
      }
      return changed ? next : prev;
    });
  }, [selectedCategory]);

  useEffect(() => {
    return () => {
      if (dragExpandTimerRef.current) clearTimeout(dragExpandTimerRef.current);
    };
  }, []);

  const extractDraggedIds = (e: React.DragEvent): string[] => {
    try {
      const raw = e.dataTransfer.getData("application/x-bookmark-ids");
      if (raw) {
        const parsed = JSON.parse(raw);
        if (Array.isArray(parsed) && parsed.length > 0) {
          return parsed;
        }
      }
    } catch {
      // ignore parse errors
    }
    return draggedBookmarkIds;
  };

  const handleCreateSectionSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    const clean = newSectionName.trim();
    if (!clean) return;
    onCreateSection(clean);
    setNewSectionName("");
    setShowNewSectionInput(false);
  };

  const handleCreateSubFolderSubmit = (e: React.FormEvent, parentPath: string) => {
    e.preventDefault();
    const fullPath = buildChildSectionPath(parentPath, newSubFolderName);
    if (!fullPath) return;
    onCreateSection(fullPath);
    setCollapsedSections((prev) => {
      const next = new Set(prev);
      next.delete(parentPath);
      return next;
    });
    setNewSubFolderName("");
    setSubFolderParent(null);
  };

  const toggleExpandSection = (sectionPath: string) => {
    setCollapsedSections((prev) => {
      const next = new Set(prev);
      if (next.has(sectionPath)) {
        next.delete(sectionPath);
      } else {
        next.add(sectionPath);
      }
      return next;
    });
  };

  const scheduleDragExpand = (sectionPath: string, hasChildren: boolean) => {
    if (dragExpandTimerRef.current) clearTimeout(dragExpandTimerRef.current);
    if (!hasChildren || !collapsedSections.has(sectionPath)) return;
    dragExpandTimerRef.current = setTimeout(() => {
      setCollapsedSections((prev) => {
        const next = new Set(prev);
        next.delete(sectionPath);
        return next;
      });
    }, 450);
  };

  const clearDragExpand = () => {
    if (dragExpandTimerRef.current) {
      clearTimeout(dragExpandTimerRef.current);
      dragExpandTimerRef.current = null;
    }
  };

  const renderSectionNode = (node: SectionTreeNode): React.ReactNode => {
    const hasChildren = node.children.length > 0;
    const isExpanded = !collapsedSections.has(node.fullPath);
    const isDirectlyProtected = protectedSet.has(node.fullPath);
    const isInheritedProtected = isPathProtected(node.fullPath, protectedSet);
    const effectiveLock = getEffectiveLockName(node.fullPath, protectedSet, unlockedSet);
    const isLocked = effectiveLock !== null;
    const isUnlocked = isInheritedProtected && !isLocked;
    const isSelected = selectedCategory === node.fullPath;
    const isDropHovered = dragOverTarget === node.fullPath;
    const canAddSubFolder = node.depth < 2 && node.fullPath.length < 95;
    const isAddingSubHere = subFolderParent === node.fullPath;

    return (
      <div key={node.fullPath} className="space-y-0.5">
        <div
          onDragOver={(e) => {
            e.preventDefault();
            e.dataTransfer.dropEffect = "move";
            if (dragOverTarget !== node.fullPath) {
              setDragOverTarget(node.fullPath);
              scheduleDragExpand(node.fullPath, hasChildren);
            }
          }}
          onDragLeave={(e) => {
            if (!e.currentTarget.contains(e.relatedTarget as Node)) {
              setDragOverTarget(null);
              clearDragExpand();
            }
          }}
          onDrop={(e) => {
            e.preventDefault();
            e.stopPropagation();
            setDragOverTarget(null);
            clearDragExpand();
            const ids = extractDraggedIds(e);
            if (ids.length > 0) {
              onDropBookmarksToSection(ids, node.fullPath);
            }
          }}
          className={`group flex items-center justify-between gap-1 rounded-ctl border transition-colors ${
            isDropHovered
              ? "bg-acc/20 border-acc text-ink"
              : isSelected
              ? "bg-acc border-acc text-accink"
              : isDraggingBookmark
              ? "border-dashed border-line text-sbink hover:bg-sbhov hover:text-ink"
              : "border-transparent text-sbink hover:text-ink hover:bg-sbhov"
          }`}
        >
          <div className="flex items-center flex-1 min-w-0">
            {hasChildren ? (
              <button
                type="button"
                onClick={(e) => {
                  e.stopPropagation();
                  toggleExpandSection(node.fullPath);
                }}
                aria-label={isExpanded ? `Replier ${node.label}` : `Déplier ${node.label}`}
                className={`pl-1.5 pr-0.5 py-2 flex items-center justify-center shrink-0 cursor-pointer ${
                  isSelected ? "text-accink/80 hover:text-accink" : "text-mut hover:text-ink"
                }`}
              >
                {isExpanded ? (
                  <ChevronDown className="w-3.5 h-3.5" strokeWidth={2} />
                ) : (
                  <ChevronRight className="w-3.5 h-3.5" strokeWidth={2} />
                )}
              </button>
            ) : (
              <span className="w-5 shrink-0" />
            )}

            <button
              type="button"
              onClick={() => {
                onSelectCategory(node.fullPath);
                onCloseMobile();
              }}
              title={
                isInheritedProtected
                  ? isUnlocked
                    ? `${node.fullPath} (déverrouillée)`
                    : `${node.fullPath} (protégée par mot de passe)`
                  : node.fullPath
              }
              className={`flex-1 min-w-0 pr-1.5 py-2 flex items-center gap-2 text-left text-[12.5px] cursor-pointer ${
                isSelected || isDropHovered ? "font-bold" : "font-semibold"
              }`}
            >
              {isInheritedProtected ? (
                isUnlocked ? (
                  <Unlock
                    className={`w-3.5 h-3.5 shrink-0 ${isSelected ? "text-accink" : "text-ok"}`}
                    strokeWidth={1.9}
                  />
                ) : (
                  <Lock className="w-3.5 h-3.5 shrink-0" strokeWidth={1.9} />
                )
              ) : isExpanded && hasChildren ? (
                <FolderOpen className="w-3.5 h-3.5 shrink-0" strokeWidth={1.9} />
              ) : (
                <Folder className="w-3.5 h-3.5 shrink-0" strokeWidth={1.9} />
              )}
              <span className="truncate whitespace-nowrap">{node.label}</span>
            </button>
          </div>

          <div className="pr-1.5 flex items-center gap-0.5 shrink-0">
            {isDropHovered ? (
              <span className="text-[10px] font-bold uppercase tracking-wider whitespace-nowrap px-1">
                Déposer
              </span>
            ) : (
              <>
                {canAddSubFolder && (
                  <button
                    type="button"
                    onClick={(e) => {
                      e.stopPropagation();
                      setSubFolderParent((prev) =>
                        prev === node.fullPath ? null : node.fullPath
                      );
                      setNewSubFolderName("");
                      setCollapsedSections((prev) => {
                        const next = new Set(prev);
                        next.delete(node.fullPath);
                        return next;
                      });
                    }}
                    title={`Ajouter un sous-dossier dans « ${node.label} »`}
                    aria-label={`Ajouter un sous-dossier dans ${node.label}`}
                    className={`p-1 rounded-[4px] opacity-0 group-hover:opacity-100 focus:opacity-100 transition-opacity cursor-pointer ${
                      isSelected
                        ? "text-accink/80 hover:text-accink hover:bg-accink/10"
                        : "text-mut hover:text-ink hover:bg-wbg"
                    }`}
                  >
                    <FolderPlus className="w-3 h-3" strokeWidth={1.9} />
                  </button>
                )}

                {node.totalCount === 0 && !isInheritedProtected && onDeleteEmptySection && (
                  <button
                    type="button"
                    onClick={(e) => {
                      e.stopPropagation();
                      onDeleteEmptySection(node.fullPath);
                    }}
                    title={`Supprimer le dossier vide « ${node.label} »`}
                    aria-label={`Supprimer le dossier vide ${node.label}`}
                    className={`p-1 rounded-[4px] opacity-0 group-hover:opacity-100 focus:opacity-100 transition-opacity cursor-pointer ${
                      isSelected
                        ? "text-accink/80 hover:text-ko"
                        : "text-mut hover:text-ko hover:bg-kobg"
                    }`}
                  >
                    <Trash2 className="w-3 h-3" strokeWidth={1.9} />
                  </button>
                )}

                {isDirectlyProtected ? (
                  <button
                    type="button"
                    onClick={(e) => {
                      e.stopPropagation();
                      onManageSectionLock(node.fullPath);
                    }}
                    title="Gérer le verrou de cette section"
                    className={`p-1 rounded-[4px] transition-colors cursor-pointer ${
                      isSelected
                        ? "text-accink/80 hover:text-accink hover:bg-accink/10"
                        : "text-mut hover:text-ink hover:bg-wbg"
                    }`}
                  >
                    <Lock className="w-3 h-3" strokeWidth={1.9} />
                  </button>
                ) : !isInheritedProtected ? (
                  <button
                    type="button"
                    onClick={(e) => {
                      e.stopPropagation();
                      onOpenProtectSection(node.fullPath);
                    }}
                    title={`Protéger « ${node.fullPath} » par mot de passe`}
                    className={`p-1 rounded-[4px] opacity-0 group-hover:opacity-100 focus:opacity-100 transition-opacity cursor-pointer ${
                      isSelected
                        ? "text-accink/80 hover:text-accink hover:bg-accink/10"
                        : "text-mut hover:text-ink hover:bg-wbg"
                    }`}
                  >
                    <Lock className="w-3 h-3" strokeWidth={1.9} />
                  </button>
                ) : null}

                <span
                  className={`px-1.5 py-0.5 rounded-[4px] text-[11px] font-bold tabular-nums min-w-[20px] text-center ${
                    isSelected ? "bg-accink/15 text-accink" : "bg-wbg text-mut"
                  }`}
                >
                  {isLocked ? "•" : node.totalCount}
                </span>
              </>
            )}
          </div>
        </div>

        {/* Inline Sub-Folder Input */}
        {isAddingSubHere && (
          <form
            onSubmit={(e) => handleCreateSubFolderSubmit(e, node.fullPath)}
            className="ml-4 pl-2 border-l border-sbline py-1 flex items-center gap-1"
          >
            <input
              type="text"
              autoFocus
              value={newSubFolderName}
              onChange={(e) => setNewSubFolderName(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === "Escape") {
                  setSubFolderParent(null);
                  setNewSubFolderName("");
                }
              }}
              placeholder={`Sous-dossier dans ${node.label}...`}
              className="flex-1 min-w-0 px-2 py-1 rounded-ctl bg-panel border border-line text-[11.5px] text-ink placeholder-mut focus:outline-none focus:border-ink"
            />
            <button
              type="submit"
              disabled={!newSubFolderName.trim()}
              className="p-1 rounded-ctl bg-acc text-accink disabled:opacity-40 cursor-pointer shrink-0"
              title="Créer le sous-dossier"
            >
              <Check className="w-3 h-3" strokeWidth={2.2} />
            </button>
            <button
              type="button"
              onClick={() => {
                setSubFolderParent(null);
                setNewSubFolderName("");
              }}
              className="p-1 rounded-ctl text-mut hover:text-ink cursor-pointer shrink-0"
              title="Annuler"
            >
              <X className="w-3 h-3" strokeWidth={2} />
            </button>
          </form>
        )}

        {/* Nested Children Sub-Folders */}
        {hasChildren && isExpanded && (
          <div className="ml-3.5 pl-2 border-l border-sbline space-y-0.5">
            {node.children.map((child) => renderSectionNode(child))}
          </div>
        )}
      </div>
    );
  };

  const renderSidebarBody = (isMobileDrawer: boolean) => (
    <aside
      style={isMobileDrawer ? undefined : { width: `${desktopWidth}px` }}
      className={`${
        isMobileDrawer ? "w-[280px] max-w-[85vw]" : ""
      } relative h-full bg-sb border-r border-sbline flex flex-col select-none transition-colors duration-150`}
    >
      {/* Brand Header */}
      <div className="px-4 h-14 flex items-center justify-between gap-2 border-b border-sbline shrink-0">
        <div className="flex items-center gap-2.5 min-w-0">
          <div className="w-7 h-7 rounded-ctl bg-acc text-accink flex items-center justify-center shrink-0">
            <Bookmark className="w-4 h-4" strokeWidth={2.1} />
          </div>
          <div className="min-w-0">
            <div className="font-bold text-[13px] text-ink tracking-[-0.015em] truncate leading-tight">
              Bookmark Manager
            </div>
            <div className="text-[10px] font-semibold uppercase tracking-[0.06em] text-mut leading-tight">
              IA · Veille
            </div>
          </div>
        </div>

        <button
          type="button"
          onClick={onCloseMobile}
          aria-label="Fermer la barre latérale"
          className="lg:hidden p-1.5 rounded-ctl text-sbink hover:text-ink hover:bg-sbhov cursor-pointer"
        >
          <X className="w-4 h-4" strokeWidth={1.9} />
        </button>
      </div>

      {/* Scrollable Navigation */}
      <div className="flex-1 overflow-y-auto px-3 py-3 space-y-5">
        {/* MENU PRINCIPAL */}
        <div className="space-y-1">
          <div className="px-2 pb-1 text-[10px] font-bold uppercase tracking-[0.06em] text-mut">
            Menu principal
          </div>

          <button
            type="button"
            onClick={() => {
              onSelectCategory("all");
              if (onlyFavorites) onToggleFavorites();
              onCloseMobile();
            }}
            className={`w-full px-2.5 py-2 rounded-ctl text-[13px] flex items-center justify-between gap-2 transition-colors cursor-pointer ${
              selectedCategory === "all" && !onlyFavorites
                ? "bg-acc text-accink font-bold"
                : "text-sbink font-semibold hover:text-ink hover:bg-sbhov"
            }`}
          >
            <span className="flex items-center gap-2.5 min-w-0">
              <Layers className="w-4 h-4 shrink-0" strokeWidth={1.9} />
              <span className="truncate whitespace-nowrap">Toutes les ressources</span>
            </span>
            <span
              className={`px-1.5 py-0.5 rounded-[4px] text-[11px] font-bold tabular-nums shrink-0 ${
                selectedCategory === "all" && !onlyFavorites
                  ? "bg-accink/15 text-accink"
                  : "bg-wbg text-mut"
              }`}
            >
              {publicTotalCount}
            </span>
          </button>

          <div
            onDragOver={(e) => {
              e.preventDefault();
              e.dataTransfer.dropEffect = "move";
              if (dragOverTarget !== "__favorites__") {
                setDragOverTarget("__favorites__");
              }
            }}
            onDragLeave={(e) => {
              if (!e.currentTarget.contains(e.relatedTarget as Node)) {
                setDragOverTarget(null);
              }
            }}
            onDrop={(e) => {
              e.preventDefault();
              setDragOverTarget(null);
              const ids = extractDraggedIds(e);
              if (ids.length > 0) {
                onDropBookmarksToFavorites(ids);
              }
            }}
          >
            <button
              type="button"
              onClick={() => {
                onToggleFavorites();
                onCloseMobile();
              }}
              className={`w-full px-2.5 py-2 rounded-ctl text-[13px] flex items-center justify-between gap-2 transition-colors cursor-pointer border ${
                dragOverTarget === "__favorites__"
                  ? "bg-acc/20 border-acc text-ink font-bold"
                  : onlyFavorites
                  ? "bg-acc border-acc text-accink font-bold"
                  : isDraggingBookmark
                  ? "border-dashed border-line text-sbink font-semibold hover:bg-sbhov hover:text-ink"
                  : "border-transparent text-sbink font-semibold hover:text-ink hover:bg-sbhov"
              }`}
            >
              <span className="flex items-center gap-2.5 min-w-0">
                <Star
                  className={`w-4 h-4 shrink-0 ${onlyFavorites ? "fill-current" : ""}`}
                  strokeWidth={1.9}
                />
                <span className="truncate whitespace-nowrap">
                  {dragOverTarget === "__favorites__" ? "Ajouter aux favoris" : "Favoris"}
                </span>
              </span>
              <span
                className={`px-1.5 py-0.5 rounded-[4px] text-[11px] font-bold tabular-nums shrink-0 ${
                  onlyFavorites ? "bg-accink/15 text-accink" : "bg-wbg text-mut"
                }`}
              >
                {favoritesCount}
              </span>
            </button>
          </div>
        </div>

        {/* SECTIONS & SOUS-DOSSIERS (Drop Zones) */}
        <div className="space-y-1.5">
          <div className="px-2 flex items-center justify-between gap-2">
            <span className="text-[10px] font-bold uppercase tracking-[0.06em] text-mut">
              Sections {isDraggingBookmark ? "· Déposer" : ""}
            </span>
            <div className="flex items-center gap-1">
              <button
                type="button"
                onClick={() => setShowNewSectionInput((prev) => !prev)}
                title="Créer une section ou un sous-dossier (ex: Formule 1 / Technique)"
                aria-label="Créer une nouvelle section"
                className="p-1 rounded-ctl text-sbink hover:text-ink hover:bg-sbhov transition-colors cursor-pointer"
              >
                <FolderPlus className="w-3.5 h-3.5" strokeWidth={1.9} />
              </button>
              <button
                type="button"
                onClick={() => {
                  onOpenProtectSection();
                  onCloseMobile();
                }}
                title="Protéger une section par mot de passe"
                aria-label="Protéger une section par mot de passe"
                className="p-1 rounded-ctl text-sbink hover:text-ink hover:bg-sbhov transition-colors cursor-pointer"
              >
                <Lock className="w-3.5 h-3.5" strokeWidth={1.9} />
              </button>
            </div>
          </div>

          {showNewSectionInput && (
            <form onSubmit={handleCreateSectionSubmit} className="px-0.5 pb-1.5 flex items-center gap-1.5">
              <input
                type="text"
                autoFocus
                value={newSectionName}
                onChange={(e) => setNewSectionName(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === "Escape") {
                    setShowNewSectionInput(false);
                    setNewSectionName("");
                  }
                }}
                placeholder="Nom (ou Parent / Sous-dossier)..."
                className="flex-1 min-w-0 px-2.5 py-1.5 rounded-ctl bg-panel border border-line text-xs text-ink placeholder-mut focus:outline-none focus:border-ink"
              />
              <button
                type="submit"
                disabled={!newSectionName.trim()}
                className="p-1.5 rounded-ctl bg-acc text-accink disabled:opacity-40 cursor-pointer shrink-0"
                title="Valider"
              >
                <Check className="w-3.5 h-3.5" strokeWidth={2.2} />
              </button>
            </form>
          )}

          {sectionTree.length === 0 ? (
            <p className="px-2.5 py-1.5 text-xs text-mut">
              Aucune section pour le moment.
            </p>
          ) : (
            <div className="space-y-0.5">
              {sectionTree.map((node) => renderSectionNode(node))}
            </div>
          )}
        </div>

        {/* OUTILS & INTEGRATIONS */}
        <div className="space-y-1 pt-3 border-t border-sbline">
          <div className="px-2 pb-1 text-[10px] font-bold uppercase tracking-[0.06em] text-mut">
            Outils
          </div>

          <button
            id="nav-ask-ai-btn"
            type="button"
            onClick={() => {
              onOpenAskAi();
              onCloseMobile();
            }}
            className="w-full px-2.5 py-2 rounded-ctl text-[13px] font-semibold text-sbink hover:text-ink hover:bg-sbhov flex items-center justify-between gap-2 transition-colors cursor-pointer"
          >
            <span className="flex items-center gap-2.5 min-w-0">
              <MessageSquareText className="w-4 h-4 shrink-0" strokeWidth={1.9} />
              <span className="truncate whitespace-nowrap">Demander à l&apos;IA</span>
            </span>
            <Sparkles className="w-3.5 h-3.5 shrink-0 text-mut" strokeWidth={1.9} />
          </button>

          <button
            id="nav-meta-sync-btn"
            type="button"
            onClick={() => {
              onOpenMetaModal();
              onCloseMobile();
            }}
            className="w-full px-2.5 py-2 rounded-ctl text-[13px] font-semibold text-sbink hover:text-ink hover:bg-sbhov flex items-center gap-2.5 transition-colors cursor-pointer"
          >
            <Share2 className="w-4 h-4 shrink-0" strokeWidth={1.9} />
            <span className="truncate whitespace-nowrap">Import Meta (IG / FB)</span>
          </button>

          <button
            id="nav-extension-btn"
            type="button"
            onClick={() => {
              onOpenExtensionModal();
              onCloseMobile();
            }}
            className="w-full px-2.5 py-2 rounded-ctl text-[13px] font-semibold text-sbink hover:text-ink hover:bg-sbhov flex items-center gap-2.5 transition-colors cursor-pointer"
          >
            <Laptop className="w-4 h-4 shrink-0" strokeWidth={1.9} />
            <span className="truncate whitespace-nowrap">Extension Chrome</span>
          </button>

          {accessibleCount > 0 && (
            <button
              type="button"
              onClick={() => {
                onExportJson();
                onCloseMobile();
              }}
              className="w-full px-2.5 py-2 rounded-ctl text-[13px] font-semibold text-sbink hover:text-ink hover:bg-sbhov flex items-center gap-2.5 transition-colors cursor-pointer"
            >
              <Download className="w-4 h-4 shrink-0" strokeWidth={1.9} />
              <span className="truncate whitespace-nowrap">Exporter JSON</span>
            </button>
          )}
          <PWAInstallButton variant="sidebar" />
        </div>
      </div>

      {/* Bottom Settings Button */}
      <div className="px-3 py-2 border-t border-sbline shrink-0">
        <button
          id="nav-settings-btn"
          type="button"
          onClick={() => {
            onOpenSettings();
            onCloseMobile();
          }}
          className="w-full px-2.5 py-2 rounded-ctl text-[13px] font-semibold text-sbink hover:text-ink hover:bg-sbhov flex items-center justify-between gap-2 transition-colors cursor-pointer"
        >
          <span className="flex items-center gap-2.5 min-w-0">
            <Settings className="w-4 h-4 shrink-0" strokeWidth={1.9} />
            <span className="truncate whitespace-nowrap">Paramètres</span>
          </span>
          {autoBackupPending ? (
            <span className="px-1.5 py-0.5 rounded-[4px] bg-wbg border border-line text-[10px] font-bold text-ink shrink-0">
              À sauvegarder
            </span>
          ) : isDriveConnected ? (
            <span className="px-1.5 py-0.5 rounded-[4px] bg-okbg text-ok text-[10px] font-bold shrink-0">
              Drive
            </span>
          ) : null}
        </button>
      </div>

      {/* User Account Footer (no duplicate light/dark toggle) */}
      <div className="p-3 border-t border-sbline flex items-center justify-between gap-2 shrink-0">
        <div className="flex items-center gap-2.5 min-w-0">
          <div className="w-[30px] h-[30px] rounded-ctl bg-acc text-accink flex items-center justify-center text-[11px] font-extrabold shrink-0">
            {user?.displayName ? user.displayName.slice(0, 2).toUpperCase() : "U"}
          </div>
          <div className="min-w-0">
            <p className="text-[12px] font-bold text-ink truncate leading-tight">
              {user?.displayName || "Utilisateur"}
            </p>
            <p className="text-[11px] text-mut truncate leading-tight">
              {user?.isAnonymous ? "Session démo" : user?.email}
            </p>
          </div>
        </div>

        <button
          id="nav-logout-btn"
          type="button"
          onClick={logout}
          title="Déconnexion"
          aria-label="Déconnexion"
          className="p-1.5 rounded-ctl text-sbink hover:text-ko hover:bg-kobg transition-colors cursor-pointer shrink-0"
        >
          <LogOut className="w-4 h-4" strokeWidth={1.9} />
        </button>
      </div>

      {/* Desktop Right-Edge Resize Handle */}
      {!isMobileDrawer && (
        <div
          role="separator"
          aria-orientation="vertical"
          aria-label="Redimensionner la barre latérale (double-clic pour réinitialiser)"
          title="Glisser pour redimensionner · Double-clic pour réinitialiser"
          onPointerDown={handleResizePointerDown}
          onDoubleClick={handleResetWidth}
          className={`hidden lg:block absolute top-0 -right-1 bottom-0 w-2.5 cursor-col-resize z-40 group`}
        >
          <div
            className={`mx-auto w-[2px] h-full transition-colors ${
              isResizing
                ? "bg-acc"
                : "bg-transparent group-hover:bg-ink/25"
            }`}
          />
        </div>
      )}
    </aside>
  );

  return (
    <>
      {/* Desktop Sticky Sidebar */}
      <div className="hidden lg:block shrink-0 h-screen sticky top-0 z-30">
        {renderSidebarBody(false)}
      </div>

      {/* Mobile Slide-Over Drawer */}
      {isOpenMobile && (
        <div className="lg:hidden fixed inset-0 z-50 flex">
          <div
            className="fixed inset-0 bg-ink/40 dark:bg-black/70"
            onClick={onCloseMobile}
          />
          <div className="relative z-10 h-full">
            {renderSidebarBody(true)}
          </div>
        </div>
      )}
    </>
  );
}
