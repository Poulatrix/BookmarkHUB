import { Bookmark } from "../types";

/**
 * Calcule la similarité cosinus entre deux vecteurs d'embeddings
 */
export function cosineSimilarity(vecA: number[], vecB: number[]): number {
  if (!vecA || !vecB || vecA.length === 0 || vecB.length === 0) return 0;
  if (vecA.length !== vecB.length) {
    // Si les dimensions ne correspondent pas, utiliser la taille min
    const len = Math.min(vecA.length, vecB.length);
    vecA = vecA.slice(0, len);
    vecB = vecB.slice(0, len);
  }

  let dotProduct = 0;
  let normA = 0;
  let normB = 0;

  for (let i = 0; i < vecA.length; i++) {
    dotProduct += vecA[i] * vecB[i];
    normA += vecA[i] * vecA[i];
    normB += vecB[i] * vecB[i];
  }

  if (normA === 0 || normB === 0) return 0;
  return dotProduct / (Math.sqrt(normA) * Math.sqrt(normB));
}

/**
 * Trie et filtre les bookmarks selon leur score de similarité avec la requête vectorielle
 */
export function rankBookmarksByVector(
  bookmarks: Bookmark[],
  queryVector: number[],
  minScore = 0.25
): Bookmark[] {
  return bookmarks
    .map((bm) => {
      const score = bm.embedding && bm.embedding.length > 0
        ? cosineSimilarity(queryVector, bm.embedding)
        : 0;
      return { ...bm, similarityScore: score };
    })
    .filter((bm) => (bm.similarityScore ?? 0) >= minScore)
    .sort((a, b) => (b.similarityScore ?? 0) - (a.similarityScore ?? 0));
}
