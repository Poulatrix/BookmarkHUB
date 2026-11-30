import JSZip from "jszip";
import {
  collection,
  doc,
  onSnapshot,
  setDoc,
  serverTimestamp,
  writeBatch,
} from "firebase/firestore";
import { db, handleFirestoreError, OperationType } from "./firebase";
import { Bookmark, SectionLock } from "../types";
import { BOOKMARK_LIMITS, normalizeTagList } from "./bookmarkService";
import { getSectionLockDocId } from "./sectionLockService";
import { findDuplicateBookmark, normalizeBookmarkUrl } from "./urlUtils";
import { isPathProtected, normalizeSectionPath } from "./sectionUtils";

export interface BackupSettings {
  autoDriveBackupEnabled: boolean;
  excludeEmbeddings: boolean;
  includeProtectedSections: boolean;
  driveFolderId?: string;
  lastDriveBackupAt?: string;
  lastDriveBackupFileName?: string;
  lastDriveBackupCount?: number;
}

export const DEFAULT_BACKUP_SETTINGS: BackupSettings = {
  autoDriveBackupEnabled: false,
  excludeEmbeddings: true,
  includeProtectedSections: true,
};

export interface BackupBookmarkRecord {
  url: string;
  title: string;
  description: string;
  summary: string;
  imageUrl: string;
  categoryName: string;
  tags: string[];
  embedding?: number[];
  source: string;
  favorite: boolean;
  notes: string;
  createdAtIso?: string;
}

export interface BackupSectionLockRecord {
  sectionName: string;
  salt: string;
  passwordHash: string;
}

export interface BackupArchivePayload {
  manifestVersion: number;
  appName: string;
  exportedAt: string;
  userEmail: string;
  embeddingsIncluded: boolean;
  protectedSectionsIncluded: boolean;
  stats: {
    bookmarksCount: number;
    sectionLocksCount: number;
  };
  bookmarks: BackupBookmarkRecord[];
  sectionLocks: BackupSectionLockRecord[];
}

export interface RestoreDuplicateMatch {
  incoming: BackupBookmarkRecord;
  existing: Bookmark;
}

export interface RestoreAnalysis {
  exportedAt?: string;
  embeddingsIncluded: boolean;
  totalInArchive: number;
  newBookmarks: BackupBookmarkRecord[];
  duplicateMatches: RestoreDuplicateMatch[];
  locksInArchive: BackupSectionLockRecord[];
  newLocks: BackupSectionLockRecord[];
}

export type RestoreConflictMode = "skip_duplicates" | "update_existing";

export function subscribeToBackupSettings(
  userId: string,
  onData: (settings: BackupSettings) => void,
  onError?: (err: unknown) => void
) {
  const path = `users/${userId}/backupSettings/default`;
  const ref = doc(db, "users", userId, "backupSettings", "default");

  return onSnapshot(
    ref,
    (snap) => {
      if (!snap.exists()) {
        onData({ ...DEFAULT_BACKUP_SETTINGS });
        return;
      }
      const data = snap.data();
      onData({
        autoDriveBackupEnabled: Boolean(data.autoDriveBackupEnabled),
        excludeEmbeddings:
          typeof data.excludeEmbeddings === "boolean" ? data.excludeEmbeddings : true,
        includeProtectedSections:
          typeof data.includeProtectedSections === "boolean"
            ? data.includeProtectedSections
            : true,
        driveFolderId: typeof data.driveFolderId === "string" ? data.driveFolderId : undefined,
        lastDriveBackupAt:
          typeof data.lastDriveBackupAt === "string" ? data.lastDriveBackupAt : undefined,
        lastDriveBackupFileName:
          typeof data.lastDriveBackupFileName === "string"
            ? data.lastDriveBackupFileName
            : undefined,
        lastDriveBackupCount:
          typeof data.lastDriveBackupCount === "number" ? data.lastDriveBackupCount : undefined,
      });
    },
    (err) => {
      if (onError) onError(err);
      else handleFirestoreError(err, OperationType.GET, path);
    }
  );
}

