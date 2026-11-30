import {
  collection,
  query,
  where,
  onSnapshot,
  addDoc,
  updateDoc,
  deleteDoc,
  doc,
  serverTimestamp,
  writeBatch,
} from "firebase/firestore";
import { db, handleFirestoreError, OperationType } from "./firebase";
import { Bookmark } from "../types";
import { normalizeSectionPath } from "./sectionUtils";

/**
 * Écoute en temps réel les bookmarks d'un utilisateur
 */
export function subscribeToUserBookmarks(
  userId: string,
  onData: (bookmarks: Bookmark[]) => void,
  onError?: (error: any) => void
) {
  const q = query(collection(db, "links"), where("userId", "==", userId));

  return onSnapshot(
    q,
    (snapshot) => {
      const items: Bookmark[] = [];
      snapshot.forEach((docSnap) => {
        const data = docSnap.data();
        const normalizedCategory =
          normalizeSectionPath(String(data.categoryName || ""), BOOKMARK_LIMITS.categoryNameMax) ||
          "Général";
        items.push({
          id: docSnap.id,
          userId: data.userId,
          url: data.url,
          title: data.title || "Sans titre",
          description: data.description || "",
          summary: data.summary || "",
          imageUrl: data.imageUrl || "",
          categoryName: normalizedCategory,
          tags: Array.isArray(data.tags) ? data.tags : [],
          embedding: Array.isArray(data.embedding) ? data.embedding : [],
          source: data.source || "web",
          createdAt: data.createdAt,
          favorite: Boolean(data.favorite),
          notes: data.notes || "",
        });
      });

      // Tri par date de création décroissante côté client
      items.sort((a, b) => {
        const timeA = a.createdAt?.toMillis
          ? a.createdAt.toMillis()
          : a.createdAt?.seconds
          ? a.createdAt.seconds * 1000
          : 0;
        const timeB = b.createdAt?.toMillis
          ? b.createdAt.toMillis()
          : b.createdAt?.seconds
          ? b.createdAt.seconds * 1000
          : 0;
        return timeB - timeA;
      });

      onData(items);
    },
    (err) => {
      if (onError) onError(err);
      else handleFirestoreError(err, OperationType.LIST, "links");
    }
  );
}

export const BOOKMARK_LIMITS = {
  userIdMax: 128,
  urlMax: 4096,
  titleMax: 1000,
  descriptionMax: 4000,
  summaryMax: 6000,
  imageUrlMax: 4096,
  categoryNameMax: 120,
  notesMax: 4000,
  sourceMax: 64,
  tagsMaxCount: 20,
  tagMaxLength: 40,
  embeddingMaxLength: 4096,
} as const;

function sanitizeBookmarkCreatePayload(bookmarkData: Omit<Bookmark, "id" | "createdAt">) {
  const cleanUrl = String(bookmarkData.url || "").trim().slice(0, BOOKMARK_LIMITS.urlMax);
  const cleanTitle = (String(bookmarkData.title || "").trim() || "Sans titre").slice(
    0,
    BOOKMARK_LIMITS.titleMax
  );
  const cleanCategory =
    normalizeSectionPath(String(bookmarkData.categoryName || ""), BOOKMARK_LIMITS.categoryNameMax) ||
    "Général";
  const cleanEmbedding = Array.isArray(bookmarkData.embedding)
    ? bookmarkData.embedding
        .filter((n) => typeof n === "number" && Number.isFinite(n))
        .slice(0, BOOKMARK_LIMITS.embeddingMaxLength)
    : [];

  return {
    userId: String(bookmarkData.userId || "").trim().slice(0, BOOKMARK_LIMITS.userIdMax),
    url: cleanUrl,
    title: cleanTitle,
    description: String(bookmarkData.description || "")
      .trim()
      .slice(0, BOOKMARK_LIMITS.descriptionMax),
    summary: String(bookmarkData.summary || "").trim().slice(0, BOOKMARK_LIMITS.summaryMax),
    imageUrl: String(bookmarkData.imageUrl || "").trim().slice(0, BOOKMARK_LIMITS.imageUrlMax),
    categoryName: cleanCategory,
    tags: normalizeTagList(Array.isArray(bookmarkData.tags) ? bookmarkData.tags : []),
    embedding: cleanEmbedding,
    source: (String(bookmarkData.source || "web").trim() || "web").slice(
      0,
      BOOKMARK_LIMITS.sourceMax
    ),
    favorite: Boolean(bookmarkData.favorite),
    notes: String(bookmarkData.notes || "").trim().slice(0, BOOKMARK_LIMITS.notesMax),
  };
}

function sanitizeBookmarkUpdatePayload(updates: Partial<Bookmark>): Record<string, unknown> {
  const clean: Record<string, unknown> = {};

  if (typeof updates.title === "string") {
    clean.title = (updates.title.trim() || "Sans titre").slice(0, BOOKMARK_LIMITS.titleMax);
  }
  if (typeof updates.description === "string") {
    clean.description = updates.description.trim().slice(0, BOOKMARK_LIMITS.descriptionMax);
  }
  if (typeof updates.summary === "string") {
    clean.summary = updates.summary.trim().slice(0, BOOKMARK_LIMITS.summaryMax);
  }
  if (typeof updates.imageUrl === "string") {
    clean.imageUrl = updates.imageUrl.trim().slice(0, BOOKMARK_LIMITS.imageUrlMax);
  }
  if (typeof updates.categoryName === "string") {
    clean.categoryName =
      normalizeSectionPath(updates.categoryName, BOOKMARK_LIMITS.categoryNameMax) || "Général";
  }
  if (Array.isArray(updates.tags)) {
    clean.tags = normalizeTagList(updates.tags);
  }
  if (typeof updates.notes === "string") {
    clean.notes = updates.notes.trim().slice(0, BOOKMARK_LIMITS.notesMax);
  }
  if (typeof updates.favorite === "boolean") {
    clean.favorite = updates.favorite;
  }
  if (typeof updates.source === "string") {
    clean.source = (updates.source.trim() || "web").slice(0, BOOKMARK_LIMITS.sourceMax);
  }

  return clean;
}

