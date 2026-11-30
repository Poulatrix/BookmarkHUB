import React, { useState } from "react";
import { Bookmark, Sparkles, Plus, Loader2 } from "lucide-react";
import { addBookmarkToFirestore } from "../lib/bookmarkService";

interface EmptyStateProps {
  onOpenAddModal: () => void;
  userId: string;
}

export function EmptyState({ onOpenAddModal, userId }: EmptyStateProps) {
  const [seeding, setSeeding] = useState(false);
  const [seedError, setSeedError] = useState<string | null>(null);

  const handleSeedDemoData = async () => {
    setSeeding(true);
    setSeedError(null);
    try {
      const demoLinks = [
        "https://ai.google.dev",
        "https://nextjs.org",
        "https://tailwindcss.com",
      ];

      for (const url of demoLinks) {
        const res = await fetch("/api/analyze-link", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ url }),
        });
        if (!res.ok) {
          const errData = await res.json().catch(() => ({}));
          throw new Error(errData.error || "Impossible d'analyser les exemples via l'API.");
        }
        const data = await res.json();
        await addBookmarkToFirestore({
          userId,
          url: data.url,
          title: data.title,
          description: data.description,
          summary: data.summary,
          imageUrl: data.imageUrl,
          categoryName: data.categoryName,
          tags: data.tags,
          embedding: data.embedding,
          source: data.source,
          favorite: true,
          notes: "Ajouté via les exemples de démonstration",
        });
      }
    } catch (e: any) {
      setSeedError(e?.message || "Erreur lors de la génération des exemples IA.");
    } finally {
      setSeeding(false);
    }
  };

  return (
    <div className="bg-panel border border-line rounded-card py-16 px-6 text-center flex flex-col items-center justify-center max-w-lg mx-auto mt-6">
      <div className="w-12 h-12 rounded-ctl bg-acc text-accink flex items-center justify-center mb-4">
        <Bookmark className="w-6 h-6" strokeWidth={1.9} />
      </div>

      <h3 className="text-[16px] font-bold text-ink mb-2">
        Votre bibliothèque est vide
      </h3>
      <p className="text-[13px] text-mut mb-6 leading-relaxed">
        Ajoutez votre première URL ou lancez la génération d'exemples analysés en direct par Gemini et indexés avec embeddings vectoriels.
      </p>

      {seedError && (
        <div className="mb-5 w-full p-3 rounded-ctl bg-kobg border border-ko/30 text-[12px] text-ko text-left">
          {seedError}
        </div>
      )}

      <div className="flex flex-col sm:flex-row gap-2.5">
        <button
          type="button"
          onClick={onOpenAddModal}
          className="px-4 py-2 bg-acc text-accink hover:opacity-90 rounded-ctl text-[13px] font-bold flex items-center justify-center gap-2 transition-opacity cursor-pointer"
        >
          <Plus className="w-4 h-4" strokeWidth={2} />
          <span>Ajouter un lien</span>
        </button>

        <button
          type="button"
          onClick={handleSeedDemoData}
          disabled={seeding}
          className="px-4 py-2 bg-wbg hover:bg-hov text-ink border border-line rounded-ctl text-[13px] font-semibold flex items-center justify-center gap-2 transition-colors cursor-pointer disabled:opacity-50"
        >
          {seeding ? (
            <>
              <Loader2 className="w-4 h-4 animate-spin" strokeWidth={1.9} />
              <span>Génération IA en cours...</span>
            </>
          ) : (
            <>
              <Sparkles className="w-4 h-4" strokeWidth={1.9} />
              <span>Charger 3 exemples IA</span>
            </>
          )}
        </button>
      </div>
    </div>
  );
}
