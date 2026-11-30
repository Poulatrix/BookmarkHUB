import React, { useState, useEffect } from "react";
import {
  X,
  Lock,
  Unlock,
  ShieldCheck,
  ShieldOff,
  Loader2,
  AlertCircle,
  Eye,
  EyeOff,
} from "lucide-react";
import { SectionLock } from "../types";
import {
  setSectionPassword,
  removeSectionPassword,
  verifySectionPassword,
} from "../lib/sectionLockService";

export type SectionPasswordModalMode = "protect" | "unlock" | "manage";

interface SectionPasswordModalProps {
  isOpen: boolean;
  mode: SectionPasswordModalMode;
  userId: string;
  initialSectionName?: string;
  availableSections: string[];
  sectionLocks: SectionLock[];
  onClose: () => void;
  onUnlocked: (sectionName: string) => void;
  onLocked: (sectionName: string) => void;
  onProtected: (sectionName: string) => void;
  onUnprotected: (sectionName: string) => void;
}

export function SectionPasswordModal({
  isOpen,
  mode,
  userId,
  initialSectionName = "",
  availableSections,
  sectionLocks,
  onClose,
  onUnlocked,
  onLocked,
  onProtected,
  onUnprotected,
}: SectionPasswordModalProps) {
  const [sectionName, setSectionName] = useState(initialSectionName);
  const [password, setPassword] = useState("");
  const [confirmPassword, setConfirmPassword] = useState("");
  const [currentPassword, setCurrentPassword] = useState("");
  const [newPassword, setNewPassword] = useState("");
  const [showPassword, setShowPassword] = useState(false);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [manageAction, setManageAction] = useState<"relock" | "change" | "remove">("change");

  useEffect(() => {
    if (isOpen) {
      setSectionName(initialSectionName || availableSections[0] || "");
      setPassword("");
      setConfirmPassword("");
      setCurrentPassword("");
      setNewPassword("");
      setError(null);
      setShowPassword(false);
      setManageAction("change");
    }
  }, [isOpen, initialSectionName, availableSections, mode]);

  if (!isOpen) return null;

  const lockMap = new Map(sectionLocks.map((l) => [l.sectionName, l]));
  const unprotectedSections = availableSections.filter((s) => !lockMap.has(s));
  const currentLock = lockMap.get(sectionName);

  const handleProtectSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    const target = sectionName.trim();
    if (!target) {
      setError("Veuillez choisir ou saisir le nom d'une section.");
      return;
    }
    if (password.length < 4) {
      setError("Le mot de passe doit contenir au moins 4 caractères.");
      return;
    }
    if (password !== confirmPassword) {
      setError("Les mots de passe ne correspondent pas.");
      return;
    }

    setLoading(true);
    try {
      await setSectionPassword(userId, target, password);
      onProtected(target);
      onClose();
    } catch (err: any) {
      setError(err?.message || "Impossible de protéger cette section.");
    } finally {
      setLoading(false);
    }
  };

  const handleUnlockSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    if (!currentLock) {
      setError("Verrou introuvable pour cette section.");
      return;
    }
    if (!password) {
      setError("Veuillez saisir le mot de passe.");
      return;
    }

    setLoading(true);
    try {
      const ok = await verifySectionPassword(currentLock, password);
      if (!ok) {
        setError("Mot de passe incorrect.");
        return;
      }
      onUnlocked(currentLock.sectionName);
      onClose();
    } catch (err: any) {
      setError(err?.message || "Erreur lors de la vérification du mot de passe.");
    } finally {
      setLoading(false);
    }
  };

  const handleManageSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    if (!currentLock) return;

    if (manageAction === "relock") {
      onLocked(currentLock.sectionName);
      onClose();
      return;
    }

    if (!currentPassword) {
      setError("Veuillez saisir le mot de passe actuel.");
      return;
    }

    setLoading(true);
    try {
      const ok = await verifySectionPassword(currentLock, currentPassword);
      if (!ok) {
        setError("Le mot de passe actuel est incorrect.");
        return;
      }

      if (manageAction === "remove") {
        await removeSectionPassword(userId, currentLock.sectionName);
        onUnprotected(currentLock.sectionName);
        onClose();
      } else {
        if (newPassword.length < 4) {
          setError("Le nouveau mot de passe doit contenir au moins 4 caractères.");
          return;
        }
        await setSectionPassword(userId, currentLock.sectionName, newPassword);
        onClose();
      }
    } catch (err: any) {
      setError(err?.message || "Impossible de mettre à jour la protection.");
    } finally {
      setLoading(false);
    }
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-ink/45 dark:bg-black/75">
      <div className="w-full max-w-md bg-panel border border-line rounded-card overflow-hidden">
        {/* Header */}
        <div className="px-6 py-4 border-b border-line flex items-center justify-between">
          <div className="flex items-center gap-2.5">
            <div className="w-8 h-8 rounded-ctl bg-wbg border border-line text-ink flex items-center justify-center shrink-0">
              {mode === "unlock" ? (
                <Lock className="w-4 h-4" strokeWidth={1.9} />
              ) : (
                <ShieldCheck className="w-4 h-4" strokeWidth={1.9} />
              )}
            </div>
            <div>
              <h2 className="text-[14px] sm:text-[15px] font-bold text-ink">
                {mode === "protect"
                  ? "Protéger une section par mot de passe"
                  : mode === "unlock"
                  ? `Déverrouiller « ${sectionName} »`
                  : `Gérer la section « ${sectionName} »`}
              </h2>
              <p className="text-[11px] text-mut">
                {mode === "protect"
                  ? "Masquée du filtre « Toutes » et protégée par mot de passe"
                  : mode === "unlock"
                  ? "Saisissez le mot de passe pour afficher ses liens"
                  : "Verrouiller, modifier ou retirer la protection"}
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="p-1.5 text-mut hover:text-ink rounded-ctl hover:bg-hov cursor-pointer"
          >
            <X className="w-4 h-4" strokeWidth={1.9} />
          </button>
        </div>

        {/* Body */}
        <div className="p-6 space-y-4">
          {error && (
            <div className="p-3 rounded-ctl bg-kobg border border-ko/30 text-ko text-[12px] flex items-start gap-2">
              <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" strokeWidth={1.9} />
              <span>{error}</span>
            </div>
          )}

          {mode === "protect" && (
            <form onSubmit={handleProtectSubmit} className="space-y-4">
              <div>
                <label className="block text-[11px] font-bold text-mut uppercase tracking-[0.06em] mb-1.5">
                  Section à bloquer
                </label>
                {unprotectedSections.length > 0 && (
                  <div className="flex flex-wrap gap-1.5 mb-2">
                    {unprotectedSections.map((sec) => (
                      <button
                        key={sec}
                        type="button"
                        onClick={() => setSectionName(sec)}
                        className={`px-2.5 py-1 rounded-[5px] text-[12px] font-semibold border transition-colors cursor-pointer ${
                          sectionName === sec
                            ? "bg-acc text-accink border-acc"
                            : "bg-wbg border-line text-mut hover:text-ink hover:bg-hov"
                        }`}
                      >
                        {sec}
                      </button>
                    ))}
                  </div>
                )}
                <input
                  type="text"
                  required
                  value={sectionName}
                  onChange={(e) => setSectionName(e.target.value)}
                  placeholder="Nom de la section (ex : Privé, Finances...)"
                  className="w-full px-3.5 py-2 bg-app border border-line rounded-ctl text-[13px] text-ink placeholder:text-mut focus:outline-none focus:border-ink dark:focus:border-acc"
                />
              </div>

              <div>
                <label className="block text-[11px] font-bold text-mut uppercase tracking-[0.06em] mb-1.5">
                  Mot de passe (min. 4 caractères)
                </label>
                <div className="relative">
                  <input
                    type={showPassword ? "text" : "password"}
                    required
                    value={password}
                    onChange={(e) => setPassword(e.target.value)}
                    placeholder="••••••••"
                    className="w-full px-3.5 py-2 pr-10 bg-app border border-line rounded-ctl text-[13px] text-ink placeholder:text-mut focus:outline-none focus:border-ink dark:focus:border-acc"
                  />
                  <button
                    type="button"
                    onClick={() => setShowPassword((prev) => !prev)}
                    className="absolute right-3 top-1/2 -translate-y-1/2 text-mut hover:text-ink cursor-pointer"
                  >
                    {showPassword ? (
                      <EyeOff className="w-4 h-4" strokeWidth={1.9} />
                    ) : (
                      <Eye className="w-4 h-4" strokeWidth={1.9} />
                    )}
                  </button>
                </div>
              </div>

              <div>
                <label className="block text-[11px] font-bold text-mut uppercase tracking-[0.06em] mb-1.5">
                  Confirmer le mot de passe
                </label>
                <input
                  type={showPassword ? "text" : "password"}
                  required
                  value={confirmPassword}
                  onChange={(e) => setConfirmPassword(e.target.value)}
                  placeholder="••••••••"
                  className="w-full px-3.5 py-2 bg-app border border-line rounded-ctl text-[13px] text-ink placeholder:text-mut focus:outline-none focus:border-ink dark:focus:border-acc"
                />
              </div>

              <div className="pt-2 flex justify-end gap-2">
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
                  className="px-4 py-2 bg-acc text-accink hover:opacity-90 text-[12px] font-bold rounded-ctl flex items-center gap-1.5 whitespace-nowrap shrink-0 cursor-pointer"
                >
                  {loading ? (
                    <Loader2 className="w-3.5 h-3.5 animate-spin" strokeWidth={1.9} />
                  ) : (
                    <Lock className="w-3.5 h-3.5" strokeWidth={1.9} />
                  )}
                  <span>Protéger la section</span>
                </button>
              </div>
            </form>
          )}

          {mode === "unlock" && (
            <form onSubmit={handleUnlockSubmit} className="space-y-4">
              <div>
                <label className="block text-[11px] font-bold text-mut uppercase tracking-[0.06em] mb-1.5">
                  Mot de passe de la section « {sectionName} »
                </label>
                <div className="relative">
                  <input
                    type={showPassword ? "text" : "password"}
                    required
                    autoFocus
                    value={password}
                    onChange={(e) => setPassword(e.target.value)}
                    placeholder="Saisissez votre mot de passe..."
                    className="w-full px-3.5 py-2 pr-10 bg-app border border-line rounded-ctl text-[13px] text-ink placeholder:text-mut focus:outline-none focus:border-ink dark:focus:border-acc"
                  />
                  <button
                    type="button"
                    onClick={() => setShowPassword((prev) => !prev)}
                    className="absolute right-3 top-1/2 -translate-y-1/2 text-mut hover:text-ink cursor-pointer"
                  >
                    {showPassword ? (
                      <EyeOff className="w-4 h-4" strokeWidth={1.9} />
                    ) : (
                      <Eye className="w-4 h-4" strokeWidth={1.9} />
                    )}
                  </button>
                </div>
              </div>

              <div className="pt-2 flex justify-end gap-2">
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
                  className="px-4 py-2 bg-acc text-accink hover:opacity-90 text-[12px] font-bold rounded-ctl flex items-center gap-1.5 whitespace-nowrap shrink-0 cursor-pointer"
                >
                  {loading ? (
                    <Loader2 className="w-3.5 h-3.5 animate-spin" strokeWidth={1.9} />
                  ) : (
                    <Unlock className="w-3.5 h-3.5" strokeWidth={1.9} />
                  )}
                  <span>Déverrouiller</span>
                </button>
              </div>
            </form>
          )}

          {mode === "manage" && (
            <form onSubmit={handleManageSubmit} className="space-y-4">
              <div className="grid grid-cols-3 gap-1 p-1 bg-app rounded-ctl border border-line">
                <button
                  type="button"
                  onClick={() => {
                    setManageAction("relock");
                    setError(null);
                  }}
                  className={`py-1.5 px-2 rounded-[5px] text-[11px] font-semibold transition-colors cursor-pointer ${
                    manageAction === "relock"
                      ? "bg-acc text-accink"
                      : "text-mut hover:text-ink"
                  }`}
                >
                  Verrouiller
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setManageAction("change");
                    setError(null);
                  }}
                  className={`py-1.5 px-2 rounded-[5px] text-[11px] font-semibold transition-colors cursor-pointer ${
                    manageAction === "change"
                      ? "bg-acc text-accink"
                      : "text-mut hover:text-ink"
                  }`}
                >
                  Changer mot de passe
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setManageAction("remove");
                    setError(null);
                  }}
                  className={`py-1.5 px-2 rounded-[5px] text-[11px] font-semibold transition-colors cursor-pointer ${
                    manageAction === "remove"
                      ? "bg-ko text-white"
                      : "text-mut hover:text-ko"
                  }`}
                >
                  Retirer verrou
                </button>
              </div>

              {manageAction === "relock" ? (
                <p className="text-[12px] text-ink leading-relaxed">
                  La section <strong>{sectionName}</strong> sera immédiatement reverrouillée et ses liens ne seront plus visibles sans ressaisir le mot de passe.
                </p>
              ) : (
                <>
                  <div>
                    <label className="block text-[11px] font-bold text-mut uppercase tracking-[0.06em] mb-1.5">
                      Mot de passe actuel
                    </label>
                    <input
                      type="password"
                      required
                      value={currentPassword}
                      onChange={(e) => setCurrentPassword(e.target.value)}
                      placeholder="••••••••"
                      className="w-full px-3.5 py-2 bg-app border border-line rounded-ctl text-[13px] text-ink placeholder:text-mut focus:outline-none focus:border-ink dark:focus:border-acc"
                    />
                  </div>

                  {manageAction === "change" && (
                    <div>
                      <label className="block text-[11px] font-bold text-mut uppercase tracking-[0.06em] mb-1.5">
                        Nouveau mot de passe (min. 4 caractères)
                      </label>
                      <input
                        type="password"
                        required
                        value={newPassword}
                        onChange={(e) => setNewPassword(e.target.value)}
                        placeholder="••••••••"
                        className="w-full px-3.5 py-2 bg-app border border-line rounded-ctl text-[13px] text-ink placeholder:text-mut focus:outline-none focus:border-ink dark:focus:border-acc"
                      />
                    </div>
                  )}
                </>
              )}

              <div className="pt-2 flex justify-end gap-2">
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
                  className={`px-4 py-2 text-[12px] font-bold rounded-ctl flex items-center gap-1.5 whitespace-nowrap shrink-0 cursor-pointer ${
                    manageAction === "remove"
                      ? "bg-ko text-white hover:opacity-90"
                      : "bg-acc text-accink hover:opacity-90"
                  }`}
                >
                  {loading ? (
                    <Loader2 className="w-3.5 h-3.5 animate-spin" strokeWidth={1.9} />
                  ) : manageAction === "remove" ? (
                    <ShieldOff className="w-3.5 h-3.5" strokeWidth={1.9} />
                  ) : (
                    <Lock className="w-3.5 h-3.5" strokeWidth={1.9} />
                  )}
                  <span>
                    {manageAction === "relock"
                      ? "Verrouiller maintenant"
                      : manageAction === "remove"
                      ? "Retirer la protection"
                      : "Mettre à jour"}
                  </span>
                </button>
              </div>
            </form>
          )}
        </div>
      </div>
    </div>
  );
}
