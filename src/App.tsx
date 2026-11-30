import React, { useState, useEffect, useMemo, useRef } from "react";
import { AuthProvider, useAuth } from "./context/AuthContext";
import { ThemeProvider, useTheme } from "./context/ThemeContext";
import { AuthView } from "./components/AuthView";
import { Sidebar } from "./components/Sidebar";
import {
  SearchControlsBar,
  SearchFiltersExtras,
  SearchFieldTarget,
  TagMatchMode,
} from "./components/SearchAndFilters";
import { BookmarkCard } from "./components/BookmarkCard";
import { BookmarkListRow } from "./components/BookmarkListRow";
import { KnowledgeGraphView } from "./components/KnowledgeGraphView";
import { AddBookmarkModal } from "./components/AddBookmarkModal";
import { EditBookmarkModal } from "./components/EditBookmarkModal";
import { AskAiModal } from "./components/AskAiModal";
import { ChromeExtensionModal } from "./components/ChromeExtensionModal";
import { MetaSyncModal } from "./components/MetaSyncModal";
import { EmptyState } from "./components/EmptyState";
import { SectionPasswordModal, SectionPasswordModalMode } from "./components/SectionPasswordModal";
import { LinkPreviewModal } from "./components/LinkPreviewModal";
import { DeleteConfirmModal } from "./components/DeleteConfirmModal";
import { SettingsModal } from "./components/SettingsModal";
import { SectionSelector } from "./components/SectionSelector";
import { PWAInstallButton } from "./components/PWAInstallButton";
import { OfflineIndicator } from "./components/OfflineIndicator";
import { Bookmark, SectionLock, ViewMode } from "./types";
import {
  subscribeToUserBookmarks,
  batchUpdateBookmarksCategory,
  batchUpdateBookmarksTags,
  updateBookmarkInFirestore,
  deleteBookmarkFromFirestore,
  batchDeleteBookmarksFromFirestore,
  BatchTagOperation,
  BOOKMARK_LIMITS,
} from "./lib/bookmarkService";
import { subscribeToSectionLocks } from "./lib/sectionLockService";
import { rankBookmarksByVector } from "./lib/vectorUtils";
import {
  buildSectionTree,
  flattenSectionTree,
  getEffectiveLockName,
  getSectionAncestors,
  isPathProtected,
  isSectionOrDescendant,
  normalizeSectionPath,
} from "./lib/sectionUtils";
import {
  BackupSettings,
  DEFAULT_BACKUP_SETTINGS,
  buildBackupPayload,
  createBackupZipBlob,
  formatBytesHuman,
  getLocalDateKey,
  saveBackupSettings,
  subscribeToBackupSettings,
} from "./lib/backupService";
import {
  DriveAuthError,
  ensureBackupFolder,
  uploadBackupToDrive,
} from "./lib/googleDriveService";
import {
  Sparkles,
  Plus,
  Loader2,
  Layers,
  CheckSquare,
  FolderInput,
  Check,
  X,
  Lock,
  Unlock,
  Tag,
  Menu,
  Sun,
  Moon,
  Bookmark as BookmarkIcon,
  Folder,
  Star,
  Trash2,
  Cloud,
} from "lucide-react";