/**
 * Ajout d'un nouveau bookmark dans Firestore
 */
export async function addBookmarkToFirestore(
  bookmarkData: Omit<Bookmark, "id" | "createdAt">
): Promise<string> {
  try {
    const sanitized = sanitizeBookmarkCreatePayload(bookmarkData);
    const docRef = await addDoc(collection(db, "links"), {
      ...sanitized,
      createdAt: serverTimestamp(),
    });
    return docRef.id;
  } catch (err) {
    handleFirestoreError(err, OperationType.CREATE, "links");
  }
}

/**
 * Mise à jour d'un bookmark existant
 */
export async function updateBookmarkInFirestore(
  bookmarkId: string,
  updates: Partial<Bookmark>
): Promise<void> {
  const path = `links/${bookmarkId}`;
  try {
    const sanitized = sanitizeBookmarkUpdatePayload(updates);
    if (Object.keys(sanitized).length === 0) return;
    const ref = doc(db, "links", bookmarkId);
    await updateDoc(ref, sanitized);
  } catch (err) {
    handleFirestoreError(err, OperationType.UPDATE, path);
  }
}

/**
 * Suppression d'un bookmark
 */
export async function deleteBookmarkFromFirestore(bookmarkId: string): Promise<void> {
  const path = `links/${bookmarkId}`;
  try {
    const ref = doc(db, "links", bookmarkId);
    await deleteDoc(ref);
  } catch (err) {
    handleFirestoreError(err, OperationType.DELETE, path);
  }
}

/**
 * Suppression en masse de plusieurs bookmarks via writeBatch
 */
export async function batchDeleteBookmarksFromFirestore(bookmarkIds: string[]): Promise<void> {
  const uniqueIds = Array.from(new Set(bookmarkIds.filter(Boolean)));
  if (uniqueIds.length === 0) return;

  const CHUNK_SIZE = 450;
  try {
    for (let i = 0; i < uniqueIds.length; i += CHUNK_SIZE) {
      const chunk = uniqueIds.slice(i, i + CHUNK_SIZE);
      const batch = writeBatch(db);
      for (const id of chunk) {
        const ref = doc(db, "links", id);
        batch.delete(ref);
      }
      await batch.commit();
    }
  } catch (err) {
    handleFirestoreError(err, OperationType.DELETE, "links/batch-delete");
  }
}

/**
 * Assignation en lot d'une section (categoryName) à plusieurs bookmarks via writeBatch
 */
export async function batchUpdateBookmarksCategory(
  bookmarkIds: string[],
  categoryName: string
): Promise<void> {
  const cleanSection = normalizeSectionPath(categoryName, BOOKMARK_LIMITS.categoryNameMax);
  if (!cleanSection || bookmarkIds.length === 0) return;

  const uniqueIds = Array.from(new Set(bookmarkIds.filter(Boolean)));
  const CHUNK_SIZE = 450;

  try {
    for (let i = 0; i < uniqueIds.length; i += CHUNK_SIZE) {
      const chunk = uniqueIds.slice(i, i + CHUNK_SIZE);
      const batch = writeBatch(db);
      for (const id of chunk) {
        const ref = doc(db, "links", id);
        batch.update(ref, { categoryName: cleanSection });
      }
      await batch.commit();
    }
  } catch (err) {
    handleFirestoreError(err, OperationType.WRITE, "links/batch-category");
  }
}

export type BatchTagOperation = "add" | "replace" | "remove";

export function normalizeTagList(rawTags: string[]): string[] {
  const result: string[] = [];
  const seen = new Set<string>();
  for (const raw of rawTags) {
    const clean = raw
      .toLowerCase()
      .replace(/^#+/, "")
      .trim()
      .slice(0, 40);
    if (clean && !seen.has(clean)) {
      seen.add(clean);
      result.push(clean);
      if (result.length >= 20) break;
    }
  }
  return result;
}

/**
 * Mise à jour en masse des tags sur plusieurs bookmarks sélectionnés
 */
export async function batchUpdateBookmarksTags(
  targetBookmarks: Bookmark[],
  operation: BatchTagOperation,
  rawTags: string[]
): Promise<void> {
  if (targetBookmarks.length === 0) return;
  const normalizedInput = normalizeTagList(rawTags);
  if (operation !== "replace" && normalizedInput.length === 0) return;

  const CHUNK_SIZE = 450;

  try {
    for (let i = 0; i < targetBookmarks.length; i += CHUNK_SIZE) {
      const chunk = targetBookmarks.slice(i, i + CHUNK_SIZE);
      const batch = writeBatch(db);

      for (const bm of chunk) {
        const currentTags = normalizeTagList(bm.tags || []);
        let nextTags: string[];

        if (operation === "replace") {
          nextTags = normalizedInput;
        } else if (operation === "add") {
          nextTags = normalizeTagList([...currentTags, ...normalizedInput]);
        } else {
          const toRemove = new Set(normalizedInput);
          nextTags = currentTags.filter((t) => !toRemove.has(t));
        }

        const ref = doc(db, "links", bm.id);
        batch.update(ref, { tags: nextTags });
      }

      await batch.commit();
    }
  } catch (err) {
    handleFirestoreError(err, OperationType.WRITE, "links/batch-tags");
  }
}
