import React, { useEffect, useMemo, useRef, useState } from "react";
import {
  X,
  Settings,
  Cloud,
  HardDriveDownload,
  Upload,
  RefreshCw,
  Trash2,
  RotateCcw,
  Check,
  AlertCircle,
  AlertTriangle,
  Loader2,
  FileArchive,
  FileJson,
  Clock,
  Shield,
  Sparkles,
  LogOut,
  FolderOpen,
  History,
  Tag,
  CheckCircle2,
} from "lucide-react";
import { APP_RELEASES, APP_VERSION, ChangelogEntryType } from "../lib/changelog";
import { Bookmark, SectionLock } from "../types";
import {
  BackupSettings,
  RestoreAnalysis,
  RestoreConflictMode,
  analyzeBackupRestore,
  buildBackupPayload,
  createBackupJsonBlob,
  createBackupZipBlob,
  estimateBackupJsonSize,
  executeBackupRestore,
  formatBytesHuman,
  parseBackupFileOrBlob,
  saveBackupSettings,
} from "../lib/backupService";
import {
  DRIVE_BACKUP_FOLDER_NAME,
  DriveAuthError,
  DriveBackupFile,
  deleteDriveBackup,
  downloadDriveBackup,
  ensureBackupFolder,
  listDriveBackups,
  uploadBackupToDrive,
} from "../lib/googleDriveService";

interface SettingsModalProps {
  isOpen: boolean;
  onClose: () => void;
  userId: string;
  userEmail: string;
  bookmarks: Bookmark[];
  sectionLocks: SectionLock[];
  protectedSectionNames: Set<string>;
  backupSettings: BackupSettings;
  driveAccessToken: string | null;
  onConnectGoogleDrive: () => Promise<string | null>;
  onClearDriveToken: () => void;
  onNotify: (type: "success" | "error", message: string) => void;
}

type SettingsTab = "drive" | "local" | "version";

const CHANGE_TYPE_META: Record<
  ChangelogEntryType,
  { label: string; badgeClass: string }
> = {
  feature: {
    label: "Nouveauté",
    badgeClass: "bg-okbg text-ok border-ok/30",
  },
  improvement: {
    label: "Amélioration",
    badgeClass: "bg-wbg text-ink border-line",
  },
  fix: {
    label: "Correctif",
    badgeClass: "bg-panel text-mut border-line",
  },
};

function formatDisplayDate(iso?: string): string {
  if (!iso) return "Date inconnue";
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return "Date inconnue";
  return new Intl.DateTimeFormat("fr-FR", {
    dateStyle: "medium",
    timeStyle: "short",
  }).format(d);
}

function formatReleaseDate(dateStr: string): string {
  const d = new Date(`${dateStr}T12:00:00Z`);
  if (Number.isNaN(d.getTime())) return dateStr;
  return new Intl.DateTimeFormat("fr-FR", {
    dateStyle: "long",
  }).format(d);
}