export async function saveBackupSettings(
  userId: string,
  nextSettings: BackupSettings
): Promise<void> {
  const path = `users/${userId}/backupSettings/default`;
  const ref = doc(db, "users", userId, "backupSettings", "default");

  const payload: Record<string, unknown> = {
    autoDriveBackupEnabled: Boolean(nextSettings.autoDriveBackupEnabled),
    excludeEmbeddings: Boolean(nextSettings.excludeEmbeddings),
    includeProtectedSections: Boolean(nextSettings.includeProtectedSections),
    updatedAt: serverTimestamp(),
  };

  if (nextSettings.driveFolderId) {
    payload.driveFolderId = nextSettings.driveFolderId.slice(0, 256);
  }
  if (nextSettings.lastDriveBackupAt) {
    payload.lastDriveBackupAt = nextSettings.lastDriveBackupAt.slice(0, 64);
  }
  if (nextSettings.lastDriveBackupFileName) {
    payload.lastDriveBackupFileName = nextSettings.lastDriveBackupFileName.slice(0, 256);
  }
  if (typeof nextSettings.lastDriveBackupCount === "number" && Number.isFinite(nextSettings.lastDriveBackupCount)) {
    payload.lastDriveBackupCount = Math.max(0, Math.min(1000000, Math.round(nextSettings.lastDriveBackupCount)));
  }

  try {
    await setDoc(ref, payload, { merge: true });
  } catch (err) {
    handleFirestoreError(err, OperationType.WRITE, path);
  }
}

function createdAtToIso(createdAt: any): string | undefined {
  try {
    if (!createdAt) return undefined;
    if (typeof createdAt?.toDate === "function") {
      return createdAt.toDate().toISOString();
    }
    if (typeof createdAt?.seconds === "number") {
      return new Date(createdAt.seconds * 1000).toISOString();
    }
    if (typeof createdAt === "string") {
      const d = new Date(createdAt);
      return Number.isNaN(d.getTime()) ? undefined : d.toISOString();
    }
    return undefined;
  } catch {
    return undefined;
  }
}

export function buildBackupPayload({
  bookmarks,
  sectionLocks,
  protectedSectionNames,
  userEmail,
  excludeEmbeddings,
  includeProtectedSections,
}: {
  bookmarks: Bookmark[];
  sectionLocks: SectionLock[];
  protectedSectionNames: Set<string>;
  userEmail: string;
  excludeEmbeddings: boolean;
  includeProtectedSections: boolean;
}): BackupArchivePayload {
  const filteredBookmarks = includeProtectedSections
    ? bookmarks
    : bookmarks.filter((b) => !isPathProtected(b.categoryName, protectedSectionNames));

  const exportedBookmarks: BackupBookmarkRecord[] = filteredBookmarks.map((b) => {
    const record: BackupBookmarkRecord = {
      url: String(b.url || "").trim(),
      title: String(b.title || "Sans titre"),
      description: String(b.description || ""),
      summary: String(b.summary || ""),
      imageUrl: String(b.imageUrl || ""),
      categoryName: normalizeSectionPath(b.categoryName || "Général") || "Général",
      tags: Array.isArray(b.tags) ? b.tags : [],
      source: String(b.source || "web"),
      favorite: Boolean(b.favorite),
      notes: String(b.notes || ""),
      createdAtIso: createdAtToIso(b.createdAt),
    };
    if (!excludeEmbeddings && Array.isArray(b.embedding) && b.embedding.length > 0) {
      record.embedding = b.embedding;
    }
    return record;
  });

  const exportedLocks: BackupSectionLockRecord[] = includeProtectedSections
    ? sectionLocks.map((lock) => ({
        sectionName: lock.sectionName,
        salt: lock.salt,
        passwordHash: lock.passwordHash,
      }))
    : [];

  return {
    manifestVersion: 1,
    appName: "Bookmark Manager IA",
    exportedAt: new Date().toISOString(),
    userEmail,
    embeddingsIncluded: !excludeEmbeddings,
    protectedSectionsIncluded: includeProtectedSections,
    stats: {
      bookmarksCount: exportedBookmarks.length,
      sectionLocksCount: exportedLocks.length,
    },
    bookmarks: exportedBookmarks,
    sectionLocks: exportedLocks,
  };
}

