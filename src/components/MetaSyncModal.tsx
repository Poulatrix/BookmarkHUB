import React, { useState, useEffect } from "react";
import {
  X,
  Share2,
  CheckCircle2,
  AlertCircle,
  Loader2,
  RefreshCw,
  Sparkles,
  ShieldCheck,
  Key,
  Instagram,
  Facebook,
} from "lucide-react";
import { useAuth } from "../context/AuthContext";
import {
  connectMetaAccount,
  saveManualMetaToken,
  disconnectMetaAccount,
  subscribeToMetaToken,
  triggerSocialSync,
  MetaTokenData,
} from "../lib/metaService";
import { addBookmarkToFirestore } from "../lib/bookmarkService";
import { Bookmark } from "../types";
import { findDuplicateBookmark, normalizeBookmarkUrl } from "../lib/urlUtils";

interface MetaSyncModalProps {
  isOpen: boolean;
  onClose: () => void;
  existingBookmarks: Bookmark[];
  onSyncComplete?: () => void;
}

export function MetaSyncModal({
  isOpen,
  onClose,
  existingBookmarks,
  onSyncComplete,
}: MetaSyncModalProps) {
  const { user } = useAuth();
  const [metaToken, setMetaToken] = useState<MetaTokenData | null>(null);
  const [isConnecting, setIsConnecting] = useState(false);
  const [connectionError, setConnectionError] = useState<string | null>(null);
  const [manualToken, setManualToken] = useState("");
  const [showManualInput, setShowManualInput] = useState(false);

  const [syncInstagram, setSyncInstagram] = useState(true);
  const [syncFacebook, setSyncFacebook] = useState(true);
  const [isSyncing, setIsSyncing] = useState(false);
  const [currentStep, setCurrentStep] = useState<number>(0);
  const [stepMessage, setStepMessage] = useState<string>("");
  const [syncResult, setSyncResult] = useState<{
    imported: number;
    skipped: number;
    items: any[];
  } | null>(null);

  const [directUrl, setDirectUrl] = useState("");
  const [isDirectAnalyzing, setIsDirectAnalyzing] = useState(false);
  const [directFeedback, setDirectFeedback] = useState<{
    type: "success" | "duplicate" | "error";
    message: string;
  } | null>(null);

  const handleDirectLinkAnalyzeAndSave = async (e?: React.FormEvent) => {
    if (e) e.preventDefault();
    if (!user || !directUrl.trim()) return;

    setIsDirectAnalyzing(true);
    setDirectFeedback(null);

    try {
      const preExisting = findDuplicateBookmark(directUrl.trim(), existingBookmarks);
      if (preExisting) {
        setDirectFeedback({
          type: "duplicate",
          message: `Doublon détecté : ce lien est déjà dans votre bibliothèque (« ${preExisting.title} », section ${preExisting.categoryName || "Général"}). Aucun doublon ajouté.`,
        });
        setIsDirectAnalyzing(false);
        return;
      }

      const res = await fetch("/api/analyze-link", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ url: directUrl.trim() }),
      });

      if (!res.ok) {
        const errorData = await res.json().catch(() => ({}));
        throw new Error(errorData.error || "Échec de l'analyse du lien social.");
      }

      const analyzed = await res.json();

      const existing = findDuplicateBookmark(analyzed.url, existingBookmarks);
      if (existing) {
        setDirectFeedback({
          type: "duplicate",
          message: `Doublon détecté : ce lien existe déjà dans votre bibliothèque (« ${existing.title} », section ${existing.categoryName || "Général"}). Aucun doublon ajouté.`,
        });
        setIsDirectAnalyzing(false);
        return;
      }

      await addBookmarkToFirestore({
        userId: user.uid,
        url: analyzed.url,
        title: analyzed.title,
        description: analyzed.description,
        summary: analyzed.summary,
        imageUrl: analyzed.imageUrl,
        categoryName: analyzed.categoryName,
        tags: analyzed.tags,
        embedding: analyzed.embedding,
        source: analyzed.source || "facebook",
        favorite: false,
        notes: "Importé via l'assistant Meta",
      });

      setDirectFeedback({
        type: "success",
        message: `Publication analysée avec succès par Gemini & sauvegardée : "${analyzed.title}" (${analyzed.categoryName || "Général"})`,
      });
      setDirectUrl("");
      if (onSyncComplete) onSyncComplete();
    } catch (err: any) {
      console.error(err);
      setDirectFeedback({
        type: "error",
        message: err.message || "Impossible d'analyser ce lien Facebook/Instagram.",
      });
    } finally {
      setIsDirectAnalyzing(false);
    }
  };

  useEffect(() => {
    if (!user || !isOpen) return;
    const unsub = subscribeToMetaToken(user.uid, (data) => {
      setMetaToken(data);
    });
    return () => unsub();
  }, [user, isOpen]);

  if (!isOpen) return null;

  const handleConnectMeta = async () => {
    if (!user) return;
    setIsConnecting(true);
    setConnectionError(null);
    try {
      const res = await connectMetaAccount(user.uid);
      if (!res.success) {
        setConnectionError(
          res.error ||
            "Impossible d'initier la connexion Meta OAuth2. Vous pouvez aussi renseigner un jeton de test ci-dessous."
        );
      }
    } catch (err: any) {
      setConnectionError(err?.message || "Erreur de connexion.");
    } finally {
      setIsConnecting(false);
    }
  };

  const handleSaveManualToken = async () => {
    if (!user || !manualToken.trim()) return;
    try {
      await saveManualMetaToken(user.uid, manualToken.trim(), "Jeton Développeur Meta");
      setManualToken("");
      setShowManualInput(false);
    } catch {
      setConnectionError("Erreur lors de l'enregistrement du token.");
    }
  };

  const handleDisconnect = async () => {
    if (!user) return;
    try {
      await disconnectMetaAccount(user.uid);
      setMetaToken(null);
      setSyncResult(null);
    } catch (err) {
      console.error(err);
    }
  };

  const handleStartSync = async () => {
    if (!user) return;
    setIsSyncing(true);
    setSyncResult(null);
    setCurrentStep(1);
    setStepMessage("Étape 1/4 : Interrogation de Meta Graph API (Instagram & Facebook)...");

    try {
      const selectedSources: ("instagram" | "facebook")[] = [];
      if (syncInstagram) selectedSources.push("instagram");
      if (syncFacebook) selectedSources.push("facebook");

      const syncResponse = await triggerSocialSync({
        userId: user.uid,
        accessToken: metaToken?.accessToken || null,
        sources: selectedSources,
        useDemoDataIfNoToken: true,
      });

      setCurrentStep(2);
      setStepMessage("Étape 2/4 : Déduplication sur l'URL normalisée dans Firestore...");
      await new Promise((r) => setTimeout(r, 600));

      const existingUrls = new Set(existingBookmarks.map((b) => normalizeBookmarkUrl(b.url)));
      const seenInBatch = new Set<string>();
      const newItemsToSave = syncResponse.items.filter((item) => {
        const norm = normalizeBookmarkUrl(item.url);
        if (existingUrls.has(norm) || seenInBatch.has(norm)) {
          return false;
        }
        seenInBatch.add(norm);
        return true;
      });
      const skippedCount = syncResponse.items.length - newItemsToSave.length;

      setCurrentStep(3);
      setStepMessage(
        `Étape 3/4 : Analyse IA Gemini & indexation vectorielle (${newItemsToSave.length} nouveaux liens)...`
      );
      await new Promise((r) => setTimeout(r, 800));

      setCurrentStep(4);
      setStepMessage("Étape 4/4 : Enregistrement sécurisé dans votre collection Firestore...");

      for (const item of newItemsToSave) {
        await addBookmarkToFirestore({
          userId: user.uid,
          url: item.url,
          title: item.title,
          description: item.description,
          summary: item.summary,
          imageUrl: item.imageUrl,
          categoryName: item.categoryName,
          tags: item.tags,
          embedding: item.embedding,
          source: item.source,
          favorite: false,
          notes: item.notes,
        });
      }

      setSyncResult({
        imported: newItemsToSave.length,
        skipped: skippedCount,
        items: newItemsToSave,
      });

      if (onSyncComplete) onSyncComplete();
    } catch (err: any) {
      console.error("Sync pipeline error:", err);
      setConnectionError(`Erreur de synchronisation : ${err.message}`);
    } finally {
      setIsSyncing(false);
      setCurrentStep(0);
    }
  };

  const isConnected = Boolean(metaToken && metaToken.status === "connected");

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-ink/45 dark:bg-black/75">
      <div className="bg-panel border border-line rounded-card max-w-2xl w-full max-h-[90vh] flex flex-col overflow-hidden">
        {/* Header */}
        <div className="flex items-center justify-between px-6 py-4 border-b border-line bg-panel">
          <div className="flex items-center gap-3">
            <div className="w-9 h-9 rounded-ctl bg-acc text-accink flex items-center justify-center shrink-0">
              <Share2 className="w-4 h-4" strokeWidth={1.9} />
            </div>
            <div>
              <div className="flex items-center gap-2 flex-wrap">
                <h2 className="text-[15px] font-bold text-ink">
                  Intégration Meta (Facebook & Instagram)
                </h2>
                {isConnected ? (
                  <span className="text-[10px] uppercase font-bold px-2 py-0.5 rounded-[5px] bg-okbg text-ok border border-ok/30 flex items-center gap-1.5">
                    <span className="w-1.5 h-1.5 rounded-full bg-ok" />
                    Connecté
                  </span>
                ) : (
                  <span className="text-[10px] uppercase font-bold px-2 py-0.5 rounded-[5px] bg-wbg text-mut border border-line">
                    Non connecté
                  </span>
                )}
              </div>
              <p className="text-[11px] text-mut">
                Import automatique, déduplication, résumé IA Gemini et indexation vectorielle
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="p-1.5 text-mut hover:text-ink rounded-ctl hover:bg-hov transition-colors cursor-pointer"
          >
            <X className="w-4 h-4" strokeWidth={1.9} />
          </button>
        </div>

        {/* Modal Content */}
        <div className="p-6 overflow-y-auto space-y-5 text-[13px] text-ink flex-1">
          {/* Connection Status Card */}
          <div className="p-4 rounded-card bg-app border border-line flex flex-col sm:flex-row items-start sm:items-center justify-between gap-4">
            <div className="space-y-1">
              <div className="flex items-center gap-2">
                <span className="font-bold text-ink">Compte Meta Associé :</span>
                <span className="text-[12px] font-semibold text-mut">
                  {isConnected ? metaToken?.userMetaName || "Compte Meta" : "Aucun compte relié"}
                </span>
              </div>
              <p className="text-[12px] text-mut">
                {isConnected
                  ? "Permissions accordées : user_posts, instagram_basic (Jeton d'accès sécurisé dans Firestore)."
                  : "Connectez votre compte pour synchroniser vos publications et liens sauvegardés."}
              </p>
            </div>

            <div className="flex items-center gap-2 w-full sm:w-auto">
              {isConnected ? (
                <button
                  type="button"
                  onClick={handleDisconnect}
                  className="px-3.5 py-2 rounded-ctl bg-panel hover:bg-kobg hover:text-ko text-ink text-[12px] font-semibold border border-line transition-colors cursor-pointer"
                >
                  Déconnecter
                </button>
              ) : (
                <button
                  type="button"
                  onClick={handleConnectMeta}
                  disabled={isConnecting}
                  className="w-full sm:w-auto px-4 py-2 rounded-ctl bg-acc text-accink hover:opacity-90 text-[12px] font-bold flex items-center justify-center gap-2 transition-opacity cursor-pointer whitespace-nowrap"
                >
                  {isConnecting ? (
                    <>
                      <Loader2 className="w-4 h-4 animate-spin" strokeWidth={1.9} />
                      <span>Connexion en cours...</span>
                    </>
                  ) : (
                    <>
                      <Facebook className="w-4 h-4" strokeWidth={1.9} />
                      <span>Connexion Facebook / Meta</span>
                    </>
                  )}
                </button>
              )}
            </div>
          </div>

          {/* Connection error notice */}
          {connectionError && (
            <div className="p-3.5 rounded-ctl bg-kobg border border-ko/30 text-ko text-[12px] flex items-start gap-2.5">
              <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" strokeWidth={1.9} />
              <div className="flex-1">
                <p className="font-bold">Notice de configuration Meta :</p>
                <p className="mt-0.5">{connectionError}</p>
                <button
                  type="button"
                  onClick={() => setShowManualInput(!showManualInput)}
                  className="underline font-semibold mt-1 inline-block text-[11px] cursor-pointer"
                >
                  {showManualInput
                    ? "Masquer la saisie manuelle"
                    : "Ou renseigner un jeton de test Graph API"}
                </button>
              </div>
            </div>
          )}

          {/* Manual Token input drawer */}
          {showManualInput && (
            <div className="p-4 bg-app border border-line rounded-card space-y-3">
              <div className="flex items-center gap-2 text-[12px] font-bold text-ink">
                <Key className="w-4 h-4" strokeWidth={1.9} />
                <span>Jeton d'accès Meta (Graph API Explorer / Développeur)</span>
              </div>
              <input
                type="password"
                value={manualToken}
                onChange={(e) => setManualToken(e.target.value)}
                placeholder="Collez ici votre access_token (ex: EAA...)"
                className="w-full px-3 py-2 bg-panel border border-line rounded-ctl text-[12px] text-ink placeholder:text-mut focus:outline-none focus:border-ink dark:focus:border-acc"
              />
              <div className="flex justify-end gap-2">
                <button
                  type="button"
                  onClick={() => setShowManualInput(false)}
                  className="px-3 py-1.5 text-[12px] text-mut hover:text-ink cursor-pointer"
                >
                  Annuler
                </button>
                <button
                  type="button"
                  onClick={handleSaveManualToken}
                  disabled={!manualToken.trim()}
                  className="px-3.5 py-1.5 rounded-ctl bg-acc text-accink text-[12px] font-bold disabled:opacity-50 cursor-pointer"
                >
                  Valider le jeton
                </button>
              </div>
            </div>
          )}

          {/* Direct Facebook & Instagram Link Import Card */}
          <div className="p-4 rounded-card bg-app border border-line space-y-3">
            <div className="flex items-center justify-between gap-2">
              <div className="flex items-center gap-2">
                <Sparkles className="w-4 h-4 text-ink dark:text-acc" strokeWidth={1.9} />
                <h4 className="text-[11px] font-bold text-ink uppercase tracking-[0.06em]">
                  Importer un lien Facebook ou Instagram
                </h4>
              </div>
              <span className="text-[10px] font-semibold text-mut bg-panel px-2 py-0.5 rounded-[5px] border border-line">
                Sans compte développeur
              </span>
            </div>
            <p className="text-[12px] text-mut">
              Collez n'importe quel lien public (publication, vidéo Reel, profil ou statut) : notre moteur Gemini extrait le contenu et vérifie les doublons automatiquement.
            </p>

            <form onSubmit={handleDirectLinkAnalyzeAndSave} className="flex flex-col sm:flex-row gap-2">
              <input
                type="url"
                required
                placeholder="https://www.facebook.com/reel/... ou https://www.instagram.com/p/..."
                value={directUrl}
                onChange={(e) => setDirectUrl(e.target.value)}
                className="flex-1 px-3.5 py-2 bg-panel border border-line rounded-ctl text-[12px] text-ink placeholder:text-mut focus:outline-none focus:border-ink dark:focus:border-acc"
              />
              <button
                type="submit"
                disabled={isDirectAnalyzing || !directUrl.trim()}
                className="px-4 py-2 rounded-ctl bg-acc text-accink hover:opacity-90 font-bold text-[12px] flex items-center justify-center gap-2 disabled:opacity-50 transition-opacity cursor-pointer whitespace-nowrap"
              >
                {isDirectAnalyzing ? (
                  <>
                    <Loader2 className="w-4 h-4 animate-spin" strokeWidth={1.9} />
                    <span>Analyse IA...</span>
                  </>
                ) : (
                  <>
                    <Sparkles className="w-4 h-4" strokeWidth={1.9} />
                    <span>Analyser & Ajouter</span>
                  </>
                )}
              </button>
            </form>

            {directFeedback && (
              <div
                className={`p-3 rounded-ctl text-[12px] flex items-start gap-2 border ${
                  directFeedback.type === "success"
                    ? "bg-okbg border-ok/30 text-ok"
                    : directFeedback.type === "duplicate"
                    ? "bg-panel border-line text-ink"
                    : "bg-kobg border-ko/30 text-ko"
                }`}
              >
                {directFeedback.type === "success" ? (
                  <CheckCircle2 className="w-4 h-4 shrink-0 mt-0.5" strokeWidth={1.9} />
                ) : (
                  <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" strokeWidth={1.9} />
                )}
                <p className="flex-1">{directFeedback.message}</p>
              </div>
            )}
          </div>

          {/* Sync Channels Selection */}
          <div className="space-y-2.5">
            <h4 className="text-[11px] font-bold text-mut uppercase tracking-[0.06em]">
              Plateformes sources à importer
            </h4>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <label
                className={`p-3.5 rounded-card border transition-colors cursor-pointer flex items-center justify-between ${
                  syncInstagram
                    ? "bg-hov border-ink dark:border-acc text-ink"
                    : "bg-app border-line text-mut"
                }`}
              >
                <div className="flex items-center gap-3">
                  <div className="w-8 h-8 rounded-ctl bg-wbg border border-line text-ink flex items-center justify-center">
                    <Instagram className="w-4 h-4" strokeWidth={1.9} />
                  </div>
                  <div>
                    <p className="text-[12px] font-bold text-ink">Instagram</p>
                    <p className="text-[11px] text-mut">Publications & médias</p>
                  </div>
                </div>
                <input
                  type="checkbox"
                  checked={syncInstagram}
                  onChange={(e) => setSyncInstagram(e.target.checked)}
                  className="w-4 h-4 accent-[var(--acc)] cursor-pointer"
                />
              </label>

              <label
                className={`p-3.5 rounded-card border transition-colors cursor-pointer flex items-center justify-between ${
                  syncFacebook
                    ? "bg-hov border-ink dark:border-acc text-ink"
                    : "bg-app border-line text-mut"
                }`}
              >
                <div className="flex items-center gap-3">
                  <div className="w-8 h-8 rounded-ctl bg-wbg border border-line text-ink flex items-center justify-center">
                    <Facebook className="w-4 h-4" strokeWidth={1.9} />
                  </div>
                  <div>
                    <p className="text-[12px] font-bold text-ink">Facebook</p>
                    <p className="text-[11px] text-mut">Posts & liens partagés</p>
                  </div>
                </div>
                <input
                  type="checkbox"
                  checked={syncFacebook}
                  onChange={(e) => setSyncFacebook(e.target.checked)}
                  className="w-4 h-4 accent-[var(--acc)] cursor-pointer"
                />
              </label>
            </div>
          </div>

          {/* Sync execution block */}
          <div className="p-4 rounded-card bg-app border border-line space-y-4">
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
              <div>
                <h4 className="text-[13px] font-bold text-ink flex items-center gap-2">
                  <Sparkles className="w-4 h-4 text-ink dark:text-acc" strokeWidth={1.9} />
                  <span>Pipeline Automatique Intelligent</span>
                </h4>
                <p className="text-[12px] text-mut mt-1">
                  Détection des nouveaux liens, extraction de la légende, analyse Gemini, embedding 768d et stockage Firestore.
                </p>
              </div>

              <button
                type="button"
                onClick={handleStartSync}
                disabled={isSyncing || (!syncInstagram && !syncFacebook)}
                className="px-4 py-2.5 rounded-ctl bg-acc text-accink hover:opacity-90 font-bold text-[12px] flex items-center justify-center gap-2 transition-opacity cursor-pointer whitespace-nowrap disabled:opacity-50"
              >
                {isSyncing ? (
                  <>
                    <Loader2 className="w-4 h-4 animate-spin" strokeWidth={1.9} />
                    <span>Synchronisation en cours...</span>
                  </>
                ) : (
                  <>
                    <RefreshCw className="w-4 h-4" strokeWidth={1.9} />
                    <span>Lancer la synchronisation</span>
                  </>
                )}
              </button>
            </div>

            {isSyncing && (
              <div className="p-3.5 rounded-ctl bg-panel border border-line space-y-2.5">
                <div className="flex items-center justify-between text-[12px]">
                  <span className="font-semibold text-ink">{stepMessage}</span>
                  <span className="text-[11px] text-mut tabular-nums">{currentStep}/4</span>
                </div>
                <div className="w-full bg-wbg rounded-[4px] h-2 overflow-hidden">
                  <div
                    className="bg-acc h-2 transition-all duration-300 rounded-[4px]"
                    style={{ width: `${(currentStep / 4) * 100}%` }}
                  />
                </div>
              </div>
            )}

            {syncResult && (
              <div className="p-3.5 rounded-ctl bg-okbg border border-ok/30 space-y-1.5">
                <div className="flex items-center gap-2 text-ok font-bold text-[12px]">
                  <CheckCircle2 className="w-4 h-4" strokeWidth={1.9} />
                  <span>Synchronisation terminée avec succès !</span>
                </div>
                <p className="text-[12px] text-ink">
                  <strong>{syncResult.imported}</strong> nouveau
                  {syncResult.imported > 1 ? "x" : ""} lien
                  {syncResult.imported > 1 ? "s" : ""} analysé
                  {syncResult.imported > 1 ? "s" : ""} et enregistré
                  {syncResult.imported > 1 ? "s" : ""} dans votre bibliothèque Firestore.
                  {syncResult.skipped > 0 && (
                    <span className="text-mut ml-1">
                      ({syncResult.skipped} doublon{syncResult.skipped > 1 ? "s" : ""} ignoré
                      {syncResult.skipped > 1 ? "s" : ""})
                    </span>
                  )}
                </p>
              </div>
            )}
          </div>
        </div>

        {/* Footer */}
        <div className="px-6 py-3.5 border-t border-line bg-panel flex items-center justify-between">
          <span className="text-[12px] text-mut flex items-center gap-1.5">
            <ShieldCheck className="w-4 h-4 text-ok" strokeWidth={1.9} />
            Déduplication automatique par URL normalisée
          </span>
          <button
            type="button"
            onClick={onClose}
            className="px-4 py-2 rounded-ctl bg-wbg hover:bg-hov border border-line text-ink font-semibold text-[12px] transition-colors cursor-pointer"
          >
            Fermer
          </button>
        </div>
      </div>
    </div>
  );
}
