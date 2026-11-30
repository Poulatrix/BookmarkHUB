import React, { useState } from "react";
import JSZip from "jszip";
import {
  X,
  Download,
  Check,
  Copy,
  Laptop,
  Sparkles,
  ShieldCheck,
  Send,
  Loader2,
  AlertCircle,
} from "lucide-react";
import { useAuth } from "../context/AuthContext";
import { addBookmarkToFirestore } from "../lib/bookmarkService";
import { Bookmark } from "../types";
import { findDuplicateBookmark } from "../lib/urlUtils";

interface ChromeExtensionModalProps {
  isOpen: boolean;
  onClose: () => void;
  onBookmarkAdded?: () => void;
  existingBookmarks?: Bookmark[];
}

export function ChromeExtensionModal({
  isOpen,
  onClose,
  onBookmarkAdded,
  existingBookmarks = [],
}: ChromeExtensionModalProps) {
  const { user } = useAuth();
  const [copiedField, setCopiedField] = useState<string | null>(null);
  const [isDownloading, setIsDownloading] = useState(false);
  const [activeTab, setActiveTab] = useState<"install" | "simulator">("install");

  const [simUrl, setSimUrl] = useState("https://react.dev/blog/2024/02/15/react-19");
  const [simTitle, setSimTitle] = useState("React 19 Release Candidate & Features");
  const [simDesc, setSimDesc] = useState(
    "Explore the new features in React 19: Actions, Server Actions, useOptimistic, useActionState, and Document Metadata."
  );
  const [simCategory, setSimCategory] = useState("Tech & Dév");
  const [simTags, setSimTags] = useState("react, frontend, javascript");
  const [simFavorite, setSimFavorite] = useState(true);
  const [isSimSaving, setIsSimSaving] = useState(false);
  const [simFeedback, setSimFeedback] = useState<{
    kind: "success" | "duplicate" | "error";
    text: string;
  } | null>(null);

  if (!isOpen) return null;

  const appUrl = typeof window !== "undefined" ? window.location.origin : "http://localhost:3000";
  const userId = user?.uid || "";

  const copyToClipboard = (text: string, field: string) => {
    navigator.clipboard.writeText(text);
    setCopiedField(field);
    setTimeout(() => setCopiedField(null), 2000);
  };

  const handleDownloadZip = async () => {
    setIsDownloading(true);
    try {
      const zip = new JSZip();

      const files = [
        "manifest.json",
        "popup.html",
        "popup.js",
        "background.js",
        "styles.css",
        "icon16.png",
        "icon48.png",
        "icon128.png",
      ];

      for (const fileName of files) {
        const res = await fetch(`/chrome-extension/${fileName}`);
        if (res.ok) {
          if (fileName.endsWith(".png")) {
            const blob = await res.blob();
            zip.file(fileName, blob);
          } else if (fileName === "popup.js") {
            const text = await res.text();
            const customized = text
              .replace('const PRECONFIG_APP_URL = "";', `const PRECONFIG_APP_URL = "${appUrl}";`)
              .replace('const PRECONFIG_USER_ID = "";', `const PRECONFIG_USER_ID = "${userId}";`);
            zip.file(fileName, customized);
          } else {
            const text = await res.text();
            zip.file(fileName, text);
          }
        }
      }

      zip.file(
        "config.json",
        JSON.stringify(
          {
            appUrl,
            userId,
            appName: "Bookmark Manager IA",
            installedAt: new Date().toISOString(),
          },
          null,
          2
        )
      );

      const readme = `Bookmark Manager IA — Extension Google Chrome (Manifest V3)
=============================================================

GUIDE D'INSTALLATION :
1. Décompressez cette archive ZIP dans un dossier sur votre disque (ex: "bookmark-extension").
2. Ouvrez Google Chrome et tapez dans la barre d'adresse :
   chrome://extensions
3. Activez l'interrupteur "Mode développeur" (en haut à droite).
4. Cliquez sur le bouton "Charger l'extension non empaquetée" (en haut à gauche).
5. Sélectionnez le dossier contenant les fichiers décompressés (celui avec manifest.json).

CONFIGURATION :
- URL de l'application : ${appUrl}
- Identifiant Utilisateur : ${userId}

Une fois installée, cliquez sur l'icône de l'extension pour sauvegarder et analyser n'importe quelle page web !
`;
      zip.file("README.txt", readme);

      const content = await zip.generateAsync({ type: "blob" });
      const downloadUrl = URL.createObjectURL(content);
      const a = document.createElement("a");
      a.href = downloadUrl;
      a.download = "bookmark-manager-ia-chrome-extension.zip";
      a.click();
      URL.revokeObjectURL(downloadUrl);
    } catch (err) {
      console.error("Erreur lors de la génération du ZIP:", err);
    } finally {
      setIsDownloading(false);
    }
  };

  const handleSimulatorSave = async () => {
    if (!user) return;
    setIsSimSaving(true);
    setSimFeedback(null);

    try {
      const preDup = findDuplicateBookmark(simUrl, existingBookmarks);
      if (preDup) {
        setSimFeedback({
          kind: "duplicate",
          text: `Doublon détecté : ce lien est déjà enregistré sous « ${preDup.title} » (section ${preDup.categoryName || "Général"}). Aucun doublon ajouté.`,
        });
        return;
      }

      const response = await fetch("/api/extension/clip", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          userId: user.uid,
          url: simUrl,
          title: simTitle,
          description: simDesc,
          categoryName: simCategory,
          tags: simTags
            .split(",")
            .map((t) => t.trim().toLowerCase())
            .filter(Boolean),
          favorite: simFavorite,
          source: "chrome_extension",
        }),
      });

      if (!response.ok) {
        throw new Error("Erreur de sauvegarde de l'extension.");
      }

      const analyzed = await response.json();

      const canonicalDup = findDuplicateBookmark(analyzed.url, existingBookmarks);
      if (canonicalDup) {
        setSimFeedback({
          kind: "duplicate",
          text: `Doublon détecté : cette URL canonique existe déjà sous « ${canonicalDup.title} » (section ${canonicalDup.categoryName || "Général"}).`,
        });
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
        source: "chrome_extension",
        favorite: analyzed.favorite,
        notes: "Capturé via le simulateur d'extension Chrome.",
      });

      setSimFeedback({
        kind: "success",
        text: "Page capturée, analysée par Gemini et enregistrée dans Firestore !",
      });
      if (onBookmarkAdded) onBookmarkAdded();
    } catch (err: any) {
      setSimFeedback({
        kind: "error",
        text: `Erreur : ${err.message || "Impossible de sauvegarder."}`,
      });
    } finally {
      setIsSimSaving(false);
    }
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-ink/45 dark:bg-black/75">
      <div className="bg-panel border border-line rounded-card max-w-2xl w-full max-h-[90vh] flex flex-col overflow-hidden">
        {/* Modal Header */}
        <div className="flex items-center justify-between px-6 py-4 border-b border-line bg-panel">
          <div className="flex items-center gap-3">
            <div className="w-9 h-9 rounded-ctl bg-acc text-accink flex items-center justify-center shrink-0">
              <Laptop className="w-4 h-4" strokeWidth={1.9} />
            </div>
            <div>
              <div className="flex items-center gap-2">
                <h2 className="text-[15px] font-bold text-ink">Extension Google Chrome</h2>
                <span className="text-[10px] uppercase font-bold px-2 py-0.5 rounded-[5px] bg-okbg text-ok border border-ok/30">
                  Manifest V3
                </span>
              </div>
              <p className="text-[11px] text-mut">
                Capturez l'URL, le titre et la description en 1 clic depuis votre navigateur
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

        {/* Tab switch */}
        <div className="flex items-center gap-2 px-6 pt-3 border-b border-line bg-app">
          <button
            type="button"
            onClick={() => setActiveTab("install")}
            className={`pb-2.5 text-[12px] font-bold border-b-2 transition-colors flex items-center gap-1.5 cursor-pointer ${
              activeTab === "install"
                ? "border-ink dark:border-acc text-ink"
                : "border-transparent text-mut hover:text-ink"
            }`}
          >
            <Download className="w-3.5 h-3.5" strokeWidth={1.9} />
            <span>Guide d'installation & Téléchargement</span>
          </button>
          <button
            type="button"
            onClick={() => setActiveTab("simulator")}
            className={`pb-2.5 text-[12px] font-bold border-b-2 transition-colors flex items-center gap-1.5 cursor-pointer ${
              activeTab === "simulator"
                ? "border-ink dark:border-acc text-ink"
                : "border-transparent text-mut hover:text-ink"
            }`}
          >
            <Sparkles className="w-3.5 h-3.5" strokeWidth={1.9} />
            <span>Simulateur Popup en direct</span>
          </button>
        </div>

        {/* Modal Body */}
        <div className="p-6 overflow-y-auto space-y-5 text-[13px] text-ink flex-1">
          {activeTab === "install" ? (
            <>
              {/* Download CTA Card */}
              <div className="p-5 rounded-card bg-app border border-line flex flex-col sm:flex-row items-center justify-between gap-4">
                <div className="space-y-1 text-center sm:text-left">
                  <h3 className="font-bold text-ink text-[14px]">
                    Package d'extension prêt à l'emploi
                  </h3>
                  <p className="text-[12px] text-mut">
                    Contient <code className="font-semibold text-ink">manifest.json</code> (V3), popup interactif, service worker et scripts de capture.
                  </p>
                </div>
                <button
                  type="button"
                  onClick={handleDownloadZip}
                  disabled={isDownloading}
                  className="w-full sm:w-auto px-4 py-2 rounded-ctl bg-acc text-accink hover:opacity-90 font-bold text-[12px] flex items-center justify-center gap-2 transition-opacity cursor-pointer whitespace-nowrap"
                >
                  {isDownloading ? (
                    <>
                      <Loader2 className="w-4 h-4 animate-spin" strokeWidth={1.9} />
                      <span>Génération du ZIP...</span>
                    </>
                  ) : (
                    <>
                      <Download className="w-4 h-4" strokeWidth={1.9} />
                      <span>Télécharger (.ZIP)</span>
                    </>
                  )}
                </button>
              </div>

              {/* Credentials to copy */}
              <div className="space-y-2.5">
                <h4 className="text-[11px] font-bold text-mut uppercase tracking-[0.06em]">
                  Paramètres de synchronisation de votre compte
                </h4>
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  <div className="p-3 bg-app border border-line rounded-ctl flex items-center justify-between gap-2">
                    <div className="overflow-hidden">
                      <p className="text-[10px] text-mut font-semibold">URL de l'application</p>
                      <p className="text-[12px] text-ink truncate">{appUrl}</p>
                    </div>
                    <button
                      type="button"
                      onClick={() => copyToClipboard(appUrl, "url")}
                      className="p-1.5 rounded-ctl hover:bg-hov text-mut hover:text-ink cursor-pointer"
                      title="Copier l'URL"
                    >
                      {copiedField === "url" ? (
                        <Check className="w-3.5 h-3.5 text-ok" strokeWidth={1.9} />
                      ) : (
                        <Copy className="w-3.5 h-3.5" strokeWidth={1.9} />
                      )}
                    </button>
                  </div>

                  <div className="p-3 bg-app border border-line rounded-ctl flex items-center justify-between gap-2">
                    <div className="overflow-hidden">
                      <p className="text-[10px] text-mut font-semibold">Votre Identifiant (UID)</p>
                      <p className="text-[12px] text-ink truncate">{userId || "Session active"}</p>
                    </div>
                    <button
                      type="button"
                      onClick={() => copyToClipboard(userId, "uid")}
                      className="p-1.5 rounded-ctl hover:bg-hov text-mut hover:text-ink cursor-pointer"
                      title="Copier l'UID"
                    >
                      {copiedField === "uid" ? (
                        <Check className="w-3.5 h-3.5 text-ok" strokeWidth={1.9} />
                      ) : (
                        <Copy className="w-3.5 h-3.5" strokeWidth={1.9} />
                      )}
                    </button>
                  </div>
                </div>
              </div>

              {/* Installation steps */}
              <div className="space-y-2.5 pt-1">
                <h4 className="text-[11px] font-bold text-mut uppercase tracking-[0.06em]">
                  Installation en 3 étapes simples dans Google Chrome
                </h4>
                <ol className="space-y-2.5">
                  <li className="flex items-start gap-3 p-3 rounded-card bg-app border border-line">
                    <span className="w-6 h-6 rounded-[5px] bg-acc text-accink flex items-center justify-center text-[11px] font-bold shrink-0 mt-0.5 tabular-nums">
                      1
                    </span>
                    <div>
                      <p className="text-[12px] font-bold text-ink">Décompressez l'archive ZIP</p>
                      <p className="text-[12px] text-mut mt-0.5">
                        Extrayez le fichier <code className="text-ink font-medium">bookmark-manager-ia-chrome-extension.zip</code> dans un dossier sur votre ordinateur.
                      </p>
                    </div>
                  </li>

                  <li className="flex items-start gap-3 p-3 rounded-card bg-app border border-line">
                    <span className="w-6 h-6 rounded-[5px] bg-acc text-accink flex items-center justify-center text-[11px] font-bold shrink-0 mt-0.5 tabular-nums">
                      2
                    </span>
                    <div>
                      <p className="text-[12px] font-bold text-ink">
                        Ouvrez la page des extensions Google Chrome
                      </p>
                      <p className="text-[12px] text-mut mt-0.5">
                        Accédez à <code className="text-ink font-medium">chrome://extensions</code> dans votre navigateur et activez l'interrupteur <strong>Mode développeur</strong> en haut à droite.
                      </p>
                    </div>
                  </li>

                  <li className="flex items-start gap-3 p-3 rounded-card bg-app border border-line">
                    <span className="w-6 h-6 rounded-[5px] bg-acc text-accink flex items-center justify-center text-[11px] font-bold shrink-0 mt-0.5 tabular-nums">
                      3
                    </span>
                    <div>
                      <p className="text-[12px] font-bold text-ink">
                        Chargez le dossier non empaqueté
                      </p>
                      <p className="text-[12px] text-mut mt-0.5">
                        Cliquez sur <strong>"Charger l'extension non empaquetée"</strong> en haut à gauche et sélectionnez le dossier décompressé.
                      </p>
                    </div>
                  </li>
                </ol>
              </div>
            </>
          ) : (
            <div className="space-y-4">
              <div className="p-3 bg-app border border-line rounded-ctl text-[12px] text-mut flex items-center gap-2">
                <Sparkles className="w-4 h-4 text-ink dark:text-acc shrink-0" strokeWidth={1.9} />
                <span>
                  Ce simulateur reproduit fidèlement le comportement du popup de l'extension Google Chrome.
                </span>
              </div>

              <div className="max-w-md mx-auto bg-app border border-line rounded-card p-4 space-y-3">
                <div className="flex items-center justify-between pb-3 border-b border-line">
                  <div className="flex items-center gap-2">
                    <div className="w-6 h-6 rounded-[5px] bg-acc text-accink flex items-center justify-center text-[11px] font-extrabold">
                      B
                    </div>
                    <span className="text-[12px] font-bold text-ink">Bookmark Manager IA</span>
                  </div>
                  <span className="text-[10px] font-bold px-2 py-0.5 rounded-[5px] bg-okbg text-ok border border-ok/30">
                    Connecté
                  </span>
                </div>

                <div>
                  <label className="text-[11px] font-semibold text-mut block mb-1">
                    URL de la page active
                  </label>
                  <input
                    type="text"
                    value={simUrl}
                    onChange={(e) => setSimUrl(e.target.value)}
                    className="w-full px-3 py-1.5 bg-panel border border-line rounded-ctl text-[12px] text-ink focus:outline-none focus:border-ink dark:focus:border-acc"
                  />
                </div>

                <div>
                  <label className="text-[11px] font-semibold text-mut block mb-1">
                    Titre de la ressource (OpenGraph)
                  </label>
                  <input
                    type="text"
                    value={simTitle}
                    onChange={(e) => setSimTitle(e.target.value)}
                    className="w-full px-3 py-1.5 bg-panel border border-line rounded-ctl text-[12px] text-ink focus:outline-none focus:border-ink dark:focus:border-acc"
                  />
                </div>

                <div>
                  <label className="text-[11px] font-semibold text-mut block mb-1">
                    Description extraite
                  </label>
                  <textarea
                    rows={2}
                    value={simDesc}
                    onChange={(e) => setSimDesc(e.target.value)}
                    className="w-full px-3 py-1.5 bg-panel border border-line rounded-ctl text-[12px] text-ink focus:outline-none focus:border-ink dark:focus:border-acc"
                  />
                </div>

                <div className="grid grid-cols-2 gap-2">
                  <div>
                    <label className="text-[11px] font-semibold text-mut block mb-1">Catégorie</label>
                    <select
                      value={simCategory}
                      onChange={(e) => setSimCategory(e.target.value)}
                      className="w-full px-2.5 py-1.5 bg-panel border border-line rounded-ctl text-[12px] text-ink"
                    >
                      <option value="Tech & Dév">Tech & Dév</option>
                      <option value="IA & Data">IA & Data</option>
                      <option value="Design & UX">Design & UX</option>
                      <option value="Productivité & Outils">Productivité & Outils</option>
                      <option value="Business & Finance">Business & Finance</option>
                      <option value="Veille & Ressources">Veille & Ressources</option>
                    </select>
                  </div>

                  <div className="flex items-center pt-5">
                    <label className="flex items-center gap-2 cursor-pointer text-[12px] text-ink">
                      <input
                        type="checkbox"
                        checked={simFavorite}
                        onChange={(e) => setSimFavorite(e.target.checked)}
                        className="accent-[var(--acc)]"
                      />
                      <span>Favori</span>
                    </label>
                  </div>
                </div>

                <div>
                  <label className="text-[11px] font-semibold text-mut block mb-1">
                    Tags (séparés par virgules)
                  </label>
                  <input
                    type="text"
                    value={simTags}
                    onChange={(e) => setSimTags(e.target.value)}
                    className="w-full px-3 py-1.5 bg-panel border border-line rounded-ctl text-[12px] text-ink focus:outline-none focus:border-ink dark:focus:border-acc"
                  />
                </div>

                <button
                  type="button"
                  onClick={handleSimulatorSave}
                  disabled={isSimSaving}
                  className="w-full py-2 px-4 rounded-ctl bg-acc text-accink hover:opacity-90 font-bold text-[12px] flex items-center justify-center gap-2 transition-opacity cursor-pointer"
                >
                  {isSimSaving ? (
                    <>
                      <Loader2 className="w-4 h-4 animate-spin" strokeWidth={1.9} />
                      <span>Analyse IA en cours...</span>
                    </>
                  ) : (
                    <>
                      <Send className="w-3.5 h-3.5" strokeWidth={1.9} />
                      <span>Enregistrer & Analyser avec l'IA</span>
                    </>
                  )}
                </button>

                {simFeedback && (
                  <div
                    className={`p-2.5 rounded-ctl text-[12px] flex items-start gap-2 border ${
                      simFeedback.kind === "success"
                        ? "bg-okbg border-ok/30 text-ok"
                        : simFeedback.kind === "duplicate"
                        ? "bg-wbg border-line text-ink"
                        : "bg-kobg border-ko/30 text-ko"
                    }`}
                  >
                    {simFeedback.kind === "success" ? (
                      <Check className="w-4 h-4 shrink-0 mt-0.5" strokeWidth={1.9} />
                    ) : (
                      <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" strokeWidth={1.9} />
                    )}
                    <span>{simFeedback.text}</span>
                  </div>
                )}
              </div>
            </div>
          )}
        </div>

        {/* Modal Footer */}
        <div className="px-6 py-3.5 border-t border-line bg-panel flex items-center justify-between">
          <span className="text-[12px] text-mut flex items-center gap-1.5">
            <ShieldCheck className="w-4 h-4 text-ok" strokeWidth={1.9} />
            Conforme Google Chrome Web Store & Manifest V3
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