export function formatBytesHuman(bytes: number): string {
  if (!Number.isFinite(bytes) || bytes <= 0) return "0 Ko";
  if (bytes < 1024) return `${bytes} o`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} Ko`;
  return `${(bytes / (1024 * 1024)).toFixed(2)} Mo`;
}

export function estimateBackupJsonSize(payload: BackupArchivePayload): number {
  return new Blob([JSON.stringify(payload)]).size;
}

export function buildBackupFileTimestamp(): string {
  const now = new Date();
  const pad = (n: number) => String(n).padStart(2, "0");
  return `${now.getFullYear()}-${pad(now.getMonth() + 1)}-${pad(now.getDate())}_${pad(
    now.getHours()
  )}-${pad(now.getMinutes())}`;
}

export async function createBackupZipBlob(payload: BackupArchivePayload): Promise<{
  blob: Blob;
  fileName: string;
  rawBytes: number;
  compressedBytes: number;
}> {
  const jsonString = JSON.stringify(payload, null, 2);
  const rawBytes = new Blob([jsonString]).size;
  const stamp = buildBackupFileTimestamp();
  const innerName = `bookmarks-backup-${stamp}.json`;
  const zipName = `bookmarks-backup-${stamp}.zip`;

  const zip = new JSZip();
  zip.file(innerName, jsonString);

  const blob = await zip.generateAsync({
    type: "blob",
    compression: "DEFLATE",
    compressionOptions: { level: 9 },
  });

  return {
    blob,
    fileName: zipName,
    rawBytes,
    compressedBytes: blob.size,
  };
}

export function createBackupJsonBlob(payload: BackupArchivePayload): {
  blob: Blob;
  fileName: string;
} {
  const stamp = buildBackupFileTimestamp();
  const blob = new Blob([JSON.stringify(payload, null, 2)], {
    type: "application/json;charset=utf-8",
  });
  return {
    blob,
    fileName: `bookmarks-backup-${stamp}.json`,
  };
}

export async function parseBackupFileOrBlob(
  fileOrBlob: File | Blob,
  fileNameHint = ""
): Promise<{
  exportedAt?: string;
  embeddingsIncluded: boolean;
  bookmarks: BackupBookmarkRecord[];
  sectionLocks: BackupSectionLockRecord[];
}> {
  const name = (fileOrBlob instanceof File ? fileOrBlob.name : fileNameHint).toLowerCase();
  const buffer = await fileOrBlob.arrayBuffer();
  const bytes = new Uint8Array(buffer);
  const looksLikeZip =
    name.endsWith(".zip") ||
    fileOrBlob.type === "application/zip" ||
    fileOrBlob.type === "application/x-zip-compressed" ||
    (bytes.length >= 2 && bytes[0] === 0x50 && bytes[1] === 0x4b);

  let jsonText = "";

  if (looksLikeZip) {
    const zip = await JSZip.loadAsync(buffer);
    const jsonEntryName = Object.keys(zip.files).find(
      (k) => !zip.files[k].dir && k.toLowerCase().endsWith(".json")
    );
    if (!jsonEntryName) {
      throw new Error("L'archive ZIP ne contient aucun fichier JSON de sauvegarde valide.");
    }
    jsonText = await zip.files[jsonEntryName].async("string");
  } else {
    jsonText = new TextDecoder("utf-8").decode(buffer);
  }

  let parsed: any;
  try {
    parsed = JSON.parse(jsonText);
  } catch {
    throw new Error("Le fichier sélectionné n'est pas un JSON valide.");
  }

  // Support both structured manifest and legacy flat array JSON exports
  const rawBookmarks: any[] = Array.isArray(parsed)
    ? parsed
    : Array.isArray(parsed?.bookmarks)
    ? parsed.bookmarks
    : null;

  if (!rawBookmarks) {
    throw new Error("Format de sauvegarde non reconnu : liste de liens introuvable.");
  }

  const bookmarks: BackupBookmarkRecord[] = [];
  for (const item of rawBookmarks) {
    const rawUrl = String(item?.url || "").trim();
    if (!rawUrl) continue;
    try {
      new URL(/^https?:\/\//i.test(rawUrl) ? rawUrl : `https://${rawUrl}`);
    } catch {
      continue;
    }
    bookmarks.push({
      url: (/^https?:\/\//i.test(rawUrl) ? rawUrl : `https://${rawUrl}`).slice(
        0,
        BOOKMARK_LIMITS.urlMax
      ),
      title: (String(item?.title || "").trim() || "Sans titre").slice(0, BOOKMARK_LIMITS.titleMax),
      description: String(item?.description || "")
        .trim()
        .slice(0, BOOKMARK_LIMITS.descriptionMax),
      summary: String(item?.summary || "")
        .trim()
        .slice(0, BOOKMARK_LIMITS.summaryMax),
      imageUrl: String(item?.imageUrl || "")
        .trim()
        .slice(0, BOOKMARK_LIMITS.imageUrlMax),
      categoryName:
        normalizeSectionPath(
          String(item?.categoryName || "Général"),
          BOOKMARK_LIMITS.categoryNameMax
        ) || "Général",
      tags: normalizeTagList(Array.isArray(item?.tags) ? item.tags.map(String) : []),
      embedding: Array.isArray(item?.embedding)
        ? item.embedding
            .filter((n: any) => typeof n === "number" && Number.isFinite(n))
            .slice(0, BOOKMARK_LIMITS.embeddingMaxLength)
        : undefined,
      source: (String(item?.source || "web").trim() || "web").slice(0, BOOKMARK_LIMITS.sourceMax),
      favorite: Boolean(item?.favorite),
      notes: String(item?.notes || "").trim().slice(0, BOOKMARK_LIMITS.notesMax),
      createdAtIso: typeof item?.createdAtIso === "string" ? item.createdAtIso : undefined,
    });
  }

  const rawLocks: any[] = Array.isArray(parsed?.sectionLocks) ? parsed.sectionLocks : [];
  const sectionLocks: BackupSectionLockRecord[] = rawLocks
    .filter(
      (l) =>
        typeof l?.sectionName === "string" &&
        l.sectionName.trim().length >= 1 &&
        l.sectionName.trim().length <= 120 &&
        typeof l?.salt === "string" &&
        l.salt.length >= 16 &&
        l.salt.length <= 128 &&
        typeof l?.passwordHash === "string" &&
        l.passwordHash.length >= 32 &&
        l.passwordHash.length <= 128
    )
    .map((l) => ({
      sectionName: l.sectionName.trim().slice(0, 120),
      salt: l.salt,
      passwordHash: l.passwordHash,
    }));

  return {
    exportedAt: typeof parsed?.exportedAt === "string" ? parsed.exportedAt : undefined,
    embeddingsIncluded: Boolean(parsed?.embeddingsIncluded),
    bookmarks,
    sectionLocks,
  };
}