export function SettingsModal({
  isOpen,
  onClose,
  userId,
  userEmail,
  bookmarks,
  sectionLocks,
  protectedSectionNames,
  backupSettings,
  driveAccessToken,
  onConnectGoogleDrive,
  onClearDriveToken,
  onNotify,
}: SettingsModalProps) {
  const [activeTab, setActiveTab] = useState<SettingsTab>("drive");
  const [localError, setLocalError] = useState<string | null>(null);
  const [localSuccess, setLocalSuccess] = useState<string | null>(null);

  // Drive state
  const [isConnectingDrive, setIsConnectingDrive] = useState(false);
  const [isUploadingDrive, setIsUploadingDrive] = useState(false);
  const [isLoadingDriveList, setIsLoadingDriveList] = useState(false);
  const [driveFiles, setDriveFiles] = useState<DriveBackupFile[]>([]);
  const [hasLoadedDriveList, setHasLoadedDriveList] = useState(false);
  const [downloadingFileId, setDownloadingFileId] = useState<string | null>(null);

  // Explicit Drive delete confirmation state
  const [deleteCandidate, setDeleteCandidate] = useState<DriveBackupFile | null>(null);
  const [isDeletingDriveFile, setIsDeletingDriveFile] = useState(false);

  // Restore analysis & explicit confirmation state (shared for Drive & local)
  const [restoreSourceLabel, setRestoreSourceLabel] = useState<string>("");
  const [restoreAnalysis, setRestoreAnalysis] = useState<RestoreAnalysis | null>(null);
  const [restoreMode, setRestoreMode] = useState<RestoreConflictMode>("skip_duplicates");
  const [isRestoring, setIsRestoring] = useState(false);
  const [restoreProgress, setRestoreProgress] = useState<{ done: number; total: number } | null>(
    null
  );

  // Local export / import state
  const [isExportingZip, setIsExportingZip] = useState(false);
  const [isParsingLocalFile, setIsParsingLocalFile] = useState(false);
  const [estimatedZipBytes, setEstimatedZipBytes] = useState<number | null>(null);
  const [isSavingPref, setIsSavingPref] = useState(false);
  const fileInputRef = useRef<HTMLInputElement | null>(null);

  const isBusy =
    isConnectingDrive ||
    isUploadingDrive ||
    isDeletingDriveFile ||
    isRestoring ||
    isExportingZip ||
    isParsingLocalFile ||
    Boolean(downloadingFileId);

  useEffect(() => {
    if (!isOpen) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape" && !isBusy) {
        if (deleteCandidate) {
          setDeleteCandidate(null);
        } else if (restoreAnalysis) {
          setRestoreAnalysis(null);
        } else {
          onClose();
        }
      }
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [isOpen, isBusy, deleteCandidate, restoreAnalysis, onClose]);

  const backupPayload = useMemo(
    () =>
      buildBackupPayload({
        bookmarks,
        sectionLocks,
        protectedSectionNames,
        userEmail,
        excludeEmbeddings: backupSettings.excludeEmbeddings,
        includeProtectedSections: backupSettings.includeProtectedSections,
      }),
    [
      bookmarks,
      sectionLocks,
      protectedSectionNames,
      userEmail,
      backupSettings.excludeEmbeddings,
      backupSettings.includeProtectedSections,
    ]
  );

  const estimatedRawJsonBytes = useMemo(
    () => (isOpen ? estimateBackupJsonSize(backupPayload) : 0),
    [isOpen, backupPayload]
  );

  useEffect(() => {
    if (!isOpen) return;
    let cancelled = false;
    createBackupZipBlob(backupPayload)
      .then((res) => {
        if (!cancelled) setEstimatedZipBytes(res.compressedBytes);
      })
      .catch(() => {
        if (!cancelled) setEstimatedZipBytes(null);
      });
    return () => {
      cancelled = true;
    };
  }, [isOpen, backupPayload]);

  const loadDriveFiles = async (token: string) => {
    setIsLoadingDriveList(true);
    setLocalError(null);
    try {
      const folderId = await ensureBackupFolder(token, backupSettings.driveFolderId);
      if (folderId !== backupSettings.driveFolderId && userId) {
        await saveBackupSettings(userId, {
          ...backupSettings,
          driveFolderId: folderId,
        });
      }
      const files = await listDriveBackups(token, folderId);
      setDriveFiles(files);
      setHasLoadedDriveList(true);
    } catch (err: any) {
      if (err instanceof DriveAuthError) {
        onClearDriveToken();
        setDriveFiles([]);
        setHasLoadedDriveList(false);
        setLocalError(err.message);
      } else {
        setLocalError(
          err?.message || "Impossible de récupérer la liste des sauvegardes sur Google Drive."
        );
      }
    } finally {
      setIsLoadingDriveList(false);
    }
  };

  useEffect(() => {
    if (isOpen && activeTab === "drive" && driveAccessToken && !hasLoadedDriveList) {
      loadDriveFiles(driveAccessToken);
    }
  }, [isOpen, activeTab, driveAccessToken, hasLoadedDriveList]);

  useEffect(() => {
    if (!driveAccessToken) {
      setDriveFiles([]);
      setHasLoadedDriveList(false);
    }
  }, [driveAccessToken]);

  if (!isOpen) return null;

  const updatePreference = async (patch: Partial<BackupSettings>) => {
    if (!userId) return;
    setIsSavingPref(true);
    setLocalError(null);
    try {
      await saveBackupSettings(userId, {
        ...backupSettings,
        ...patch,
      });
    } catch (err: any) {
      setLocalError(err?.message || "Impossible d'enregistrer ce paramètre.");
    } finally {
      setIsSavingPref(false);
    }
  };

  const handleConnectDriveClick = async () => {
    setIsConnectingDrive(true);
    setLocalError(null);
    setLocalSuccess(null);
    try {
      const token = await onConnectGoogleDrive();
      if (token) {
        setLocalSuccess("Google Drive connecté pour cette session.");
        await loadDriveFiles(token);
      }
    } catch (err: any) {
      if (err?.code === "auth/popup-closed-by-user") {
        setLocalError("Fenêtre de connexion Google fermée avant la fin.");
      } else {
        setLocalError(
          err?.message || "Échec de la connexion à Google Drive. Veuillez réessayer."
        );
      }
    } finally {
      setIsConnectingDrive(false);
    }
  };

  const handleBackupNowToDrive = async () => {
    if (!driveAccessToken || !userId) return;
    setIsUploadingDrive(true);
    setLocalError(null);
    setLocalSuccess(null);

    try {
      const folderId = await ensureBackupFolder(driveAccessToken, backupSettings.driveFolderId);
      const { blob, fileName, compressedBytes } = await createBackupZipBlob(backupPayload);
      const uploaded = await uploadBackupToDrive(driveAccessToken, folderId, blob, fileName);

      await saveBackupSettings(userId, {
        ...backupSettings,
        driveFolderId: folderId,
        lastDriveBackupAt: new Date().toISOString(),
        lastDriveBackupFileName: uploaded.name,
        lastDriveBackupCount: backupPayload.stats.bookmarksCount,
      });

      setDriveFiles((prev) => [uploaded, ...prev.filter((f) => f.id !== uploaded.id)]);
      setHasLoadedDriveList(true);
      const msg = `Sauvegarde « ${uploaded.name} » (${formatBytesHuman(
        compressedBytes
      )}) envoyée sur Google Drive.`;
      setLocalSuccess(msg);
      onNotify("success", msg);
    } catch (err: any) {
      if (err instanceof DriveAuthError) {
        onClearDriveToken();
        setLocalError(err.message);
      } else {
        setLocalError(err?.message || "Échec de l'envoi de la sauvegarde vers Google Drive.");
      }
    } finally {
      setIsUploadingDrive(false);
    }
  };

  const handleDownloadAndAnalyzeDriveFile = async (file: DriveBackupFile) => {
    if (!driveAccessToken) return;
    setDownloadingFileId(file.id);
    setLocalError(null);
    setLocalSuccess(null);
    try {
      const blob = await downloadDriveBackup(driveAccessToken, file.id);
      const parsed = await parseBackupFileOrBlob(blob, file.name);
      const analysis = analyzeBackupRestore(parsed, bookmarks, sectionLocks);
      setRestoreSourceLabel(`Google Drive · ${file.name}`);
      setRestoreMode("skip_duplicates");
      setRestoreAnalysis(analysis);
    } catch (err: any) {
      if (err instanceof DriveAuthError) {
        onClearDriveToken();
        setLocalError(err.message);
      } else {
        setLocalError(err?.message || "Impossible de lire cette sauvegarde Google Drive.");
      }
    } finally {
      setDownloadingFileId(null);
    }
  };

  const handleConfirmDeleteDriveFile = async () => {
    if (!driveAccessToken || !deleteCandidate) return;
    setIsDeletingDriveFile(true);
    setLocalError(null);
    try {
      await deleteDriveBackup(driveAccessToken, deleteCandidate.id);
      const deletedName = deleteCandidate.name;
      setDriveFiles((prev) => prev.filter((f) => f.id !== deleteCandidate.id));
      setDeleteCandidate(null);
      setLocalSuccess(`Fichier « ${deletedName} » supprimé de Google Drive.`);
    } catch (err: any) {
      if (err instanceof DriveAuthError) {
        onClearDriveToken();
        setDeleteCandidate(null);
        setLocalError(err.message);
      } else {
        setLocalError(err?.message || "Impossible de supprimer le fichier sur Google Drive.");
      }
    } finally {
      setIsDeletingDriveFile(false);
    }
  };

  const handleExportLocalZip = async () => {
    setIsExportingZip(true);
    setLocalError(null);
    try {
      const { blob, fileName, compressedBytes } = await createBackupZipBlob(backupPayload);
      const url = URL.createObjectURL(blob);
      const a = document.createElement("a");
      a.href = url;
      a.download = fileName;
      a.click();
      URL.revokeObjectURL(url);
      setLocalSuccess(
        `Archive ZIP téléchargée (${fileName} · ${formatBytesHuman(compressedBytes)}).`
      );
    } catch (err: any) {
      setLocalError(err?.message || "Impossible de générer l'archive ZIP.");
    } finally {
      setIsExportingZip(false);
    }
  };

  const handleExportLocalJson = () => {
    setLocalError(null);
    try {
      const { blob, fileName } = createBackupJsonBlob(backupPayload);
      const url = URL.createObjectURL(blob);
      const a = document.createElement("a");
      a.href = url;
      a.download = fileName;
      a.click();
      URL.revokeObjectURL(url);
      setLocalSuccess(`Sauvegarde JSON téléchargée (${fileName}).`);
    } catch (err: any) {
      setLocalError(err?.message || "Impossible de générer le fichier JSON.");
    }
  };

  const handleLocalFileSelected = async (file: File | undefined) => {
    if (!file) return;
    setIsParsingLocalFile(true);
    setLocalError(null);
    setLocalSuccess(null);
    try {
      const parsed = await parseBackupFileOrBlob(file, file.name);
      const analysis = analyzeBackupRestore(parsed, bookmarks, sectionLocks);
      setRestoreSourceLabel(`Fichier local · ${file.name}`);
      setRestoreMode("skip_duplicates");
      setRestoreAnalysis(analysis);
    } catch (err: any) {
      setLocalError(err?.message || "Fichier de sauvegarde illisible ou invalide.");
    } finally {
      setIsParsingLocalFile(false);
      if (fileInputRef.current) {
        fileInputRef.current.value = "";
      }
    }
  };

  const handleConfirmRestore = async () => {
    if (!restoreAnalysis || !userId) return;
    setIsRestoring(true);
    setLocalError(null);
    setRestoreProgress({ done: 0, total: 1 });
    try {
      const result = await executeBackupRestore({
        userId,
        analysis: restoreAnalysis,
        mode: restoreMode,
        onProgress: (done, total) => setRestoreProgress({ done, total: Math.max(1, total) }),
      });

      const summaryParts: string[] = [];
      if (result.created > 0) {
        summaryParts.push(`${result.created} nouveau${result.created > 1 ? "x liens ajoutés" : " lien ajouté"}`);
      }
      if (result.updated > 0) {
        summaryParts.push(`${result.updated} lien${result.updated > 1 ? "s mis à jour" : " mis à jour"}`);
      }
      if (result.locksRestored > 0) {
        summaryParts.push(
          `${result.locksRestored} verrou${result.locksRestored > 1 ? "s de section restaurés" : " de section restauré"}`
        );
      }
      const message =
        summaryParts.length > 0
          ? `Restauration terminée : ${summaryParts.join(", ")}.`
          : "Aucun changement nécessaire : tous les liens existaient déjà.";

      setRestoreAnalysis(null);
      setRestoreProgress(null);
      setLocalSuccess(message);
      onNotify("success", message);
    } catch (err: any) {
      setLocalError(
        err?.message || "Erreur lors de l'importation dans Firestore. Veuillez réessayer."
      );
    } finally {
      setIsRestoring(false);
    }
  };

  const progressPercent = restoreProgress
    ? Math.min(100, Math.round((restoreProgress.done / Math.max(1, restoreProgress.total)) * 100))
    : 0;

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-ink/45 dark:bg-black/75"
      onClick={() => {
        if (!isBusy) onClose();
      }}
    >
      <div
        className="w-full max-w-2xl max-h-[90vh] bg-panel border border-line rounded-card overflow-hidden flex flex-col"
        onClick={(e) => e.stopPropagation()}
        role="dialog"
        aria-modal="true"
        aria-labelledby="settings-modal-title"
      >
        {/* Modal Header */}
        <div className="px-5 py-4 border-b border-line flex items-center justify-between gap-3 shrink-0">
          <div className="flex items-center gap-3 min-w-0">
            <div className="w-9 h-9 rounded-ctl bg-acc text-accink flex items-center justify-center shrink-0">
              <Settings className="w-4 h-4" strokeWidth={2} />
            </div>
            <div className="min-w-0">
              <h2 id="settings-modal-title" className="text-[15px] font-bold text-ink leading-tight">
                Paramètres & Sauvegardes
              </h2>
              <p className="text-[12px] text-mut truncate">
                Google Drive automatique, compression ZIP et réimportation sans doublons
              </p>
            </div>
          </div>
          <button
            type="button"
            disabled={isBusy}
            onClick={onClose}
            className="p-1.5 text-mut hover:text-ink rounded-ctl hover:bg-hov transition-colors cursor-pointer disabled:opacity-40"
            aria-label="Fermer"
          >
            <X className="w-4 h-4" strokeWidth={1.9} />
          </button>
        </div>

        {/* Navigation Tabs */}
        <div className="px-5 pt-3 border-b border-line bg-app flex items-center gap-2 shrink-0 overflow-x-auto">
          <button
            type="button"
            onClick={() => {
              setActiveTab("drive");
              setLocalError(null);
            }}
            className={`px-3.5 py-2 text-xs font-bold rounded-t-ctl border-b-2 flex items-center gap-1.5 whitespace-nowrap shrink-0 transition-colors cursor-pointer ${
              activeTab === "drive"
                ? "border-ink text-ink bg-panel"
                : "border-transparent text-mut hover:text-ink"
            }`}
          >
            <Cloud className="w-3.5 h-3.5" strokeWidth={2} />
            <span>Google Drive & Sauvegarde</span>
          </button>

          <button
            type="button"
            onClick={() => {
              setActiveTab("local");
              setLocalError(null);
            }}
            className={`px-3.5 py-2 text-xs font-bold rounded-t-ctl border-b-2 flex items-center gap-1.5 whitespace-nowrap shrink-0 transition-colors cursor-pointer ${
              activeTab === "local"
                ? "border-ink text-ink bg-panel"
                : "border-transparent text-mut hover:text-ink"
            }`}
          >
            <HardDriveDownload className="w-3.5 h-3.5" strokeWidth={2} />
            <span>Exporter & Réimporter</span>
          </button>

          <button
            type="button"
            onClick={() => {
              setActiveTab("version");
              setLocalError(null);
            }}
            className={`px-3.5 py-2 text-xs font-bold rounded-t-ctl border-b-2 flex items-center gap-1.5 whitespace-nowrap shrink-0 transition-colors cursor-pointer ${
              activeTab === "version"
                ? "border-ink text-ink bg-panel"
                : "border-transparent text-mut hover:text-ink"
            }`}
          >
            <History className="w-3.5 h-3.5" strokeWidth={2} />
            <span>Statut de version</span>
          </button>
        </div>

        {/* Scrollable Content */}
        <div className="flex-1 overflow-y-auto p-5 space-y-4">
          {localError && (
            <div className="p-3 rounded-ctl bg-kobg border border-ko/30 text-ko text-xs flex items-start gap-2">
              <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" strokeWidth={1.9} />
              <span className="flex-1">{localError}</span>
              <button
                type="button"
                onClick={() => setLocalError(null)}
                className="text-ko/80 hover:text-ko cursor-pointer"
              >
                <X className="w-3.5 h-3.5" />
              </button>
            </div>
          )}

          {localSuccess && (
            <div className="p-3 rounded-ctl bg-okbg border border-ok/30 text-ok text-xs flex items-start gap-2">
              <Check className="w-4 h-4 shrink-0 mt-0.5" strokeWidth={2} />
              <span className="flex-1">{localSuccess}</span>
              <button
                type="button"
                onClick={() => setLocalSuccess(null)}
                className="text-ok/80 hover:text-ok cursor-pointer"
              >
                <X className="w-3.5 h-3.5" />
              </button>
            </div>
          )}

          {/* Explicit Drive File Delete Confirmation Panel */}
          {deleteCandidate && (
            <div className="p-4 rounded-card bg-kobg border border-ko/35 space-y-3">
              <div className="flex items-start gap-2.5">
                <AlertTriangle className="w-4 h-4 text-ko shrink-0 mt-0.5" strokeWidth={2} />
                <div className="space-y-1 min-w-0 flex-1">
                  <p className="text-xs font-bold text-ink">
                    Supprimer définitivement ce fichier de Google Drive ?
                  </p>
                  <p className="text-[11.5px] text-mut break-all">
                    Fichier concerné : <strong className="text-ink">{deleteCandidate.name}</strong> (
                    {formatBytesHuman(deleteCandidate.size)})
                  </p>
                </div>
              </div>
              <div className="flex items-center justify-end gap-2">
                <button
                  type="button"
                  disabled={isDeletingDriveFile}
                  onClick={() => setDeleteCandidate(null)}
                  className="px-3 py-1.5 rounded-ctl bg-panel hover:bg-hov border border-line text-xs font-semibold text-ink cursor-pointer disabled:opacity-40"
                >
                  Annuler
                </button>
                <button
                  type="button"
                  disabled={isDeletingDriveFile}
                  onClick={handleConfirmDeleteDriveFile}
                  className="px-3.5 py-1.5 rounded-ctl bg-ko text-white text-xs font-bold flex items-center gap-1.5 cursor-pointer disabled:opacity-60"
                >
                  {isDeletingDriveFile ? (
                    <Loader2 className="w-3.5 h-3.5 animate-spin" />
                  ) : (
                    <Trash2 className="w-3.5 h-3.5" strokeWidth={2} />
                  )}
                  <span>Supprimer de Drive</span>
                </button>
              </div>
            </div>
          )}

          {/* Shared Restore Analysis & Confirmation Panel */}
          {restoreAnalysis && (
            <div className="p-4 rounded-card bg-app border border-line space-y-3.5">
              <div className="flex items-start justify-between gap-3">
                <div className="space-y-0.5 min-w-0">
                  <div className="flex items-center gap-1.5 text-xs font-bold text-ink">
                    <RotateCcw className="w-3.5 h-3.5" strokeWidth={2} />
                    <span>Confirmer la restauration de la bibliothèque</span>
                  </div>
                  <p className="text-[11.5px] text-mut truncate">
                    Source : <strong className="text-ink">{restoreSourceLabel}</strong>
                    {restoreAnalysis.exportedAt
                      ? ` · Exportée le ${formatDisplayDate(restoreAnalysis.exportedAt)}`
                      : ""}
                  </p>
                </div>
                <button
                  type="button"
                  disabled={isRestoring}
                  onClick={() => setRestoreAnalysis(null)}
                  className="p-1 text-mut hover:text-ink cursor-pointer disabled:opacity-40"
                  aria-label="Fermer l'aperçu de restauration"
                >
                  <X className="w-3.5 h-3.5" />
                </button>
              </div>

              {/* Analysis Summary Grid */}
              <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
                <div className="p-2.5 rounded-ctl bg-panel border border-line">
                  <div className="text-[10.5px] text-mut font-semibold">Dans l&apos;archive</div>
                  <div className="text-base font-extrabold text-ink tabular-nums">
                    {restoreAnalysis.totalInArchive}
                  </div>
                </div>
                <div className="p-2.5 rounded-ctl bg-panel border border-line">
                  <div className="text-[10.5px] text-mut font-semibold">Nouveaux liens</div>
                  <div className="text-base font-extrabold text-ok tabular-nums">
                    +{restoreAnalysis.newBookmarks.length}
                  </div>
                </div>
                <div className="p-2.5 rounded-ctl bg-panel border border-line">
                  <div className="text-[10.5px] text-mut font-semibold">Déjà présents</div>
                  <div className="text-base font-extrabold text-ink tabular-nums">
                    {restoreAnalysis.duplicateMatches.length}
                  </div>
                </div>
                <div className="p-2.5 rounded-ctl bg-panel border border-line">
                  <div className="text-[10.5px] text-mut font-semibold">Verrous sections</div>
                  <div className="text-base font-extrabold text-ink tabular-nums">
                    +{restoreAnalysis.newLocks.length}
                  </div>
                </div>
              </div>

              {/* Conflict Strategy Selector */}
              {restoreAnalysis.duplicateMatches.length > 0 && (
                <div className="space-y-1.5">
                  <div className="text-[11px] font-bold text-ink">
                    Gestion des {restoreAnalysis.duplicateMatches.length} lien
                    {restoreAnalysis.duplicateMatches.length > 1 ? "s déjà existants" : " déjà existant"} :
                  </div>
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                    <button
                      type="button"
                      disabled={isRestoring}
                      onClick={() => setRestoreMode("skip_duplicates")}
                      className={`p-2.5 rounded-ctl border text-left transition-colors cursor-pointer ${
                        restoreMode === "skip_duplicates"
                          ? "bg-panel border-ink"
                          : "bg-panel/60 border-line hover:bg-hov"
                      }`}
                    >
                      <div className="text-xs font-bold text-ink">
                        Ignorer les doublons (recommandé)
                      </div>
                      <div className="text-[11px] text-mut mt-0.5">
                        Ajoute uniquement les {restoreAnalysis.newBookmarks.length} nouveaux liens.
                      </div>
                    </button>
                    <button
                      type="button"
                      disabled={isRestoring}
                      onClick={() => setRestoreMode("update_existing")}
                      className={`p-2.5 rounded-ctl border text-left transition-colors cursor-pointer ${
                        restoreMode === "update_existing"
                          ? "bg-panel border-ink"
                          : "bg-panel/60 border-line hover:bg-hov"
                      }`}
                    >
                      <div className="text-xs font-bold text-ink">
                        Mettre à jour les existants
                      </div>
                      <div className="text-[11px] text-mut mt-0.5">
                        Écrase titres, dossiers, tags et notes des doublons.
                      </div>
                    </button>
                  </div>
                </div>
              )}

              {restoreProgress && (
                <div className="space-y-1">
                  <div className="flex items-center justify-between text-[11px] font-semibold text-mut tabular-nums">
                    <span>Importation vers Cloud Firestore...</span>
                    <span>
                      {restoreProgress.done} / {restoreProgress.total} ({progressPercent}%)
                    </span>
                  </div>
                  <div className="h-1.5 w-full rounded-full bg-wbg overflow-hidden">
                    <div
                      className="h-full bg-acc transition-all duration-150"
                      style={{ width: `${progressPercent}%` }}
                    />
                  </div>
                </div>
              )}

              <div className="flex items-center justify-end gap-2 pt-1">
                <button
                  type="button"
                  disabled={isRestoring}
                  onClick={() => setRestoreAnalysis(null)}
                  className="px-3.5 py-2 rounded-ctl bg-panel hover:bg-hov border border-line text-xs font-semibold text-ink cursor-pointer disabled:opacity-40"
                >
                  Annuler
                </button>
                <button
                  type="button"
                  disabled={
                    isRestoring ||
                    (restoreAnalysis.newBookmarks.length === 0 &&
                      restoreAnalysis.newLocks.length === 0 &&
                      (restoreMode === "skip_duplicates" ||
                        restoreAnalysis.duplicateMatches.length === 0))
                  }
                  onClick={handleConfirmRestore}
                  className="px-4 py-2 rounded-ctl bg-acc text-accink text-xs font-bold flex items-center gap-1.5 cursor-pointer disabled:opacity-45"
                >
                  {isRestoring ? (
                    <Loader2 className="w-3.5 h-3.5 animate-spin" />
                  ) : (
                    <Check className="w-3.5 h-3.5" strokeWidth={2.2} />
                  )}
                  <span>
                    {isRestoring ? "Restauration..." : "Confirmer l'importation"}
                  </span>
                </button>
              </div>
            </div>
          )}

          {/* TAB 1: GOOGLE DRIVE & AUTO BACKUP */}
          {activeTab === "drive" && (
            <div className="space-y-4">
              {/* Drive Account Connection Card */}
              <div className="p-4 rounded-card bg-app border border-line space-y-3">
                <div className="flex flex-wrap items-center justify-between gap-3">
                  <div className="space-y-0.5 min-w-0">
                    <div className="text-xs font-bold text-ink flex items-center gap-1.5">
                      <Cloud className="w-4 h-4" strokeWidth={1.9} />
                      <span>Connexion Google Drive</span>
                      {driveAccessToken && (
                        <span className="px-1.5 py-0.5 rounded-[4px] bg-okbg text-ok text-[10px] font-bold">
                          Connecté
                        </span>
                      )}
                    </div>
                    <p className="text-[11.5px] text-mut">
                      Les archives sont enregistrées dans votre dossier Drive «{" "}
                      <span className="text-ink font-medium">{DRIVE_BACKUP_FOLDER_NAME}</span> ».
                    </p>
                  </div>

                  {driveAccessToken ? (
                    <div className="flex items-center gap-2">
                      <button
                        type="button"
                        disabled={isUploadingDrive}
                        onClick={handleBackupNowToDrive}
                        className="px-3.5 py-2 rounded-ctl bg-acc text-accink text-xs font-bold flex items-center gap-1.5 hover:opacity-90 transition-opacity cursor-pointer disabled:opacity-50"
                      >
                        {isUploadingDrive ? (
                          <Loader2 className="w-3.5 h-3.5 animate-spin" />
                        ) : (
                          <Cloud className="w-3.5 h-3.5" strokeWidth={2} />
                        )}
                        <span>
                          {isUploadingDrive ? "Envoi..." : "Sauvegarder sur Drive"}
                        </span>
                      </button>

                      <button
                        type="button"
                        disabled={isBusy}
                        onClick={onClearDriveToken}
                        title="Déconnecter la session Google Drive"
                        className="p-2 rounded-ctl bg-panel hover:bg-hov border border-line text-mut hover:text-ink cursor-pointer disabled:opacity-40"
                        aria-label="Déconnecter Google Drive"
                      >
                        <LogOut className="w-3.5 h-3.5" strokeWidth={1.9} />
                      </button>
                    </div>
                  ) : (
                    /* Official Google Sign-In/Authorize button styling */
                    <button
                      type="button"
                      disabled={isConnectingDrive}
                      onClick={handleConnectDriveClick}
                      className="inline-flex items-center gap-2.5 px-4 py-2 rounded-[4px] bg-white text-[#1f1f1f] border border-[#747775] hover:bg-[#f8f9fa] text-[13px] font-medium shadow-xs transition-colors cursor-pointer disabled:opacity-60"
                    >
                      {isConnectingDrive ? (
                        <Loader2 className="w-4 h-4 animate-spin text-[#1f1f1f]" />
                      ) : (
                        <svg className="w-4 h-4 shrink-0" viewBox="0 0 24 24" aria-hidden="true">
                          <path
                            fill="#4285F4"
                            d="M23.745 12.27c0-.7-.06-1.4-.19-2.07H12v4.51h6.6c-.29 1.52-1.14 2.82-2.4 3.68v3.05h3.88c2.27-2.09 3.665-5.17 3.665-9.17Z"
                          />
                          <path
                            fill="#34A853"
                            d="M12 24c3.3 0 6.08-1.09 8.1-2.96l-3.88-3.05c-1.1.74-2.51 1.18-4.22 1.18-3.24 0-5.99-2.19-6.97-5.14H1.02v3.14C3.05 21.2 7.21 24 12 24Z"
                          />
                          <path
                            fill="#FBBC05"
                            d="M5.03 14.03A7.2 7.2 0 0 1 4.65 12c0-.7.13-1.39.38-2.03V6.83H1.02A11.98 11.98 0 0 0 0 12c0 1.93.46 3.76 1.02 5.17l4.01-3.14Z"
                          />
                          <path
                            fill="#EA4335"
                            d="M12 4.75c1.8 0 3.41.62 4.68 1.84l3.51-3.51C18.07 1.19 15.3 0 12 0 7.21 0 3.05 2.8 1.02 6.83l4.01 3.14C6.01 6.94 8.76 4.75 12 4.75Z"
                          />
                        </svg>
                      )}
                      <span>Connecter Google Drive</span>
                    </button>
                  )}
                </div>

                {backupSettings.lastDriveBackupAt && (
                  <div className="pt-2.5 border-t border-line flex flex-wrap items-center justify-between gap-2 text-[11px] text-mut">
                    <span className="flex items-center gap-1.5">
                      <Clock className="w-3.5 h-3.5" strokeWidth={1.9} />
                      <span>
                        Dernière sauvegarde :{" "}
                        <strong className="text-ink">
                          {formatDisplayDate(backupSettings.lastDriveBackupAt)}
                        </strong>
                      </span>
                    </span>
                    <span className="tabular-nums">
                      {backupSettings.lastDriveBackupFileName}
                      {typeof backupSettings.lastDriveBackupCount === "number"
                        ? ` · ${backupSettings.lastDriveBackupCount} liens`
                        : ""}
                    </span>
                  </div>
                )}
              </div>

              {/* Midnight Auto-Backup & Compression Options */}
              <div className="p-4 rounded-card bg-app border border-line space-y-3">
                <div className="flex items-center justify-between gap-2">
                  <div className="text-xs font-bold text-ink">
                    Planification & poids des sauvegardes
                  </div>
                  <div className="text-[11px] text-mut tabular-nums">
                    {backupPayload.stats.bookmarksCount} liens · ZIP estimé :{" "}
                    <strong className="text-ink">
                      {estimatedZipBytes !== null
                        ? formatBytesHuman(estimatedZipBytes)
                        : "..."}
                    </strong>{" "}
                    <span className="opacity-75">
                      (brut {formatBytesHuman(estimatedRawJsonBytes)})
                    </span>
                  </div>
                </div>

                <label className="flex items-start justify-between gap-3 p-2.5 rounded-ctl bg-panel border border-line cursor-pointer">
                  <div className="space-y-0.5">
                    <div className="text-xs font-semibold text-ink flex items-center gap-1.5">
                      <Clock className="w-3.5 h-3.5 text-mut" strokeWidth={1.9} />
                      <span>Sauvegarde automatique chaque soir à minuit (00:00)</span>
                    </div>
                    <p className="text-[11px] text-mut">
                      Envoie automatiquement une archive ZIP sur Google Drive à minuit si l&apos;application est ouverte, ou propose un rattrapage dès l&apos;ouverture suivante.
                    </p>
                  </div>
                  <input
                    type="checkbox"
                    disabled={isSavingPref}
                    checked={backupSettings.autoDriveBackupEnabled}
                    onChange={(e) =>
                      updatePreference({ autoDriveBackupEnabled: e.target.checked })
                    }
                    className="mt-1 w-4 h-4 accent-ink cursor-pointer shrink-0"
                  />
                </label>

                <label className="flex items-start justify-between gap-3 p-2.5 rounded-ctl bg-panel border border-line cursor-pointer">
                  <div className="space-y-0.5">
                    <div className="text-xs font-semibold text-ink flex items-center gap-1.5">
                      <Sparkles className="w-3.5 h-3.5 text-mut" strokeWidth={1.9} />
                      <span>Exclure les vecteurs IA (embeddings) pour alléger (~95% plus léger)</span>
                    </div>
                    <p className="text-[11px] text-mut">
                      Recommandé : conserve tous les liens, résumés, tags et dossiers tout en réduisant fortement la taille du fichier.
                    </p>
                  </div>
                  <input
                    type="checkbox"
                    disabled={isSavingPref}
                    checked={backupSettings.excludeEmbeddings}
                    onChange={(e) => updatePreference({ excludeEmbeddings: e.target.checked })}
                    className="mt-1 w-4 h-4 accent-ink cursor-pointer shrink-0"
                  />
                </label>

                <label className="flex items-start justify-between gap-3 p-2.5 rounded-ctl bg-panel border border-line cursor-pointer">
                  <div className="space-y-0.5">
                    <div className="text-xs font-semibold text-ink flex items-center gap-1.5">
                      <Shield className="w-3.5 h-3.5 text-mut" strokeWidth={1.9} />
                      <span>Inclure les sections protégées par mot de passe</span>
                    </div>
                    <p className="text-[11px] text-mut">
                      Sauvegarde également les liens des dossiers verrouillés et leurs empreintes de verrouillage.
                    </p>
                  </div>
                  <input
                    type="checkbox"
                    disabled={isSavingPref}
                    checked={backupSettings.includeProtectedSections}
                    onChange={(e) =>
                      updatePreference({ includeProtectedSections: e.target.checked })
                    }
                    className="mt-1 w-4 h-4 accent-ink cursor-pointer shrink-0"
                  />
                </label>
              </div>

              {/* Google Drive Backups List */}
              {driveAccessToken && (
                <div className="p-4 rounded-card bg-app border border-line space-y-3">
                  <div className="flex items-center justify-between gap-2">
                    <div className="text-xs font-bold text-ink flex items-center gap-1.5">
                      <FolderOpen className="w-3.5 h-3.5" strokeWidth={1.9} />
                      <span>Sauvegardes enregistrées sur Google Drive</span>
                    </div>
                    <button
                      type="button"
                      disabled={isLoadingDriveList}
                      onClick={() => loadDriveFiles(driveAccessToken)}
                      className="px-2.5 py-1 rounded-ctl bg-panel hover:bg-hov border border-line text-[11px] font-semibold text-ink flex items-center gap-1 cursor-pointer disabled:opacity-50"
                    >
                      <RefreshCw
                        className={`w-3 h-3 ${isLoadingDriveList ? "animate-spin" : ""}`}
                        strokeWidth={2}
                      />
                      <span>Actualiser</span>
                    </button>
                  </div>

                  {isLoadingDriveList && driveFiles.length === 0 ? (
                    <div className="py-6 flex items-center justify-center gap-2 text-xs text-mut">
                      <Loader2 className="w-4 h-4 animate-spin" />
                      <span>Chargement des sauvegardes Drive...</span>
                    </div>
                  ) : driveFiles.length === 0 ? (
                    <p className="py-4 text-center text-xs text-mut">
                      Aucune archive trouvée dans ce dossier Google Drive pour le moment.
                    </p>
                  ) : (
                    <div className="space-y-1.5 max-h-56 overflow-y-auto pr-1">
                      {driveFiles.map((file) => (
                        <div
                          key={file.id}
                          className="p-2.5 rounded-ctl bg-panel border border-line flex items-center justify-between gap-3"
                        >
                          <div className="flex items-center gap-2.5 min-w-0 flex-1">
                            {file.name.toLowerCase().endsWith(".zip") ? (
                              <FileArchive className="w-4 h-4 text-mut shrink-0" strokeWidth={1.9} />
                            ) : (
                              <FileJson className="w-4 h-4 text-mut shrink-0" strokeWidth={1.9} />
                            )}
                            <div className="min-w-0">
                              <p className="text-xs font-semibold text-ink truncate">{file.name}</p>
                              <p className="text-[11px] text-mut tabular-nums">
                                {formatDisplayDate(file.createdTime)} · {formatBytesHuman(file.size)}
                              </p>
                            </div>
                          </div>

                          <div className="flex items-center gap-1.5 shrink-0">
                            <button
                              type="button"
                              disabled={isBusy}
                              onClick={() => handleDownloadAndAnalyzeDriveFile(file)}
                              className="px-2.5 py-1.5 rounded-ctl bg-wbg hover:bg-acc text-ink hover:text-accink border border-line text-[11px] font-bold flex items-center gap-1 transition-colors cursor-pointer disabled:opacity-45"
                            >
                              {downloadingFileId === file.id ? (
                                <Loader2 className="w-3 h-3 animate-spin" />
                              ) : (
                                <RotateCcw className="w-3 h-3" strokeWidth={2} />
                              )}
                              <span>Restaurer</span>
                            </button>

                            <button
                              type="button"
                              disabled={isBusy}
                              onClick={() => setDeleteCandidate(file)}
                              title={`Supprimer ${file.name} de Google Drive`}
                              aria-label={`Supprimer ${file.name}`}
                              className="p-1.5 rounded-ctl bg-panel hover:bg-kobg text-mut hover:text-ko border border-line transition-colors cursor-pointer disabled:opacity-45"
                            >
                              <Trash2 className="w-3.5 h-3.5" strokeWidth={1.9} />
                            </button>
                          </div>
                        </div>
                      ))}
                    </div>
                  )}
                </div>
              )}
            </div>
          )}

          {/* TAB 2: LOCAL EXPORT & REIMPORT */}
          {activeTab === "local" && (
            <div className="space-y-4">
              {/* Local Export */}
              <div className="p-4 rounded-card bg-app border border-line space-y-3">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div>
                    <div className="text-xs font-bold text-ink">
                      Exporter une copie sur cet appareil
                    </div>
                    <p className="text-[11.5px] text-mut">
                      {backupPayload.stats.bookmarksCount} liens inclus · Archive ZIP compressée recommandée pour les grandes bibliothèques.
                    </p>
                  </div>
                  <div className="text-[11px] text-mut tabular-nums">
                    ZIP :{" "}
                    <strong className="text-ink">
                      {estimatedZipBytes !== null
                        ? formatBytesHuman(estimatedZipBytes)
                        : "..."}
                    </strong>{" "}
                    · JSON : {formatBytesHuman(estimatedRawJsonBytes)}
                  </div>
                </div>

                <div className="flex flex-wrap items-center gap-2">
                  <button
                    type="button"
                    disabled={isExportingZip || backupPayload.stats.bookmarksCount === 0}
                    onClick={handleExportLocalZip}
                    className="px-4 py-2 rounded-ctl bg-acc text-accink text-xs font-bold flex items-center gap-1.5 hover:opacity-90 transition-opacity cursor-pointer disabled:opacity-45"
                  >
                    {isExportingZip ? (
                      <Loader2 className="w-3.5 h-3.5 animate-spin" />
                    ) : (
                      <FileArchive className="w-3.5 h-3.5" strokeWidth={2} />
                    )}
                    <span>Télécharger .zip (léger)</span>
                  </button>

                  <button
                    type="button"
                    disabled={backupPayload.stats.bookmarksCount === 0}
                    onClick={handleExportLocalJson}
                    className="px-3.5 py-2 rounded-ctl bg-panel hover:bg-hov border border-line text-ink text-xs font-semibold flex items-center gap-1.5 transition-colors cursor-pointer disabled:opacity-45"
                  >
                    <FileJson className="w-3.5 h-3.5" strokeWidth={1.9} />
                    <span>Télécharger .json</span>
                  </button>
                </div>
              </div>

              {/* Local Re-import */}
              <div className="p-4 rounded-card bg-app border border-line space-y-3">
                <div>
                  <div className="text-xs font-bold text-ink">
                    Réimporter une sauvegarde (.zip ou .json)
                  </div>
                  <p className="text-[11.5px] text-mut">
                    Compatible avec les archives compressées Google Drive ainsi que les anciens exports JSON. Un aperçu des doublons s&apos;affichera avant toute modification.
                  </p>
                </div>

                <input
                  ref={fileInputRef}
                  type="file"
                  accept=".zip,.json,application/zip,application/json"
                  onChange={(e) => handleLocalFileSelected(e.target.files?.[0])}
                  className="hidden"
                />

                <button
                  type="button"
                  disabled={isBusy}
                  onClick={() => fileInputRef.current?.click()}
                  onDragOver={(e) => {
                    e.preventDefault();
                    e.dataTransfer.dropEffect = "copy";
                  }}
                  onDrop={(e) => {
                    e.preventDefault();
                    const file = e.dataTransfer.files?.[0];
                    handleLocalFileSelected(file);
                  }}
                  className="w-full py-6 px-4 rounded-card border border-dashed border-line bg-panel hover:bg-hov transition-colors flex flex-col items-center justify-center gap-2 text-center cursor-pointer disabled:opacity-50"
                >
                  {isParsingLocalFile ? (
                    <Loader2 className="w-5 h-5 animate-spin text-ink" />
                  ) : (
                    <Upload className="w-5 h-5 text-mut" strokeWidth={1.9} />
                  )}
                  <div className="text-xs font-bold text-ink">
                    {isParsingLocalFile
                      ? "Analyse du fichier en cours..."
                      : "Cliquez ou déposez un fichier .zip ou .json ici"}
                  </div>
                  <div className="text-[11px] text-mut">
                    Vérification automatique des URLs en double avant écriture
                  </div>
                </button>
              </div>
            </div>
          )}
          {/* TAB 3: VERSION STATUS & CHANGELOG */}
          {activeTab === "version" && (
            <div className="space-y-4">
              {/* Current Version Status Card */}
              <div className="p-4 rounded-card bg-app border border-line flex flex-wrap items-center justify-between gap-3">
                <div className="space-y-1 min-w-0">
                  <div className="flex items-center gap-2 flex-wrap">
                    <span className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-[5px] bg-acc text-accink text-xs font-extrabold tabular-nums">
                      <Tag className="w-3 h-3" strokeWidth={2.2} />
                      <span>v{APP_VERSION}</span>
                    </span>
                    <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-[5px] bg-okbg border border-ok/30 text-ok text-[11px] font-bold">
                      <CheckCircle2 className="w-3 h-3" strokeWidth={2.2} />
                      <span>Version active</span>
                    </span>
                  </div>
                  <p className="text-[11.5px] text-mut">
                    Base de suivi initialisée en version <strong className="text-ink">{APP_VERSION}</strong> · Toutes les prochaines évolutions de l&apos;application seront journalisées ci-dessous.
                  </p>
                </div>

                <div className="text-right text-[11px] text-mut tabular-nums shrink-0">
                  <div>
                    <strong className="text-ink">{APP_RELEASES.length}</strong>{" "}
                    {APP_RELEASES.length > 1 ? "versions publiées" : "version publiée"}
                  </div>
                  <div>
                    <strong className="text-ink">{bookmarks.length}</strong>{" "}
                    {bookmarks.length > 1 ? "liens enregistrés" : "lien enregistré"}
                  </div>
                </div>
              </div>

              {/* Release History Timeline */}
              <div className="space-y-3">
                <div className="text-[11px] font-bold text-mut uppercase tracking-[0.06em] flex items-center gap-1.5">
                  <History className="w-3.5 h-3.5" strokeWidth={1.9} />
                  <span>Historique des changements</span>
                </div>

                {APP_RELEASES.map((release) => (
                  <div
                    key={release.version}
                    className="p-4 rounded-card bg-app border border-line space-y-3"
                  >
                    <div className="flex flex-wrap items-start justify-between gap-2 pb-2.5 border-b border-line">
                      <div className="space-y-0.5 min-w-0">
                        <div className="flex items-center gap-2 flex-wrap">
                          <span className="text-sm font-extrabold text-ink tabular-nums">
                            v{release.version}
                          </span>
                          <span className="text-xs font-bold text-ink">· {release.title}</span>
                          {release.status === "current" && (
                            <span className="px-1.5 py-0.5 rounded-[4px] bg-okbg text-ok border border-ok/30 text-[10px] font-bold">
                              Actuelle
                            </span>
                          )}
                        </div>
                        <p className="text-[11.5px] text-mut leading-relaxed">{release.summary}</p>
                      </div>
                      <span className="text-[11px] text-mut tabular-nums shrink-0 flex items-center gap-1">
                        <Clock className="w-3 h-3" strokeWidth={1.9} />
                        <span>{formatReleaseDate(release.date)}</span>
                      </span>
                    </div>

                    <ul className="space-y-2">
                      {release.changes.map((change, idx) => {
                        const meta = CHANGE_TYPE_META[change.type];
                        return (
                          <li
                            key={`${release.version}-${idx}`}
                            className="flex items-start gap-2.5 text-xs text-ink leading-relaxed"
                          >
                            <span
                              className={`mt-0.5 px-1.5 py-0.5 rounded-[4px] border text-[10px] font-bold shrink-0 ${meta.badgeClass}`}
                            >
                              {meta.label}
                            </span>
                            <span className="flex-1 min-w-0">{change.label}</span>
                          </li>
                        );
                      })}
                    </ul>
                  </div>
                ))}
              </div>
            </div>
          )}
        </div>

        {/* Footer */}
        <div className="px-5 py-3 border-t border-line bg-app flex items-center justify-between gap-3 shrink-0">
          <div className="flex items-center gap-2 min-w-0 text-[11px] text-mut">
            <span className="truncate">
              Compte : <strong className="text-ink">{userEmail || "Session démo"}</strong>
            </span>
            <span className="text-line shrink-0">·</span>
            <span className="font-semibold text-ink tabular-nums shrink-0">v{APP_VERSION}</span>
          </div>
          <button
            type="button"
            disabled={isBusy}
            onClick={onClose}
            className="px-3.5 py-1.5 rounded-ctl bg-panel hover:bg-hov border border-line text-xs font-semibold text-ink cursor-pointer disabled:opacity-40"
          >
            Fermer
          </button>
        </div>
      </div>
    </div>
  );
}
