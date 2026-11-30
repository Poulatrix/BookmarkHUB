export interface UserProfile {
  uid: string;
  email: string | null;
  displayName: string | null;
  photoURL?: string | null;
  isAnonymous?: boolean;
}

export interface Bookmark {
  id: string;
  userId: string;
  url: string;
  title: string;
  description: string;
  summary: string;
  imageUrl: string;
  categoryName: string;
  tags: string[];
  embedding?: number[];
  source: string;
  createdAt: any;
  favorite?: boolean;
  notes?: string;
  similarityScore?: number;
}

export interface SectionLock {
  id: string;
  sectionName: string;
  salt: string;
  passwordHash: string;
  createdAt?: any;
  updatedAt?: any;
}

export interface BookmarkAnalysisResult {
  url: string;
  title: string;
  description: string;
  summary: string;
  imageUrl: string;
  categoryName: string;
  tags: string[];
  embedding: number[];
  source: string;
}

export type ViewMode = "grid" | "list" | "graph";

export type FilterCategory = "all" | string;