export function analyzeBackupRestore(
  parsed: {
    exportedAt?: string;
    embeddingsIncluded: boolean;
    bookmarks: BackupBookmarkRecord[];
    sectionLocks: BackupSectionLockRecord[];
  },
  existingBookmarks: Bookmark[],
  existingLocks: SectionLock[]
): RestoreAnalysis {
  const newBookmarks: BackupBookmarkRecord[] = [];
  const duplicateMatches: RestoreDuplicateMatch[] = [];
  const seenArchiveNorms = new Set<string>();

  for (const item of parsed.bookmarks) {
    const norm = normalizeBookmarkUrl(item.url);
    if (!norm || seenArchiveNorms.has(norm)) continue;
    seenArchiveNorms.add(norm);

    const existing = findDuplicateBookmark(item.url, existingBookmarks);
    if (existing) {
      duplicateMatches.push({ incoming: item, existing });
    } else {
      newBookmarks.push(item);
    }
  }

  const existingLockNames = new Set(
    existingLocks.map((l) => l.sectionName.trim().toLowerCase())
  );
  const newLocks = parsed.sectionLocks.filter(
    (l) => !existingLockNames.has(l.sectionName.trim().toLowerCase())
  );

  return {
    exportedAt: parsed.exportedAt,
    embeddingsIncluded: parsed.embeddingsIncluded,
    totalInArchive: newBookmarks.length + duplicateMatches.length,
    newBookmarks,
    duplicateMatches,
    locksInArchive: parsed.sectionLocks,
    newLocks,
  };
}