function Dashboard() {
  const { user, driveAccessToken, isDriveConnected, connectGoogleDrive, clearDriveToken } =
    useAuth();
  const { theme, toggleTheme } = useTheme();
  const [bookmarks, setBookmarks] = useState<Bookmark[]>([]);
  const [loading, setLoading] = useState(true);

  // Search & Filter states
  const [searchQuery, setSearchQuery] = useState("");
  const [searchFieldTarget, setSearchFieldTarget] = useState<SearchFieldTarget>("all");
  const [isVectorMode, setIsVectorMode] = useState(true);
  const [isVectorSearching, setIsVectorSearching] = useState(false);
  const [queryEmbedding, setQueryEmbedding] = useState<number[] | null>(null);
  const [vectorSearchError, setVectorSearchError] = useState<string | null>(null);
  const [vectorThreshold, setVectorThreshold] = useState(0.2);

  const [selectedCategory, setSelectedCategory] = useState("all");
  const [selectedTags, setSelectedTags] = useState<string[]>([]);
  const [tagMatchMode, setTagMatchMode] = useState<TagMatchMode>("or");
  const [onlyFavorites, setOnlyFavorites] = useState(false);
  const [sortBy, setSortBy] = useState<"recent" | "oldest" | "title">("recent");
  const [viewMode, setViewMode] = useState<ViewMode>("grid");

  // Modals state
  const [isAddOpen, setIsAddOpen] = useState(false);
  const [editingBookmark, setEditingBookmark] = useState<Bookmark | null>(null);
  const [previewBookmarkId, setPreviewBookmarkId] = useState<string | null>(null);
  const [isAskAiOpen, setIsAskAiOpen] = useState(false);
  const [isExtensionModalOpen, setIsExtensionModalOpen] = useState(false);
  const [isMetaModalOpen, setIsMetaModalOpen] = useState(false);
  const [isSettingsOpen, setIsSettingsOpen] = useState(false);

  // Google Drive & Backup settings state
  const [backupSettings, setBackupSettings] = useState<BackupSettings>({
    ...DEFAULT_BACKUP_SETTINGS,
  });
  const [backupSettingsLoaded, setBackupSettingsLoaded] = useState(false);
  const [todayDateKey, setTodayDateKey] = useState<string>(() => getLocalDateKey(new Date()));
  const [dismissedDriveCatchupNotice, setDismissedDriveCatchupNotice] = useState(false);
  const [isRunningCatchupBackup, setIsRunningCatchupBackup] = useState(false);
  const isRunningAutoBackupRef = useRef(false);

  // Multi-select, Batch Section Assignment & Batch Tag Editing state
  const [selectionMode, setSelectionMode] = useState(false);
  const [selectedIds, setSelectedIds] = useState<string[]>([]);
  const [batchSectionInput, setBatchSectionInput] = useState("");
  const [isBatchAssigning, setIsBatchAssigning] = useState(false);
  const [batchTagOperation, setBatchTagOperation] = useState<BatchTagOperation>("add");
  const [batchTagsInput, setBatchTagsInput] = useState("");
  const [isBatchTagging, setIsBatchTagging] = useState(false);
  const [deleteTargets, setDeleteTargets] = useState<Bookmark[]>([]);
  const [isDeletingBookmarks, setIsDeletingBookmarks] = useState(false);
  const [deleteError, setDeleteError] = useState<string | null>(null);
  const [batchFeedback, setBatchFeedback] = useState<{
    type: "success" | "error";
    message: string;
  } | null>(null);
  const [showAdvancedFilters, setShowAdvancedFilters] = useState(false);

  // Password-protected sections state
  const [sectionLocks, setSectionLocks] = useState<SectionLock[]>([]);
  const [unlockedSections, setUnlockedSections] = useState<string[]>([]);
  const [passwordModal, setPasswordModal] = useState<{
    isOpen: boolean;
    mode: SectionPasswordModalMode;
    sectionName?: string;
  }>({ isOpen: false, mode: "protect" });

  // Sidebar navigation, custom empty sections & Drag-and-drop state
  const [isMobileSidebarOpen, setIsMobileSidebarOpen] = useState(false);
  const [customSections, setCustomSections] = useState<string[]>([]);
  const [draggedBookmarkIds, setDraggedBookmarkIds] = useState<string[]>([]);

  // Load persisted custom sections / sub-folders per user
  useEffect(() => {
    if (!user?.uid) {
      setCustomSections([]);
      return;
    }
    try {
      const saved = localStorage.getItem(`bm_custom_sections_${user.uid}`);
      if (saved) {
        const parsed = JSON.parse(saved);
        if (Array.isArray(parsed)) {
          setCustomSections(
            Array.from(
              new Set(parsed.map((s) => normalizeSectionPath(String(s))).filter(Boolean))
            )
          );
        }
      } else {
        setCustomSections([]);
      }
    } catch {
      setCustomSections([]);
    }
  }, [user?.uid]);

  useEffect(() => {
    if (!user?.uid) return;
    try {
      localStorage.setItem(`bm_custom_sections_${user.uid}`, JSON.stringify(customSections));
    } catch {
      // ignore storage quota errors
    }
  }, [customSections, user?.uid]);

  // Subscribe to user bookmarks in Firestore
  useEffect(() => {
    if (!user) return;
    setLoading(true);

    const unsubscribe = subscribeToUserBookmarks(
      user.uid,
      (data) => {
        setBookmarks(data);
        setLoading(false);
      },
      (err) => {
        console.error("Firestore sync error:", err);
        setLoading(false);
      }
    );

    return () => unsubscribe();
  }, [user]);

  // Subscribe to password-protected sections & reset unlocked session state on user change
  useEffect(() => {
    if (!user) {
      setSectionLocks([]);
      setUnlockedSections([]);
      return;
    }
    setUnlockedSections([]);

    const unsubscribe = subscribeToSectionLocks(
      user.uid,
      (locks) => {
        setSectionLocks(locks);
      },
      (err) => {
        console.error("Section locks sync error:", err);
      }
    );

    return () => unsubscribe();
  }, [user]);

  // Subscribe to persistent Drive backup settings
  useEffect(() => {
    if (!user?.uid) {
      setBackupSettings({ ...DEFAULT_BACKUP_SETTINGS });
      setBackupSettingsLoaded(false);
      return;
    }

    const unsubscribe = subscribeToBackupSettings(
      user.uid,
      (settings) => {
        setBackupSettings(settings);
        setBackupSettingsLoaded(true);
      },
      (err) => {
        console.error("Backup settings sync error:", err);
        setBackupSettingsLoaded(true);
      }
    );

    return () => unsubscribe();
  }, [user?.uid]);

  // Track midnight rollover every minute for automatic daily backups
  useEffect(() => {
    const interval = setInterval(() => {
      const nextKey = getLocalDateKey(new Date());
      setTodayDateKey((prev) => {
        if (prev !== nextKey) {
          setDismissedDriveCatchupNotice(false);
        }
        return prev === nextKey ? prev : nextKey;
      });
    }, 60_000);
    return () => clearInterval(interval);
  }, []);

  // Handle debounced query embedding generation for Vector Search
  const debounceTimerRef = useRef<any>(null);

  useEffect(() => {
    if (!isVectorMode || !searchQuery.trim()) {
      setQueryEmbedding(null);
      setVectorSearchError(null);
      setIsVectorSearching(false);
      return;
    }

    setIsVectorSearching(true);
    setVectorSearchError(null);
    if (debounceTimerRef.current) clearTimeout(debounceTimerRef.current);

    debounceTimerRef.current = setTimeout(async () => {
      try {
        const res = await fetch("/api/query-embedding", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ query: searchQuery.trim() }),
        });

        if (res.ok) {
          const data = await res.json();
          setQueryEmbedding(data.embedding || null);
          setVectorSearchError(null);
        } else {
          const errData = await res.json().catch(() => ({}));
          setQueryEmbedding(null);
          setVectorSearchError(errData.error || "Erreur de recherche vectorielle.");
        }
      } catch (err: any) {
        setQueryEmbedding(null);
        setVectorSearchError(err?.message || "Erreur réseau lors de la recherche vectorielle.");
      } finally {
        setIsVectorSearching(false);
      }
    }, 450);

    return () => {
      if (debounceTimerRef.current) clearTimeout(debounceTimerRef.current);
    };
  }, [searchQuery, isVectorMode]);

  const protectedSectionNames = useMemo(
    () => new Set(sectionLocks.map((l) => l.sectionName)),
    [sectionLocks]
  );

  const unlockedSectionSet = useMemo(
    () => new Set(unlockedSections),
    [unlockedSections]
  );

  const isSectionLocked = (catName: string) =>
    catName !== "all" &&
    getEffectiveLockName(catName, protectedSectionNames, unlockedSectionSet) !== null;

  // Links shown under "Toutes" strictly exclude any password-protected section or sub-folder
  const publicBookmarks = useMemo(
    () =>
      bookmarks.filter(
        (b) => !isPathProtected(b.categoryName || "Général", protectedSectionNames)
      ),
    [bookmarks, protectedSectionNames]
  );

  // Links accessible right now (public + protected sections unlocked during this session)
  const accessibleBookmarks = useMemo(
    () =>
      bookmarks.filter((b) => {
        const cat = b.categoryName || "Général";
        return getEffectiveLockName(cat, protectedSectionNames, unlockedSectionSet) === null;
      }),
    [bookmarks, protectedSectionNames, unlockedSectionSet]
  );

  // Compute categories and counts (including locked and newly created empty sections/sub-folders)
  const categoriesWithCounts = useMemo(() => {
    const map = new Map<string, number>();
    for (const b of bookmarks) {
      const cat = normalizeSectionPath(b.categoryName || "") || "Général";
      map.set(cat, (map.get(cat) || 0) + 1);
    }
    for (const lock of sectionLocks) {
      const norm = normalizeSectionPath(lock.sectionName);
      if (norm && !map.has(norm)) {
        map.set(norm, 0);
      }
    }
    for (const sec of customSections) {
      const norm = normalizeSectionPath(sec);
      if (norm && !map.has(norm)) {
        map.set(norm, 0);
      }
    }
    return Array.from(map.entries()).map(([name, count]) => ({ name, count }));
  }, [bookmarks, sectionLocks, customSections]);

  const flatSectionChoices = useMemo(
    () => flattenSectionTree(buildSectionTree(categoriesWithCounts)),
    [categoriesWithCounts]
  );

  const publicFavoritesCount = useMemo(
    () => publicBookmarks.filter((b) => Boolean(b.favorite)).length,
    [publicBookmarks]
  );

  // Compute unique tags and frequencies from visible scope only (never leak locked/protected tags in "Toutes")
  const allTagsWithCounts = useMemo(() => {
    const scope =
      selectedCategory === "all" ? publicBookmarks : accessibleBookmarks;
    const map = new Map<string, number>();
    for (const b of scope) {
      if (b.tags && Array.isArray(b.tags)) {
        for (const t of b.tags) {
          const norm = t.trim().toLowerCase();
          if (norm) {
            map.set(norm, (map.get(norm) || 0) + 1);
          }
        }
      }
    }
    return Array.from(map.entries())
      .map(([name, count]) => ({ name, count }))
      .sort((a, b) => b.count - a.count || a.name.localeCompare(b.name));
  }, [selectedCategory, publicBookmarks, accessibleBookmarks]);

  // Keep selectedIds synced with accessible bookmarks
  useEffect(() => {
    const validSet = new Set(accessibleBookmarks.map((b) => b.id));
    setSelectedIds((prev) => prev.filter((id) => validSet.has(id)));
  }, [accessibleBookmarks]);

  const previewBookmark = useMemo(
    () =>
      previewBookmarkId
        ? accessibleBookmarks.find((b) => b.id === previewBookmarkId) || null
        : null,
    [previewBookmarkId, accessibleBookmarks]
  );

  const selectedIdSet = useMemo(() => new Set(selectedIds), [selectedIds]);

  const handleToggleSelectBookmark = (id: string) => {
    setBatchFeedback(null);
    setSelectedIds((prev) =>
      prev.includes(id) ? prev.filter((item) => item !== id) : [...prev, id]
    );
  };

  const handleClearSelection = () => {
    setSelectedIds([]);
    setSelectionMode(false);
    setBatchSectionInput("");
    setBatchTagsInput("");
  };

  const handleSelectCategory = (cat: string) => {
    setSelectedCategory(cat);
    setSelectedIds([]);
    if (cat !== "all") {
      const lockTarget = getEffectiveLockName(cat, protectedSectionNames, unlockedSectionSet);
      if (lockTarget) {
        setPasswordModal({
          isOpen: true,
          mode: "unlock",
          sectionName: lockTarget,
        });
      }
    }
  };

  // Toggle tag selection
  const handleToggleTag = (tag: string) => {
    const norm = tag.toLowerCase().trim();
    setSelectedTags((prev) =>
      prev.includes(norm) ? prev.filter((t) => t !== norm) : [...prev, norm]
    );
  };

  // Reset all active filters
  const handleResetAllFilters = () => {
    setSearchQuery("");
    setSearchFieldTarget("all");
    setSelectedCategory("all");
    setSelectedTags([]);
    setOnlyFavorites(false);
    setVectorThreshold(0.2);
  };

  // Filter and sort bookmarks
  const filteredBookmarks = useMemo(() => {
    let list: Bookmark[];

    // 1. Filter by category (supports parent + sub-folders) & enforce password-protection visibility
    if (selectedCategory === "all") {
      // Protected sections MUST NEVER appear in "Toutes"
      list = [...publicBookmarks];
    } else if (isSectionLocked(selectedCategory)) {
      return [];
    } else {
      list = accessibleBookmarks.filter((b) =>
        isSectionOrDescendant(b.categoryName || "Général", selectedCategory)
      );
    }

    // 2. Filter by multiple tags
    if (selectedTags.length > 0) {
      list = list.filter((b) => {
        const bTags = (b.tags || []).map((t) => t.toLowerCase().trim());
        if (tagMatchMode === "and") {
          return selectedTags.every((st) => bTags.includes(st.toLowerCase()));
        } else {
          return selectedTags.some((st) => bTags.includes(st.toLowerCase()));
        }
      });
    }

    // 3. Filter by favorites
    if (onlyFavorites) {
      list = list.filter((b) => Boolean(b.favorite));
    }

    // 4. Search filter: Vector mode vs Standard keyword
    if (searchQuery.trim()) {
      if (isVectorMode && queryEmbedding && queryEmbedding.length > 0) {
        // Semantic Vector Ranking with custom sensitivity threshold
        list = rankBookmarksByVector(list, queryEmbedding, vectorThreshold);
        return list; // Vector ranking already sorts by similarity
      } else if (!isVectorMode) {
        // Keyword Search across targeted fields (title, summary, description, tags)
        const q = searchQuery.toLowerCase().trim();
        const keywords = q.split(/\s+/).filter(Boolean);

        list = list.filter((b) => {
          const title = (b.title || "").toLowerCase();
          const summary = (b.summary || "").toLowerCase();
          const description = (b.description || "").toLowerCase();
          const url = (b.url || "").toLowerCase();
          const tags = (b.tags || []).map((t) => t.toLowerCase());

          if (searchFieldTarget === "title") {
            return keywords.every((k) => title.includes(k));
          } else if (searchFieldTarget === "summary") {
            return keywords.every((k) => summary.includes(k));
          } else if (searchFieldTarget === "description") {
            return keywords.every((k) => description.includes(k));
          } else if (searchFieldTarget === "tags") {
            return keywords.every((k) => tags.some((t) => t.includes(k)));
          } else {
            // Default "all" fields: matches across title, description, summary, tags, or url
            return keywords.every(
              (k) =>
                title.includes(k) ||
                summary.includes(k) ||
                description.includes(k) ||
                url.includes(k) ||
                tags.some((t) => t.includes(k))
            );
          }
        });
      }
    }

    // 5. Sorting (when not in active vector rank mode)
    list.sort((a, b) => {
      if (sortBy === "title") {
        return a.title.localeCompare(b.title);
      } else if (sortBy === "oldest") {
        const timeA = a.createdAt?.toMillis ? a.createdAt.toMillis() : (a.createdAt?.seconds ? a.createdAt.seconds * 1000 : 0);
        const timeB = b.createdAt?.toMillis ? b.createdAt.toMillis() : (b.createdAt?.seconds ? b.createdAt.seconds * 1000 : 0);
        return timeA - timeB;
      } else {
        // default recent
        const timeA = a.createdAt?.toMillis ? a.createdAt.toMillis() : (a.createdAt?.seconds ? a.createdAt.seconds * 1000 : 0);
        const timeB = b.createdAt?.toMillis ? b.createdAt.toMillis() : (b.createdAt?.seconds ? b.createdAt.seconds * 1000 : 0);
        return timeB - timeA;
      }
    });

    return list;
  }, [
    accessibleBookmarks,
    publicBookmarks,
    protectedSectionNames,
    unlockedSectionSet,
    selectedCategory,
    selectedTags,
    tagMatchMode,
    onlyFavorites,
    searchQuery,
    searchFieldTarget,
    isVectorMode,
    queryEmbedding,
    vectorThreshold,
    sortBy,
  ]);

  // Export accessible bookmarks as JSON (never export locked sections)
  const handleExportJson = () => {
    const source = selectedCategory === "all" ? publicBookmarks : accessibleBookmarks;
    const exportData = source.map(({ embedding, ...rest }) => rest);
    const blob = new Blob([JSON.stringify(exportData, null, 2)], { type: "application/json" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = `bookmarks-ia-${new Date().toISOString().slice(0, 10)}.json`;
    a.click();
    URL.revokeObjectURL(url);
  };

  // Batch assign selected bookmarks to a section or sub-folder
  const handleBatchAssignSection = async (sectionOverride?: string) => {
    const targetSection = normalizeSectionPath(sectionOverride ?? batchSectionInput);
    if (!targetSection || selectedIds.length === 0) return;

    setIsBatchAssigning(true);
    setBatchFeedback(null);
    try {
      const count = selectedIds.length;
      await batchUpdateBookmarksCategory(selectedIds, targetSection);
      setCustomSections((prev) => (prev.includes(targetSection) ? prev : [...prev, targetSection]));
      setBatchFeedback({
        type: "success",
        message: `${count} lien${count > 1 ? "s reliés" : " relié"} à la section « ${targetSection} ».`,
      });
      setBatchSectionInput("");
      if (selectedCategory !== "all" || isPathProtected(targetSection, protectedSectionNames)) {
        setSelectedIds([]);
        setSelectionMode(false);
      }
      setTimeout(() => setBatchFeedback(null), 4000);
    } catch {
      setBatchFeedback({
        type: "error",
        message: "Erreur lors de l'assignation à la section. Veuillez réessayer.",
      });
    } finally {
      setIsBatchAssigning(false);
    }
  };

  // Batch update tags on all selected bookmarks
  const handleBatchUpdateTags = async () => {
    if (selectedIds.length === 0) return;
    const parsedTags = batchTagsInput
      .split(",")
      .map((t) => t.trim())
      .filter(Boolean);

    if (batchTagOperation !== "replace" && parsedTags.length === 0) return;

    const targetBookmarks = bookmarks.filter((b) => selectedIdSet.has(b.id));
    if (targetBookmarks.length === 0) return;

    setIsBatchTagging(true);
    setBatchFeedback(null);
    try {
      await batchUpdateBookmarksTags(targetBookmarks, batchTagOperation, parsedTags);
      const count = targetBookmarks.length;
      const actionLabel =
        batchTagOperation === "add"
          ? "ajoutés sur"
          : batchTagOperation === "remove"
          ? "retirés sur"
          : parsedTags.length === 0
          ? "vidés sur"
          : "remplacés sur";
      setBatchFeedback({
        type: "success",
        message: `Tags ${actionLabel} ${count} lien${count > 1 ? "s" : ""}.`,
      });
      setBatchTagsInput("");
      setTimeout(() => setBatchFeedback(null), 4000);
    } catch {
      setBatchFeedback({
        type: "error",
        message: "Erreur lors de la mise à jour en masse des tags.",
      });
    } finally {
      setIsBatchTagging(false);
    }
  };

  const handleAppendQuickTagToBatchInput = (tagName: string) => {
    const existing = batchTagsInput
      .split(",")
      .map((t) => t.trim().replace(/^#+/, "").toLowerCase())
      .filter(Boolean);
    const norm = tagName.toLowerCase().trim();
    if (existing.includes(norm)) {
      const next = existing.filter((t) => t !== norm);
      setBatchTagsInput(next.join(", "));
    } else {
      setBatchTagsInput([...existing, norm].join(", "));
    }
  };

  const handleSelectAllFiltered = () => {
    const filteredIds = filteredBookmarks.map((b) => b.id);
    if (filteredIds.length === 0) return;
    const allAlreadySelected = filteredIds.every((id) => selectedIdSet.has(id));
    if (allAlreadySelected) {
      setSelectedIds((prev) => prev.filter((id) => !filteredIds.includes(id)));
    } else {
      setSelectedIds((prev) => Array.from(new Set([...prev, ...filteredIds])));
    }
  };

  const handleRequestDeleteSingle = (bookmark: Bookmark) => {
    setDeleteError(null);
    setDeleteTargets([bookmark]);
  };

  const handleRequestBatchDelete = () => {
    if (selectedIds.length === 0) return;
    const targets = bookmarks.filter((b) => selectedIdSet.has(b.id));
    if (targets.length === 0) return;
    setDeleteError(null);
    setDeleteTargets(targets);
  };

  const handleConfirmDelete = async () => {
    if (deleteTargets.length === 0) return;
    setIsDeletingBookmarks(true);
    setDeleteError(null);

    try {
      const targetIds = deleteTargets.map((b) => b.id);
      if (targetIds.length === 1) {
        await deleteBookmarkFromFirestore(targetIds[0]);
      } else {
        await batchDeleteBookmarksFromFirestore(targetIds);
      }

      const deletedSet = new Set(targetIds);
      setSelectedIds((prev) => prev.filter((id) => !deletedSet.has(id)));
      if (targetIds.length > 1) {
        setSelectionMode(false);
      }
      if (previewBookmarkId && deletedSet.has(previewBookmarkId)) {
        setPreviewBookmarkId(null);
      }
      if (editingBookmark && deletedSet.has(editingBookmark.id)) {
        setEditingBookmark(null);
      }

      const count = targetIds.length;
      setDeleteTargets([]);
      setBatchFeedback({
        type: "success",
        message:
          count === 1
            ? "Lien supprimé de votre bibliothèque."
            : `${count} liens supprimés de votre bibliothèque.`,
      });
      setTimeout(() => setBatchFeedback(null), 4000);
    } catch (err) {
      console.error("Erreur lors de la suppression:", err);
      setDeleteError(
        "Impossible de supprimer ce lien pour le moment. Vérifiez votre connexion ou vos permissions et réessayez."
      );
    } finally {
      setIsDeletingBookmarks(false);
    }
  };

  const handleCreateSection = (name: string) => {
    const clean = normalizeSectionPath(name);
    if (!clean) return;
    setCustomSections((prev) => (prev.includes(clean) ? prev : [...prev, clean]));
    setBatchFeedback({
      type: "success",
      message: `Dossier « ${clean} » créé. Glissez des liens dessus pour les y déplacer.`,
    });
    setTimeout(() => setBatchFeedback(null), 4000);
  };

  const handleDeleteEmptySection = (sectionPath: string) => {
    const norm = normalizeSectionPath(sectionPath);
    if (!norm) return;
    setCustomSections((prev) =>
      prev.filter((s) => s !== norm && !s.startsWith(`${norm} / `))
    );
    if (isSectionOrDescendant(selectedCategory, norm)) {
      setSelectedCategory("all");
    }
  };

  const handleDropBookmarksToSection = async (ids: string[], targetSection: string) => {
    const uniqueIds = Array.from(new Set(ids.filter(Boolean)));
    const cleanTarget = normalizeSectionPath(targetSection);
    if (uniqueIds.length === 0 || !cleanTarget) return;

    setDraggedBookmarkIds([]);
    try {
      await batchUpdateBookmarksCategory(uniqueIds, cleanTarget);
      setBatchFeedback({
        type: "success",
        message: `${uniqueIds.length} lien${uniqueIds.length > 1 ? "s déplacés" : " déplacé"} vers « ${cleanTarget} ».`,
      });
      if (selectedCategory !== "all" || isPathProtected(cleanTarget, protectedSectionNames)) {
        setSelectedIds((prev) => prev.filter((id) => !uniqueIds.includes(id)));
      }
      setTimeout(() => setBatchFeedback(null), 4000);
    } catch {
      setBatchFeedback({
        type: "error",
        message: "Erreur lors du déplacement vers la section. Veuillez réessayer.",
      });
    }
  };

  const handleDropBookmarksToFavorites = async (ids: string[]) => {
    const uniqueIds = Array.from(new Set(ids.filter(Boolean)));
    if (uniqueIds.length === 0) return;

    setDraggedBookmarkIds([]);
    try {
      await Promise.all(
        uniqueIds.map((id) => updateBookmarkInFirestore(id, { favorite: true }))
      );
      setBatchFeedback({
        type: "success",
        message: `${uniqueIds.length} lien${uniqueIds.length > 1 ? "s ajoutés" : " ajouté"} aux favoris.`,
      });
      setTimeout(() => setBatchFeedback(null), 3500);
    } catch {
      setBatchFeedback({
        type: "error",
        message: "Erreur lors de l'ajout aux favoris.",
      });
    }
  };

  const isTodayBackupMissing = useMemo(() => {
    if (
      !backupSettingsLoaded ||
      !backupSettings.autoDriveBackupEnabled ||
      loading ||
      bookmarks.length === 0
    ) {
      return false;
    }
    if (!backupSettings.lastDriveBackupAt) return true;
    const lastDate = new Date(backupSettings.lastDriveBackupAt);
    if (Number.isNaN(lastDate.getTime())) return true;
    return getLocalDateKey(lastDate) !== todayDateKey;
  }, [
    backupSettingsLoaded,
    backupSettings.autoDriveBackupEnabled,
    backupSettings.lastDriveBackupAt,
    loading,
    bookmarks.length,
    todayDateKey,
  ]);

  const runDriveBackupUpload = async (token: string) => {
    if (!user?.uid || isRunningAutoBackupRef.current) return;
    isRunningAutoBackupRef.current = true;
    try {
      const payload = buildBackupPayload({
        bookmarks,
        sectionLocks,
        protectedSectionNames,
        userEmail: user.email || "",
        excludeEmbeddings: backupSettings.excludeEmbeddings,
        includeProtectedSections: backupSettings.includeProtectedSections,
      });
      const folderId = await ensureBackupFolder(token, backupSettings.driveFolderId);
      const { blob, fileName, compressedBytes } = await createBackupZipBlob(payload);
      const uploaded = await uploadBackupToDrive(token, folderId, blob, fileName);

      await saveBackupSettings(user.uid, {
        ...backupSettings,
        driveFolderId: folderId,
        lastDriveBackupAt: new Date().toISOString(),
        lastDriveBackupFileName: uploaded.name,
        lastDriveBackupCount: payload.stats.bookmarksCount,
      });

      setBatchFeedback({
        type: "success",
        message: `Sauvegarde automatique Google Drive effectuée (${uploaded.name} · ${formatBytesHuman(
          compressedBytes
        )}).`,
      });
      setTimeout(() => setBatchFeedback(null), 5000);
    } catch (err: any) {
      if (err instanceof DriveAuthError) {
        clearDriveToken();
      } else {
        console.error("Auto Drive backup error:", err);
      }
      throw err;
    } finally {
      isRunningAutoBackupRef.current = false;
    }
  };

  useEffect(() => {
    if (!isTodayBackupMissing || !driveAccessToken || !user?.uid) return;
    runDriveBackupUpload(driveAccessToken).catch(() => {
      // Errors (like expired token) handled inside runDriveBackupUpload
    });
  }, [isTodayBackupMissing, driveAccessToken, user?.uid]);

  const handleOneClickConnectAndBackup = async () => {
    setIsRunningCatchupBackup(true);
    try {
      const token = driveAccessToken || (await connectGoogleDrive());
      if (token) {
        await runDriveBackupUpload(token);
      }
    } catch (err: any) {
      if (err?.code !== "auth/popup-closed-by-user") {
        setBatchFeedback({
          type: "error",
          message: err?.message || "Impossible de connecter Google Drive pour la sauvegarde.",
        });
      }
    } finally {
      setIsRunningCatchupBackup(false);
    }
  };

  return (
    <div className="min-h-screen bg-app text-ink flex selection:bg-acc selection:text-accink transition-colors duration-150">
      {/* Left Sidebar Navigation & Section Drop Targets */}
      <Sidebar
        isOpenMobile={isMobileSidebarOpen}
        onCloseMobile={() => setIsMobileSidebarOpen(false)}
        onOpenAskAi={() => setIsAskAiOpen(true)}
        onOpenExtensionModal={() => setIsExtensionModalOpen(true)}
        onOpenMetaModal={() => setIsMetaModalOpen(true)}
        onOpenSettings={() => setIsSettingsOpen(true)}
        isDriveConnected={isDriveConnected}
        autoBackupPending={isTodayBackupMissing && !isDriveConnected}
        onExportJson={handleExportJson}
        accessibleCount={accessibleBookmarks.length}
        publicTotalCount={publicBookmarks.length}
        favoritesCount={publicFavoritesCount}
        onlyFavorites={onlyFavorites}
        onToggleFavorites={() => setOnlyFavorites((prev) => !prev)}
        categories={categoriesWithCounts}
        selectedCategory={selectedCategory}
        onSelectCategory={handleSelectCategory}
        protectedSections={Array.from(protectedSectionNames)}
        unlockedSections={unlockedSections}
        onOpenProtectSection={(initialSection) =>
          setPasswordModal({
            isOpen: true,
            mode: "protect",
            sectionName:
              initialSection ||
              (selectedCategory !== "all" && !protectedSectionNames.has(selectedCategory)
                ? selectedCategory
                : undefined),
          })
        }
        onManageSectionLock={(sectionName) =>
          setPasswordModal({
            isOpen: true,
            mode: "manage",
            sectionName,
          })
        }
        onCreateSection={handleCreateSection}
        onDeleteEmptySection={handleDeleteEmptySection}
        isDraggingBookmark={draggedBookmarkIds.length > 0}
        draggedBookmarkIds={draggedBookmarkIds}
        onDropBookmarksToSection={handleDropBookmarksToSection}
        onDropBookmarksToFavorites={handleDropBookmarksToFavorites}
      />

      {/* Right Workspace Column */}
      <div className="flex-1 min-w-0 flex flex-col">
        {/* Unified Sticky Top Bar (Title + Semantic Search + Filters + Favorites + Sort + View Modes) */}
        <header className="sticky top-0 z-20 border-b border-line bg-panel">
          <div className="h-14 px-4 sm:px-6 lg:px-8 border-b border-line/70 flex items-center justify-between gap-3">
            <div className="flex items-center gap-3 min-w-0">
              <button
                type="button"
                onClick={() => setIsMobileSidebarOpen(true)}
                aria-label="Ouvrir le menu des sections"
                className="lg:hidden p-2 rounded-ctl bg-panel hover:bg-hov border border-line text-mut hover:text-ink cursor-pointer"
              >
                <Menu className="w-4 h-4" strokeWidth={1.9} />
              </button>

              <div className="min-w-0">
                {selectedCategory === "all" ? (
                  <h1 className="text-[17px] sm:text-[20px] font-extrabold tracking-[-0.025em] text-ink truncate leading-tight">
                    {onlyFavorites ? "Favoris" : "Toutes les ressources"}
                  </h1>
                ) : (
                  <nav aria-label="Chemin de la section" className="flex items-center gap-1.5 min-w-0 flex-wrap">
                    {getSectionAncestors(selectedCategory).map((ancPath, idx, arr) => {
                      const leaf = ancPath.split(" / ").pop() || ancPath;
                      const isLast = idx === arr.length - 1;
                      return (
                        <React.Fragment key={ancPath}>
                          {idx > 0 && <span className="text-mut text-sm">/</span>}
                          {isLast ? (
                            <h1 className="text-[17px] sm:text-[20px] font-extrabold tracking-[-0.025em] text-ink truncate leading-tight">
                              {leaf}
                            </h1>
                          ) : (
                            <button
                              type="button"
                              onClick={() => handleSelectCategory(ancPath)}
                              className="text-[14px] sm:text-[16px] font-bold text-mut hover:text-ink truncate cursor-pointer"
                            >
                              {leaf}
                            </button>
                          )}
                        </React.Fragment>
                      );
                    })}
                  </nav>
                )}
                <p className="text-[11.5px] text-mut hidden sm:block leading-tight mt-0.5 tabular-nums">
                  Bibliothèque · {filteredBookmarks.length} lien{filteredBookmarks.length > 1 ? "s" : ""} affiché{filteredBookmarks.length > 1 ? "s" : ""}
                </p>
              </div>
            </div>

            <div className="flex items-center gap-2 shrink-0">
              {draggedBookmarkIds.length > 0 && (
                <span className="hidden md:inline-flex items-center gap-1.5 text-xs font-semibold text-ink bg-wbg border border-line px-2.5 py-1.5 rounded-ctl whitespace-nowrap">
                  Déposez sur une section à gauche
                </span>
              )}

              <PWAInstallButton variant="header" />

              <button
                type="button"
                onClick={toggleTheme}
                aria-label={theme === "dark" ? "Passer au mode clair" : "Passer au mode sombre"}
                title={theme === "dark" ? "Passer au mode clair" : "Passer au mode sombre"}
                className="w-8 h-8 sm:w-9 sm:h-9 rounded-ctl bg-panel hover:bg-hov text-ink border border-line flex items-center justify-center transition-colors cursor-pointer shrink-0"
              >
                {theme === "dark" ? (
                  <Sun className="w-4 h-4" strokeWidth={1.9} />
                ) : (
                  <Moon className="w-4 h-4" strokeWidth={1.9} />
                )}
              </button>

              {filteredBookmarks.length > 0 && viewMode !== "graph" && (
                <button
                  type="button"
                  onClick={() => {
                    if (selectionMode || selectedIds.length > 0) {
                      handleClearSelection();
                    } else {
                      setSelectionMode(true);
                    }
                  }}
                  className={`flex items-center gap-1.5 px-2.5 sm:px-3 py-1.5 sm:py-2 text-xs font-semibold rounded-ctl border transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                    selectionMode || selectedIds.length > 0
                      ? "bg-acc border-acc text-accink font-bold"
                      : "bg-panel hover:bg-hov text-ink border-line"
                  }`}
                >
                  <CheckSquare className="w-4 h-4" strokeWidth={1.9} />
                  <span className="tabular-nums hidden sm:inline">
                    {selectedIds.length > 0
                      ? `${selectedIds.length} sélectionné${selectedIds.length > 1 ? "s" : ""}`
                      : selectionMode
                      ? "Terminer"
                      : "Sélectionner"}
                  </span>
                </button>
              )}

              <button
                type="button"
                onClick={() => setIsAddOpen(true)}
                className="flex items-center gap-1.5 px-3 sm:px-3.5 py-1.5 sm:py-2 text-xs font-bold rounded-ctl bg-acc text-accink hover:opacity-90 transition-opacity cursor-pointer whitespace-nowrap shrink-0"
              >
                <Plus className="w-4 h-4" strokeWidth={2.2} />
                <span className="hidden sm:inline">Ajouter un lien</span>
                <span className="sm:hidden">Ajouter</span>
              </button>
            </div>
          </div>

          {/* Always-Visible Sticky Semantic Search, Filters, Favorites, Sort & View Controls */}
          <div className="px-4 sm:px-6 lg:px-8 py-2.5 bg-panel">
            <div className="max-w-[1280px] mx-auto">
              <SearchControlsBar
                searchQuery={searchQuery}
                onSearchChange={setSearchQuery}
                searchFieldTarget={searchFieldTarget}
                isVectorMode={isVectorMode}
                onToggleVectorMode={setIsVectorMode}
                isVectorSearching={isVectorSearching}
                selectedTagsCount={selectedTags.length}
                showAdvancedPanel={showAdvancedFilters}
                onToggleAdvancedPanel={() => setShowAdvancedFilters((prev) => !prev)}
                viewMode={viewMode}
                onToggleViewMode={setViewMode}
                onlyFavorites={onlyFavorites}
                onToggleFavorites={() => setOnlyFavorites((prev) => !prev)}
                sortBy={sortBy}
                onSortChange={setSortBy}
              />
            </div>
          </div>
        </header>

        {/* Main Workspace Canvas */}
        <main className="flex-1 max-w-[1280px] w-full mx-auto px-4 sm:px-6 lg:px-8 py-5">
          {/* Expandable Advanced Filters Drawer, Active Filter Chips & Mobile Section Switcher */}
          <SearchFiltersExtras
            showAdvancedPanel={showAdvancedFilters}
            searchQuery={searchQuery}
            onSearchChange={setSearchQuery}
            searchFieldTarget={searchFieldTarget}
            onSearchFieldTargetChange={setSearchFieldTarget}
            vectorThreshold={vectorThreshold}
            onVectorThresholdChange={setVectorThreshold}
            categories={categoriesWithCounts}
            selectedCategory={selectedCategory}
            onSelectCategory={handleSelectCategory}
            allTags={allTagsWithCounts}
            selectedTags={selectedTags}
            onToggleTag={handleToggleTag}
            onClearTags={() => setSelectedTags([])}
            tagMatchMode={tagMatchMode}
            onToggleTagMatchMode={() => setTagMatchMode((prev) => (prev === "and" ? "or" : "and"))}
            onlyFavorites={onlyFavorites}
            onResetAllFilters={handleResetAllFilters}
            publicTotalCount={publicBookmarks.length}
            protectedSections={Array.from(protectedSectionNames)}
            unlockedSections={unlockedSections}
            onOpenProtectSection={() =>
              setPasswordModal({
                isOpen: true,
                mode: "protect",
                sectionName:
                  selectedCategory !== "all" && !protectedSectionNames.has(selectedCategory)
                    ? selectedCategory
                    : undefined,
              })
            }
            onManageSectionLock={(sectionName) =>
              setPasswordModal({
                isOpen: true,
                mode: "manage",
                sectionName,
              })
            }
          />

          {/* Neutral 4-Column KPI Summary Strip */}
          {!loading && bookmarks.length > 0 && (
            <div className="grid grid-cols-2 lg:grid-cols-4 gap-3 mb-5">
              <div className="bg-panel border border-line rounded-card p-3.5 flex flex-col justify-between gap-2.5">
                <div className="flex items-center justify-between gap-2">
                  <span className="text-[11px] font-semibold text-mut">Ressources publiques</span>
                  <span className="w-7 h-7 rounded-ctl bg-acc text-accink dark:bg-[#2b1a0d] dark:text-acc flex items-center justify-center shrink-0">
                    <BookmarkIcon className="w-4 h-4" strokeWidth={1.9} />
                  </span>
                </div>
                <div className="text-[24px] sm:text-[26px] font-extrabold tracking-[-0.03em] text-ink leading-none tabular-nums">
                  {publicBookmarks.length}
                </div>
              </div>

              <div className="bg-panel border border-line rounded-card p-3.5 flex flex-col justify-between gap-2.5">
                <div className="flex items-center justify-between gap-2">
                  <span className="text-[11px] font-semibold text-mut">Sections & dossiers</span>
                  <span className="w-7 h-7 rounded-ctl bg-acc text-accink dark:bg-[#2b1a0d] dark:text-acc flex items-center justify-center shrink-0">
                    <Folder className="w-4 h-4" strokeWidth={1.9} />
                  </span>
                </div>
                <div className="text-[24px] sm:text-[26px] font-extrabold tracking-[-0.03em] text-ink leading-none tabular-nums">
                  {flatSectionChoices.length}
                </div>
              </div>

              <div className="bg-panel border border-line rounded-card p-3.5 flex flex-col justify-between gap-2.5">
                <div className="flex items-center justify-between gap-2">
                  <span className="text-[11px] font-semibold text-mut">Liens favoris</span>
                  <span className="w-7 h-7 rounded-ctl bg-acc text-accink dark:bg-[#2b1a0d] dark:text-acc flex items-center justify-center shrink-0">
                    <Star className="w-4 h-4" strokeWidth={1.9} />
                  </span>
                </div>
                <div className="text-[24px] sm:text-[26px] font-extrabold tracking-[-0.03em] text-ink leading-none tabular-nums">
                  {publicFavoritesCount}
                </div>
              </div>

              <div className="bg-panel border border-line rounded-card p-3.5 flex flex-col justify-between gap-2.5">
                <div className="flex items-center justify-between gap-2">
                  <span className="text-[11px] font-semibold text-mut">Tags indexés</span>
                  <span className="w-7 h-7 rounded-ctl bg-acc text-accink dark:bg-[#2b1a0d] dark:text-acc flex items-center justify-center shrink-0">
                    <Tag className="w-4 h-4" strokeWidth={1.9} />
                  </span>
                </div>
                <div className="text-[24px] sm:text-[26px] font-extrabold tracking-[-0.03em] text-ink leading-none tabular-nums">
                  {allTagsWithCounts.length}
                </div>
              </div>
            </div>
          )}

          {vectorSearchError && (
            <div className="mb-5 p-3 rounded-card bg-kobg border border-ko/30 text-xs text-ko flex items-center justify-between gap-3">
              <span>{vectorSearchError}</span>
              <button
                onClick={() => setIsVectorMode(false)}
                className="px-2.5 py-1 rounded-ctl bg-panel border border-line text-ink font-semibold whitespace-nowrap transition-colors cursor-pointer"
              >
                Passer en mots-clés
              </button>
            </div>
          )}

          {/* Daily Google Drive Backup Catch-up Banner */}
          {isTodayBackupMissing && !isDriveConnected && !dismissedDriveCatchupNotice && (
            <div className="mb-5 px-4 py-3 rounded-card bg-panel border border-line flex flex-wrap items-center justify-between gap-3">
              <div className="flex items-center gap-2.5 min-w-0">
                <div className="w-8 h-8 rounded-ctl bg-wbg border border-line text-ink flex items-center justify-center shrink-0">
                  <Cloud className="w-4 h-4" strokeWidth={1.9} />
                </div>
                <div className="min-w-0">
                  <p className="text-xs font-bold text-ink">
                    Sauvegarde quotidienne Google Drive en attente
                  </p>
                  <p className="text-[11.5px] text-mut">
                    La sauvegarde du jour n&apos;a pas encore été envoyée. Reconnectez Google Drive pour l&apos;archiver en un clic.
                  </p>
                </div>
              </div>
              <div className="flex items-center gap-2 shrink-0">
                <button
                  type="button"
                  disabled={isRunningCatchupBackup}
                  onClick={handleOneClickConnectAndBackup}
                  className="px-3.5 py-1.5 rounded-ctl bg-acc text-accink text-xs font-bold flex items-center gap-1.5 hover:opacity-90 transition-opacity cursor-pointer disabled:opacity-50"
                >
                  {isRunningCatchupBackup ? (
                    <Loader2 className="w-3.5 h-3.5 animate-spin" />
                  ) : (
                    <Cloud className="w-3.5 h-3.5" strokeWidth={2} />
                  )}
                  <span>Connecter & sauvegarder</span>
                </button>
                <button
                  type="button"
                  disabled={isRunningCatchupBackup}
                  onClick={() => setDismissedDriveCatchupNotice(true)}
                  className="px-2.5 py-1.5 rounded-ctl bg-wbg hover:bg-hov border border-line text-xs font-semibold text-mut hover:text-ink cursor-pointer"
                >
                  Plus tard
                </button>
              </div>
            </div>
          )}

          {/* Batch Feedback Notification */}
          {batchFeedback && (
            <div
              className={`mb-5 px-4 py-2.5 rounded-card border text-xs font-semibold flex items-center justify-between gap-3 ${
                batchFeedback.type === "error"
                  ? "bg-kobg border-ko/30 text-ko"
                  : "bg-okbg border-ok/30 text-ok"
              }`}
            >
              <span>{batchFeedback.message}</span>
              <button
                type="button"
                onClick={() => setBatchFeedback(null)}
                className="hover:opacity-75 cursor-pointer"
              >
                <X className="w-3.5 h-3.5" />
              </button>
            </div>
          )}

          {/* Batch Section Assignment & Bulk Tag Editing Bar */}
          {(selectionMode || selectedIds.length > 0) && viewMode !== "graph" && filteredBookmarks.length > 0 && (
            <div className="mb-6 p-4 rounded-card bg-panel border border-line space-y-4">
              <div className="flex flex-wrap items-center justify-between gap-3">
                <div className="flex flex-wrap items-center gap-3 text-xs">
                  <span className="font-bold text-ink flex items-center gap-1.5">
                    <FolderInput className="w-4 h-4 text-ink" strokeWidth={1.9} />
                    <span>
                      {selectedIds.length > 0
                        ? `${selectedIds.length} lien${selectedIds.length > 1 ? "s sélectionnés" : " sélectionné"}`
                        : "Cliquez sur n'importe quel bento pour sélectionner"}
                    </span>
                  </span>
                  {selectedIds.length > 0 && (
                    <span className="text-[11px] text-mut">
                      Mode sélection actif : cliquez n&apos;importe où sur les cartes suivantes
                    </span>
                  )}
                  <button
                    type="button"
                    onClick={handleSelectAllFiltered}
                    className="text-ink underline underline-offset-2 font-bold cursor-pointer"
                  >
                    {filteredBookmarks.every((b) => selectedIdSet.has(b.id))
                      ? "Tout désélectionner"
                      : `Tout sélectionner (${filteredBookmarks.length})`}
                  </button>
                </div>

                <div className="flex items-center gap-2">
                  {selectedIds.length > 0 && (
                    <button
                      type="button"
                      onClick={handleRequestBatchDelete}
                      className="flex items-center gap-1.5 px-3 py-1.5 rounded-ctl bg-kobg hover:bg-ko text-ko hover:text-white border border-ko/30 text-xs font-bold transition-colors cursor-pointer whitespace-nowrap"
                    >
                      <Trash2 className="w-3.5 h-3.5" strokeWidth={2} />
                      <span>Supprimer ({selectedIds.length})</span>
                    </button>
                  )}

                  <button
                    type="button"
                    onClick={handleClearSelection}
                    className="flex items-center gap-1 px-2 py-1.5 text-xs font-semibold text-mut hover:text-ink cursor-pointer"
                  >
                    <X className="w-3.5 h-3.5" strokeWidth={1.9} />
                    <span>Fermer</span>
                  </button>
                </div>
              </div>

              {selectedIds.length > 0 && (
                <div className="grid grid-cols-1 lg:grid-cols-2 gap-4 pt-3 border-t border-line">
                  {/* Column 1: Batch Section Reassignment */}
                  <div className="space-y-2.5">
                    <div className="text-xs font-bold text-ink flex items-center gap-1.5">
                      <FolderInput className="w-3.5 h-3.5" strokeWidth={1.9} />
                      <span>Déplacer / relier à une section ou sous-dossier</span>
                    </div>

                    <div className="flex flex-col sm:flex-row gap-2">
                      <div className="flex-1">
                        <SectionSelector
                          value={batchSectionInput}
                          onChange={setBatchSectionInput}
                          sections={flatSectionChoices.map((c) => c.fullPath)}
                          protectedSections={protectedSectionNames}
                          disabled={isBatchAssigning}
                          maxLength={BOOKMARK_LIMITS.categoryNameMax}
                          placeholder="Rechercher ou créer une section (ex : Formule 1 / Technique)..."
                        />
                      </div>
                      <button
                        type="button"
                        disabled={!batchSectionInput.trim() || isBatchAssigning}
                        onClick={() => handleBatchAssignSection()}
                        className="px-4 py-2 rounded-ctl bg-acc text-accink disabled:opacity-40 text-xs font-bold flex items-center justify-center gap-1.5 whitespace-nowrap shrink-0 cursor-pointer"
                      >
                        {isBatchAssigning ? (
                          <Loader2 className="w-3.5 h-3.5 animate-spin" />
                        ) : (
                          <Check className="w-3.5 h-3.5" strokeWidth={2.2} />
                        )}
                        <span>Relier à cette section</span>
                      </button>
                    </div>
                  </div>

                  {/* Column 2: Bulk Tag Editing */}
                  <div className="space-y-2.5 lg:border-l lg:border-line lg:pl-4">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <span className="text-xs font-bold text-ink flex items-center gap-1.5">
                        <Tag className="w-3.5 h-3.5" strokeWidth={1.9} />
                        <span>Modifier les tags en masse</span>
                      </span>

                      <div className="flex items-center gap-1 p-0.5 bg-app border border-line rounded-ctl">
                        {(
                          [
                            { id: "add", label: "Ajouter" },
                            { id: "replace", label: "Remplacer" },
                            { id: "remove", label: "Retirer" },
                          ] as { id: BatchTagOperation; label: string }[]
                        ).map((op) => (
                          <button
                            key={op.id}
                            type="button"
                            onClick={() => setBatchTagOperation(op.id)}
                            className={`px-2.5 py-1 rounded-[5px] text-[11px] font-bold transition-colors cursor-pointer ${
                              batchTagOperation === op.id
                                ? op.id === "remove"
                                  ? "bg-ko text-white"
                                  : "bg-acc text-accink"
                                : "text-mut hover:text-ink"
                            }`}
                          >
                            {op.label}
                          </button>
                        ))}
                      </div>
                    </div>

                    {allTagsWithCounts.length > 0 && (
                      <div className="flex flex-wrap items-center gap-1.5">
                        {allTagsWithCounts.slice(0, 10).map((t) => {
                          const active = batchTagsInput
                            .split(",")
                            .map((x) => x.trim().replace(/^#+/, "").toLowerCase())
                            .includes(t.name.toLowerCase());
                          return (
                            <button
                              key={t.name}
                              type="button"
                              onClick={() => handleAppendQuickTagToBatchInput(t.name)}
                              className={`px-2 py-0.5 rounded-[5px] text-[11px] font-semibold border transition-colors cursor-pointer ${
                                active
                                  ? "bg-acc border-acc text-accink"
                                  : "bg-wbg border-line text-mut hover:text-ink"
                              }`}
                            >
                              #{t.name}
                            </button>
                          );
                        })}
                      </div>
                    )}

                    <div className="flex flex-col sm:flex-row gap-2">
                      <input
                        type="text"
                        value={batchTagsInput}
                        onChange={(e) => setBatchTagsInput(e.target.value)}
                        onKeyDown={(e) => {
                          if (e.key === "Enter") {
                            e.preventDefault();
                            handleBatchUpdateTags();
                          }
                        }}
                        placeholder={
                          batchTagOperation === "remove"
                            ? "Tags à retirer (ex : veille, ressources)..."
                            : batchTagOperation === "replace"
                            ? "Nouveaux tags (séparés par virgule, vide = effacer)..."
                            : "Tags à ajouter (ex : f1, gp, actualité)..."
                        }
                        className="flex-1 px-3.5 py-2 bg-app border border-line rounded-ctl text-xs text-ink placeholder-mut focus:outline-none focus:border-ink"
                      />
                      <button
                        type="button"
                        disabled={
                          isBatchTagging ||
                          (batchTagOperation !== "replace" && !batchTagsInput.trim())
                        }
                        onClick={handleBatchUpdateTags}
                        className={`px-4 py-2 rounded-ctl disabled:opacity-40 text-xs font-bold flex items-center justify-center gap-1.5 whitespace-nowrap shrink-0 cursor-pointer ${
                          batchTagOperation === "remove"
                            ? "bg-ko text-white"
                            : "bg-acc text-accink"
                        }`}
                      >
                        {isBatchTagging ? (
                          <Loader2 className="w-3.5 h-3.5 animate-spin" />
                        ) : (
                          <Check className="w-3.5 h-3.5" strokeWidth={2.2} />
                        )}
                        <span>
                          {batchTagOperation === "replace" && !batchTagsInput.trim()
                            ? "Vider les tags"
                            : "Appliquer les tags"}
                        </span>
                      </button>
                    </div>
                  </div>
                </div>
              )}
            </div>
          )}

          {/* Content State */}
          {loading ? (
            <div className="py-24 flex flex-col items-center justify-center space-y-3">
              <Loader2 className="w-7 h-7 animate-spin text-ink" strokeWidth={2} />
              <p className="text-xs text-mut font-medium">
                Chargement de votre bibliothèque Cloud Firestore...
              </p>
            </div>
          ) : bookmarks.length === 0 ? (
            <EmptyState
              onOpenAddModal={() => setIsAddOpen(true)}
              userId={user?.uid || ""}
            />
          ) : selectedCategory !== "all" && isSectionLocked(selectedCategory) ? (
            <div className="py-14 px-6 max-w-md mx-auto rounded-card bg-panel border border-line text-center space-y-4">
              <div className="w-11 h-11 rounded-ctl bg-wbg border border-line text-ink flex items-center justify-center mx-auto">
                <Lock className="w-5 h-5" strokeWidth={1.9} />
              </div>
              <div className="space-y-1.5">
                <h2 className="text-base font-bold text-ink">
                  Section « {selectedCategory} » protégée
                </h2>
                <p className="text-xs text-mut leading-relaxed">
                  Cette section est verrouillée par mot de passe et ses liens sont masqués du filtre « Toutes ».
                </p>
              </div>
              <div className="flex flex-wrap items-center justify-center gap-2 pt-1">
                <button
                  type="button"
                  onClick={() =>
                    setPasswordModal({
                      isOpen: true,
                      mode: "unlock",
                      sectionName:
                        getEffectiveLockName(
                          selectedCategory,
                          protectedSectionNames,
                          unlockedSectionSet
                        ) || selectedCategory,
                    })
                  }
                  className="px-4 py-2 rounded-ctl bg-acc text-accink text-xs font-bold flex items-center gap-1.5 cursor-pointer whitespace-nowrap"
                >
                  <Unlock className="w-3.5 h-3.5" strokeWidth={2} />
                  <span>Déverrouiller la section</span>
                </button>
                <button
                  type="button"
                  onClick={() => setSelectedCategory("all")}
                  className="px-4 py-2 rounded-ctl bg-wbg hover:bg-hov border border-line text-ink text-xs font-semibold cursor-pointer whitespace-nowrap"
                >
                  Retour à Toutes
                </button>
              </div>
            </div>
          ) : filteredBookmarks.length === 0 ? (
            <div className="py-16 text-center max-w-sm mx-auto">
              <Layers className="w-9 h-9 text-mut mx-auto mb-3" strokeWidth={1.6} />
              <p className="text-sm font-bold text-ink mb-1">
                {selectedCategory === "all" && protectedSectionNames.size > 0 && publicBookmarks.length === 0
                  ? "Tous vos liens actuels sont dans des sections protégées"
                  : "Aucun lien ne correspond à votre recherche"}
              </p>
              <p className="text-xs text-mut mb-4">
                {selectedCategory === "all" && protectedSectionNames.size > 0 && publicBookmarks.length === 0
                  ? "Sélectionnez une section protégée ci-dessus pour la déverrouiller."
                  : isVectorMode
                  ? "Essayez d'ajuster le seuil de similarité dans les filtres avancés ou d'élargir votre requête."
                  : "Vérifiez l'orthographe ou réinitialisez les filtres sélectionnés."}
              </p>
              <button
                onClick={handleResetAllFilters}
                className="px-3.5 py-2 rounded-ctl bg-panel hover:bg-hov border border-line text-xs font-semibold text-ink cursor-pointer"
              >
                Réinitialiser les filtres
              </button>
            </div>
          ) : viewMode === "graph" ? (
            <KnowledgeGraphView
              bookmarks={filteredBookmarks}
              allBookmarks={selectedCategory === "all" ? publicBookmarks : accessibleBookmarks}
              onEdit={(bm) => setEditingBookmark(bm)}
              onDelete={handleRequestDeleteSingle}
              onPreview={(bm) => setPreviewBookmarkId(bm.id)}
              onTagClick={handleToggleTag}
              selectedCategory={selectedCategory}
              onSelectCategory={handleSelectCategory}
            />
          ) : viewMode === "grid" ? (
            <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-4">
              {filteredBookmarks.map((bookmark) => (
                <BookmarkCard
                  key={bookmark.id}
                  bookmark={bookmark}
                  onTagClick={handleToggleTag}
                  onEdit={(bm) => setEditingBookmark(bm)}
                  onDelete={handleRequestDeleteSingle}
                  onPreview={(bm) => setPreviewBookmarkId(bm.id)}
                  isVectorResult={isVectorMode && Boolean(searchQuery.trim() && bookmark.similarityScore)}
                  selectionMode={selectionMode || selectedIds.length > 0}
                  selected={selectedIdSet.has(bookmark.id)}
                  selectedIds={selectedIds}
                  onToggleSelect={handleToggleSelectBookmark}
                  onDragStartBookmark={(ids) => setDraggedBookmarkIds(ids)}
                  onDragEndBookmark={() => setDraggedBookmarkIds([])}
                />
              ))}
            </div>
          ) : (
            <div className="space-y-2.5">
              {filteredBookmarks.map((bookmark) => (
                <BookmarkListRow
                  key={bookmark.id}
                  bookmark={bookmark}
                  onTagClick={handleToggleTag}
                  onEdit={(bm) => setEditingBookmark(bm)}
                  onDelete={handleRequestDeleteSingle}
                  onPreview={(bm) => setPreviewBookmarkId(bm.id)}
                  isVectorResult={isVectorMode && Boolean(searchQuery.trim() && bookmark.similarityScore)}
                  selectionMode={selectionMode || selectedIds.length > 0}
                  selected={selectedIdSet.has(bookmark.id)}
                  selectedIds={selectedIds}
                  onToggleSelect={handleToggleSelectBookmark}
                  onDragStartBookmark={(ids) => setDraggedBookmarkIds(ids)}
                  onDragEndBookmark={() => setDraggedBookmarkIds([])}
                />
              ))}
            </div>
          )}
        </main>
      </div>

      {/* Modals */}
      <AddBookmarkModal
        isOpen={isAddOpen}
        onClose={() => setIsAddOpen(false)}
        userId={user?.uid || ""}
        onSuccess={() => {}}
        existingCategories={categoriesWithCounts.map((c) => c.name)}
        existingBookmarks={bookmarks}
        defaultCategory={selectedCategory !== "all" ? selectedCategory : undefined}
      />

      <EditBookmarkModal
        isOpen={Boolean(editingBookmark)}
        bookmark={editingBookmark}
        onClose={() => setEditingBookmark(null)}
        existingCategories={categoriesWithCounts.map((c) => c.name)}
      />

      <LinkPreviewModal
        isOpen={Boolean(previewBookmark)}
        bookmark={previewBookmark}
        onClose={() => setPreviewBookmarkId(null)}
        onEdit={(bm) => {
          setPreviewBookmarkId(null);
          setEditingBookmark(bm);
        }}
      />

      <DeleteConfirmModal
        isOpen={deleteTargets.length > 0}
        bookmarks={deleteTargets}
        isDeleting={isDeletingBookmarks}
        errorMsg={deleteError}
        onCancel={() => {
          if (!isDeletingBookmarks) {
            setDeleteTargets([]);
            setDeleteError(null);
          }
        }}
        onConfirm={handleConfirmDelete}
      />

      <AskAiModal
        isOpen={isAskAiOpen}
        onClose={() => setIsAskAiOpen(false)}
        bookmarks={selectedCategory === "all" ? publicBookmarks : accessibleBookmarks}
      />

      <ChromeExtensionModal
        isOpen={isExtensionModalOpen}
        onClose={() => setIsExtensionModalOpen(false)}
        existingBookmarks={bookmarks}
      />

      <MetaSyncModal
        isOpen={isMetaModalOpen}
        onClose={() => setIsMetaModalOpen(false)}
        existingBookmarks={bookmarks}
      />

      <SectionPasswordModal
        isOpen={passwordModal.isOpen}
        mode={passwordModal.mode}
        userId={user?.uid || ""}
        initialSectionName={passwordModal.sectionName}
        availableSections={categoriesWithCounts.map((c) => c.name)}
        sectionLocks={sectionLocks}
        onClose={() => setPasswordModal((prev) => ({ ...prev, isOpen: false }))}
        onUnlocked={(sec) => {
          setUnlockedSections((prev) => (prev.includes(sec) ? prev : [...prev, sec]));
          setBatchFeedback({
            type: "success",
            message: `Section « ${sec} » déverrouillée pour cette session.`,
          });
          setTimeout(() => setBatchFeedback(null), 3500);
        }}
        onLocked={(sec) => {
          setUnlockedSections((prev) => prev.filter((s) => s !== sec));
          setSelectedIds([]);
          setBatchFeedback({
            type: "success",
            message: `Section « ${sec} » verrouillée.`,
          });
          setTimeout(() => setBatchFeedback(null), 3500);
        }}
        onProtected={(sec) => {
          setUnlockedSections((prev) => prev.filter((s) => s !== sec));
          setSelectedIds([]);
          setBatchFeedback({
            type: "success",
            message: `Section « ${sec} » protégée par mot de passe et masquée du filtre « Toutes ».`,
          });
          setTimeout(() => setBatchFeedback(null), 4500);
        }}
        onUnprotected={(sec) => {
          setUnlockedSections((prev) => prev.filter((s) => s !== sec));
          setBatchFeedback({
            type: "success",
            message: `Protection retirée sur la section « ${sec} ».`,
          });
          setTimeout(() => setBatchFeedback(null), 3500);
        }}
      />

      <SettingsModal
        isOpen={isSettingsOpen}
        onClose={() => setIsSettingsOpen(false)}
        userId={user?.uid || ""}
        userEmail={user?.email || ""}
        bookmarks={bookmarks}
        sectionLocks={sectionLocks}
        protectedSectionNames={protectedSectionNames}
        backupSettings={backupSettings}
        driveAccessToken={driveAccessToken}
        onConnectGoogleDrive={connectGoogleDrive}
        onClearDriveToken={clearDriveToken}
        onNotify={(type, message) => {
          setBatchFeedback({ type, message });
          setTimeout(() => setBatchFeedback(null), 5000);
        }}
      />
    </div>
  );
}

export default function App() {
  return (
    <ThemeProvider>
      <AuthProvider>
        <AppContent />
        <OfflineIndicator />
      </AuthProvider>
    </ThemeProvider>
  );
}

function AppContent() {
  const { user, loading } = useAuth();

  if (loading) {
    return (
      <div className="min-h-screen bg-app flex flex-col items-center justify-center space-y-4">
        <div className="w-11 h-11 rounded-card bg-acc text-accink flex items-center justify-center">
          <Sparkles className="w-5 h-5 animate-pulse" strokeWidth={2} />
        </div>
        <div className="flex items-center gap-2 text-xs font-medium text-mut">
          <Loader2 className="w-3.5 h-3.5 animate-spin text-ink" />
          <span>Initialisation de Bookmark Manager IA...</span>
        </div>
      </div>
    );
  }

  if (!user) {
    return <AuthView />;
  }

  return <Dashboard />;
}

