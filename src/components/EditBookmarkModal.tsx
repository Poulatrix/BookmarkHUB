import React, { useState, useEffect, useMemo } from "react";
import { X, Check, Tag, Sparkles, Star, AlertCircle } from "lucide-react";
import { Bookmark } from "../types";
import {
  updateBookmarkInFirestore,
  BOOKMARK_LIMITS,
  normalizeTagList,
} from "../lib/bookmarkService";
import { normalizeSectionPath } from "../lib/sectionUtils";
import { SectionSelector } from "./SectionSelector";

interface EditBookmarkModalProps {
  bookmark: Bookmark | null;
  isOpen: boolean;
  onClose: () => void;
  existingCategories?: string[];
}

const DEFAULT_CATEGORIES = [
  "Formule 1",
  "Sport",
  "Tech & Dév",
  "IA & Data",
  "Design & UX",
  "Productivité & Outils",
  "Business & Finance",
  "Sciences & Éducation",
];

export function EditBookmarkModal({
  bookmark,
  isOpen,
  onClose,
  existingCategories = [],
}: EditBookmarkModalProps) {
  const mergedCategories = useMemo(
    () =>
      Array.from(
        new Set(
          [...existingCategories, ...DEFAULT_CATEGORIES]
            .map((c) => normalizeSectionPath(c, BOOKMARK_LIMITS.categoryNameMax))
            .filter(Boolean)
        )
      ).sort((a, b) => a.localeCompare(b, "fr", { sensitivity: "base" })),
    [existingCategories]
  );

  const [title, setTitle] = useState(bookmark?.title || "");
  const [categoryName, setCategoryName] = useState(bookmark?.categoryName || "");
  const [summary, setSummary] = useState(bookmark?.summary || "");
  const [notes, setNotes] = useState(bookmark?.notes || "");
  const [tags, setTags] = useState<string[]>(bookmark?.tags || []);
  const [tagInput, setTagInput] = useState("");
  const [favorite, setFavorite] = useState(Boolean(bookmark?.favorite));
  const [loading, setLoading] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  useEffect(() => {
    if (isOpen && bookmark) {
      setTitle(bookmark.title || "");
      setCategoryName(bookmark.categoryName || "");
      setSummary(bookmark.summary || "");
      setNotes(bookmark.notes || "");
      setTags(Array.isArray(bookmark.tags) ? bookmark.tags : []);
      setTagInput("");
      setFavorite(Boolean(bookmark.favorite));
      setErrorMsg(null);
    }
  }, [isOpen, bookmark]);

  if (!isOpen || !bookmark) return null;

  const handleAddTag = () => {
    const clean = tagInput
      .trim()
      .toLowerCase()
      .replace(/^#+/, "")
      .slice(0, BOOKMARK_LIMITS.tagMaxLength);
    if (clean && !tags.includes(clean) && tags.length < BOOKMARK_LIMITS.tagsMaxCount) {
      setTags([...tags, clean]);
      setTagInput("");
    }
  };

  const handleRemoveTag = (t: string) => {
    setTags(tags.filter((item) => item !== t));
  };

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    setLoading(true);
    setErrorMsg(null);
    try {
      const cleanTitle = (title.trim() || bookmark.title || "Sans titre").slice(
        0,
        BOOKMARK_LIMITS.titleMax
      );
      const cleanCategory =
        normalizeSectionPath(categoryName, BOOKMARK_LIMITS.categoryNameMax) ||
        normalizeSectionPath(bookmark.categoryName || "", BOOKMARK_LIMITS.categoryNameMax) ||
        "Général";
      await updateBookmarkInFirestore(bookmark.id, {
        title: cleanTitle,
        categoryName: cleanCategory,
        summary: summary.trim().slice(0, BOOKMARK_LIMITS.summaryMax),
        notes: notes.trim().slice(0, BOOKMARK_LIMITS.notesMax),
        tags: normalizeTagList(tags),
        favorite,
      });
      onClose();
    } catch (err: any) {
      console.error("Erreur mise à jour:", err);
      setErrorMsg("Impossible d'enregistrer les modifications pour le moment.");
    } finally {
      setLoading(false);
    }
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-ink/45 dark:bg-black/75">
      <div className="w-full max-w-xl bg-panel border border-line rounded-card overflow-hidden flex flex-col max-h-[90vh]">
        <div className="px-6 py-4 border-b border-line flex items-center justify-between shrink-0">
          <h2 className="text-[15px] font-bold text-ink">Modifier le lien</h2>
          <button
            type="button"
            onClick={onClose}
            className="p-1.5 text-mut hover:text-ink rounded-ctl hover:bg-hov transition-colors cursor-pointer"
          >
            <X className="w-4 h-4" strokeWidth={1.9} />
          </button>
        </div>

        {errorMsg && (
          <div className="mx-6 mt-4 p-3 rounded-ctl bg-kobg border border-ko/30 text-ko text-[12px] flex items-start gap-2 shrink-0">
            <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" strokeWidth={1.9} />
            <span>{errorMsg}</span>
          </div>
        )}

        <form onSubmit={handleSave} className="p-6 overflow-y-auto space-y-4 flex-1">
          <div>
            <label className="block text-[11px] font-bold text-mut mb-1.5 uppercase tracking-[0.06em]">
              Titre
            </label>
            <input
              type="text"
              required
              maxLength={BOOKMARK_LIMITS.titleMax}
              value={title}
              onChange={(e) => setTitle(e.target.value)}
              className="w-full px-3.5 py-2.5 bg-app border border-line rounded-ctl text-[13px] text-ink focus:outline-none focus:border-ink dark:focus:border-acc"
            />
          </div>

          <div>
            <label className="block text-[11px] font-bold text-mut mb-1.5 uppercase tracking-[0.06em]">
              Section / Sous-dossier
            </label>
            <SectionSelector
              value={categoryName}
              onChange={setCategoryName}
              sections={mergedCategories}
              maxLength={BOOKMARK_LIMITS.categoryNameMax}
              placeholder="Rechercher ou créer une section (ex: Formule 1 / Technique)..."
            />
          </div>

          <div>
            <label className="text-[11px] font-bold text-mut mb-1.5 uppercase tracking-[0.06em] flex items-center gap-1.5">
              <Sparkles className="w-3.5 h-3.5 text-ink dark:text-acc" strokeWidth={1.9} />
              <span>Résumé IA</span>
            </label>
            <textarea
              rows={3}
              maxLength={BOOKMARK_LIMITS.summaryMax}
              value={summary}
              onChange={(e) => setSummary(e.target.value)}
              className="w-full px-3.5 py-2.5 bg-app border border-line rounded-ctl text-[13px] text-ink focus:outline-none focus:border-ink dark:focus:border-acc"
            />
          </div>

          <div>
            <label className="text-[11px] font-bold text-mut mb-1.5 uppercase tracking-[0.06em] flex items-center gap-1.5">
              <Tag className="w-3.5 h-3.5" strokeWidth={1.9} />
              <span>Tags</span>
            </label>
            <div className="flex flex-wrap gap-1.5 mb-2">
              {tags.map((t) => (
                <span
                  key={t}
                  className="inline-flex items-center gap-1 px-2 py-0.5 rounded-[5px] text-[12px] font-semibold bg-wbg border border-line text-ink"
                >
                  #{t}
                  <button
                    type="button"
                    onClick={() => handleRemoveTag(t)}
                    className="text-mut hover:text-ko ml-0.5 cursor-pointer"
                  >
                    ×
                  </button>
                </span>
              ))}
            </div>
            <div className="flex gap-2">
              <input
                type="text"
                maxLength={BOOKMARK_LIMITS.tagMaxLength}
                value={tagInput}
                onChange={(e) => setTagInput(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === "Enter") {
                    e.preventDefault();
                    handleAddTag();
                  }
                }}
                placeholder="Nouveau tag..."
                className="flex-1 px-3 py-1.5 bg-app border border-line rounded-ctl text-[12px] text-ink placeholder:text-mut focus:outline-none focus:border-ink dark:focus:border-acc"
              />
              <button
                type="button"
                onClick={handleAddTag}
                className="px-3 py-1.5 bg-wbg hover:bg-hov text-ink text-[12px] font-semibold rounded-ctl border border-line cursor-pointer"
              >
                Ajouter
              </button>
            </div>
          </div>

          <div>
            <label className="block text-[11px] font-bold text-mut mb-1.5 uppercase tracking-[0.06em]">
              Notes personnelles
            </label>
            <input
              type="text"
              maxLength={BOOKMARK_LIMITS.notesMax}
              value={notes}
              onChange={(e) => setNotes(e.target.value)}
              placeholder="Ajouter une note..."
              className="w-full px-3 py-2 bg-app border border-line rounded-ctl text-[12px] text-ink placeholder:text-mut focus:outline-none focus:border-ink dark:focus:border-acc"
            />
          </div>

          <div className="pt-1">
            <button
              type="button"
              onClick={() => setFavorite(!favorite)}
              className={`flex items-center gap-2 px-3 py-2 rounded-ctl text-[12px] font-semibold border transition-colors cursor-pointer ${
                favorite
                  ? "bg-acc border-acc text-accink"
                  : "bg-wbg border-line text-mut hover:text-ink hover:bg-hov"
              }`}
            >
              <Star
                className={`w-4 h-4 ${favorite ? "fill-current" : ""}`}
                strokeWidth={1.9}
              />
              <span>{favorite ? "Marqué en favori" : "Ajouter aux favoris"}</span>
            </button>
          </div>

          <div className="pt-4 flex justify-end gap-2 border-t border-line">
            <button
              type="button"
              onClick={onClose}
              className="px-4 py-2 text-[12px] font-semibold text-mut hover:text-ink cursor-pointer"
            >
              Annuler
            </button>
            <button
              type="submit"
              disabled={loading}
              className="px-5 py-2 bg-acc text-accink hover:opacity-90 text-[12px] font-bold rounded-ctl flex items-center gap-1.5 cursor-pointer disabled:opacity-50"
            >
              <Check className="w-4 h-4" strokeWidth={2} />
              <span>Enregistrer</span>
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}