export async function executeBackupRestore({
  userId,
  analysis,
  mode,
  onProgress,
}: {
  userId: string;
  analysis: RestoreAnalysis;
  mode: RestoreConflictMode;
  onProgress?: (completed: number, total: number) => void;
}): Promise<{ created: number; updated: number; locksRestored: number }> {
  const toCreate = analysis.newBookmarks;
  const toUpdate = mode === "update_existing" ? analysis.duplicateMatches : [];
  const locksToRestore = analysis.newLocks;

  const totalOps = toCreate.length + toUpdate.length + locksToRestore.length;
  let completedOps = 0;
  onProgress?.(0, totalOps);

  const CHUNK_SIZE = 400;

  try {
    for (let i = 0; i < toCreate.length; i += CHUNK_SIZE) {
      const chunk = toCreate.slice(i, i + CHUNK_SIZE);
      const batch = writeBatch(db);
      for (const bm of chunk) {
        const ref = doc(collection(db, "links"));
        batch.set(ref, {
          userId: userId.slice(0, BOOKMARK_LIMITS.userIdMax),
          url: bm.url.slice(0, BOOKMARK_LIMITS.urlMax),
          title: (bm.title || "Sans titre").slice(0, BOOKMARK_LIMITS.titleMax),
          description: (bm.description || "").slice(0, BOOKMARK_LIMITS.descriptionMax),
          summary: (bm.summary || "").slice(0, BOOKMARK_LIMITS.summaryMax),
          imageUrl: (bm.imageUrl || "").slice(0, BOOKMARK_LIMITS.imageUrlMax),
          categoryName:
            normalizeSectionPath(bm.categoryName || "Général", BOOKMARK_LIMITS.categoryNameMax) ||
            "Général",
          tags: normalizeTagList(bm.tags || []),
          embedding: Array.isArray(bm.embedding)
            ? bm.embedding.slice(0, BOOKMARK_LIMITS.embeddingMaxLength)
            : [],
          source: (bm.source || "web").slice(0, BOOKMARK_LIMITS.sourceMax),
          favorite: Boolean(bm.favorite),
          notes: (bm.notes || "").slice(0, BOOKMARK_LIMITS.notesMax),
          createdAt: serverTimestamp(),
        });
      }
      await batch.commit();
      completedOps += chunk.length;
      onProgress?.(completedOps, totalOps);
    }

    for (let i = 0; i < toUpdate.length; i += CHUNK_SIZE) {
      const chunk = toUpdate.slice(i, i + CHUNK_SIZE);
      const batch = writeBatch(db);
      for (const match of chunk) {
        const ref = doc(db, "links", match.existing.id);
        batch.update(ref, {
          title: (match.incoming.title || match.existing.title || "Sans titre").slice(
            0,
            BOOKMARK_LIMITS.titleMax
          ),
          description: (match.incoming.description || "").slice(0, BOOKMARK_LIMITS.descriptionMax),
          summary: (match.incoming.summary || "").slice(0, BOOKMARK_LIMITS.summaryMax),
          imageUrl: (match.incoming.imageUrl || "").slice(0, BOOKMARK_LIMITS.imageUrlMax),
          categoryName:
            normalizeSectionPath(
              match.incoming.categoryName || match.existing.categoryName || "Général",
              BOOKMARK_LIMITS.categoryNameMax
            ) || "Général",
          tags: normalizeTagList(match.incoming.tags || []),
          notes: (match.incoming.notes || "").slice(0, BOOKMARK_LIMITS.notesMax),
          favorite: Boolean(match.incoming.favorite),
          source: (match.incoming.source || "web").slice(0, BOOKMARK_LIMITS.sourceMax),
          updatedAt: serverTimestamp(),
        });
      }
      await batch.commit();
      completedOps += chunk.length;
      onProgress?.(completedOps, totalOps);
    }

    for (const lock of locksToRestore) {
      const lockId = await getSectionLockDocId(lock.sectionName);
      await setDoc(doc(db, "users", userId, "sectionLocks", lockId), {
        sectionName: lock.sectionName.slice(0, 120),
        salt: lock.salt,
        passwordHash: lock.passwordHash,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
      completedOps += 1;
      onProgress?.(completedOps, totalOps);
    }

    return {
      created: toCreate.length,
      updated: toUpdate.length,
      locksRestored: locksToRestore.length,
    };
  } catch (err) {
    handleFirestoreError(err, OperationType.WRITE, "links/backup-restore");
  }
}

export function getLocalDateKey(date: Date): string {
  const pad = (n: number) => String(n).padStart(2, "0");
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}`;
}
