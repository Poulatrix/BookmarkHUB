import React, { useState } from "react";
import { useAuth } from "../context/AuthContext";
import { useTheme } from "../context/ThemeContext";
import {
  Sparkles,
  Mail,
  Lock,
  User,
  ArrowRight,
  ShieldCheck,
  Bookmark,
  Compass,
  Brain,
  Sun,
  Moon,
  Loader2,
} from "lucide-react";
import { PWAInstallButton } from "./PWAInstallButton";

export function AuthView() {
  const { signInWithEmail, signUpWithEmail, signInWithGoogle, signInDemo } = useAuth();
  const { theme, toggleTheme } = useTheme();
  const [isRegister, setIsRegister] = useState(false);
  const [name, setName] = useState("");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    setLoading(true);

    try {
      if (isRegister) {
        if (!name.trim()) {
          throw new Error("Veuillez saisir votre nom.");
        }
        if (password.length < 6) {
          throw new Error("Le mot de passe doit contenir au moins 6 caractères.");
        }
        await signUpWithEmail(email, password, name);
      } else {
        await signInWithEmail(email, password);
      }
    } catch (err: any) {
      console.error(err);
      let msg = "Une erreur est survenue lors de l'authentification.";
      if (
        err.code === "auth/invalid-credential" ||
        err.code === "auth/wrong-password" ||
        err.code === "auth/user-not-found"
      ) {
        msg = "Email ou mot de passe incorrect.";
      } else if (err.code === "auth/email-already-in-use") {
        msg = "Un compte existe déjà avec cette adresse email.";
      } else if (err.code === "auth/weak-password") {
        msg = "Le mot de passe est trop faible (6 caractères minimum).";
      } else if (err.message) {
        msg = err.message;
      }
      setError(msg);
    } finally {
      setLoading(false);
    }
  };

  const handleGoogleSignIn = async () => {
    setError(null);
    setLoading(true);
    try {
      await signInWithGoogle();
    } catch (err: any) {
      console.warn("Google sign-in err:", err);
      if (err.code === "auth/popup-blocked" || err.code === "auth/popup-closed-by-user") {
        setError(
          "Le pop-up d'authentification Google a été bloqué par votre navigateur. Vous pouvez vous connecter avec Email ou utiliser le mode Démo."
        );
      } else {
        setError("Connexion Google indisponible : " + (err.message || "erreur inconnue"));
      }
    } finally {
      setLoading(false);
    }
  };

  const handleDemoSignIn = async () => {
    setError(null);
    setLoading(true);
    try {
      await signInDemo();
    } catch (err: any) {
      setError("Erreur mode démo: " + err.message);
    } finally {
      setLoading(false);
    }
  };

  return (
    <div className="min-h-screen bg-app text-ink flex flex-col justify-center items-center px-4 py-12 relative transition-colors">
      {/* Top-right Actions */}
      <div className="fixed top-5 right-5 z-20 flex items-center gap-2">
        <PWAInstallButton variant="header" />
        <button
          type="button"
          onClick={toggleTheme}
          aria-label={theme === "dark" ? "Passer au mode clair" : "Passer au mode sombre"}
          className="px-3 py-2 rounded-ctl bg-panel border border-line text-[12px] font-semibold text-ink hover:bg-hov flex items-center gap-1.5 transition-colors cursor-pointer"
        >
          {theme === "dark" ? (
            <>
              <Sun className="w-4 h-4 text-acc" strokeWidth={1.9} />
              <span>Mode clair</span>
            </>
          ) : (
            <>
              <Moon className="w-4 h-4 text-ink" strokeWidth={1.9} />
              <span>Mode sombre</span>
            </>
          )}
        </button>
      </div>

      {/* Main card */}
      <div className="w-full max-w-md relative z-10">
        {/* Brand header */}
        <div className="text-center mb-7">
          <div className="inline-flex items-center justify-center w-12 h-12 rounded-ctl bg-acc text-accink mb-4">
            <Bookmark className="w-6 h-6" strokeWidth={2} />
          </div>
          <h1 className="text-[22px] font-extrabold tracking-[-0.02em] text-ink mb-1.5">
            Bookmark Manager IA
          </h1>
          <p className="text-mut text-[13px] max-w-sm mx-auto">
            Classement intelligent, résumés automatiques Gemini et recherche vectorielle 768d.
          </p>
        </div>

        {/* Auth form container */}
        <div className="bg-panel border border-line rounded-card p-6 sm:p-7">
          {/* Tab switcher */}
          <div className="flex bg-app p-1 rounded-ctl mb-6 border border-line">
            <button
              id="auth-tab-login"
              type="button"
              onClick={() => {
                setIsRegister(false);
                setError(null);
              }}
              className={`flex-1 py-2 text-[13px] rounded-[5px] transition-colors cursor-pointer ${
                !isRegister
                  ? "bg-acc text-accink font-bold"
                  : "text-mut hover:text-ink font-medium"
              }`}
            >
              Connexion
            </button>
            <button
              id="auth-tab-register"
              type="button"
              onClick={() => {
                setIsRegister(true);
                setError(null);
              }}
              className={`flex-1 py-2 text-[13px] rounded-[5px] transition-colors cursor-pointer ${
                isRegister
                  ? "bg-acc text-accink font-bold"
                  : "text-mut hover:text-ink font-medium"
              }`}
            >
              Créer un compte
            </button>
          </div>

          {error && (
            <div className="mb-5 p-3 rounded-ctl bg-kobg border border-ko/30 text-ko text-[12px] flex items-start gap-2">
              <span className="font-bold shrink-0">Erreur :</span>
              <span>{error}</span>
            </div>
          )}

          {/* Form */}
          <form onSubmit={handleSubmit} className="space-y-4">
            {isRegister && (
              <div>
                <label className="block text-[11px] font-bold text-mut mb-1.5 uppercase tracking-[0.06em]">
                  Nom d'affichage
                </label>
                <div className="relative">
                  <User
                    className="w-4 h-4 text-mut absolute left-3 top-1/2 -translate-y-1/2"
                    strokeWidth={1.9}
                  />
                  <input
                    id="auth-input-name"
                    type="text"
                    required
                    value={name}
                    onChange={(e) => setName(e.target.value)}
                    placeholder="Jean Dupont"
                    className="w-full pl-9 pr-3.5 py-2.5 bg-app border border-line rounded-ctl text-[13px] text-ink placeholder:text-mut focus:outline-none focus:border-ink dark:focus:border-acc transition-colors"
                  />
                </div>
              </div>
            )}

            <div>
              <label className="block text-[11px] font-bold text-mut mb-1.5 uppercase tracking-[0.06em]">
                Adresse Email
              </label>
              <div className="relative">
                <Mail
                  className="w-4 h-4 text-mut absolute left-3 top-1/2 -translate-y-1/2"
                  strokeWidth={1.9}
                />
                <input
                  id="auth-input-email"
                  type="email"
                  required
                  value={email}
                  onChange={(e) => setEmail(e.target.value)}
                  placeholder="nom@exemple.com"
                  className="w-full pl-9 pr-3.5 py-2.5 bg-app border border-line rounded-ctl text-[13px] text-ink placeholder:text-mut focus:outline-none focus:border-ink dark:focus:border-acc transition-colors"
                />
              </div>
            </div>

            <div>
              <label className="block text-[11px] font-bold text-mut mb-1.5 uppercase tracking-[0.06em]">
                Mot de passe
              </label>
              <div className="relative">
                <Lock
                  className="w-4 h-4 text-mut absolute left-3 top-1/2 -translate-y-1/2"
                  strokeWidth={1.9}
                />
                <input
                  id="auth-input-password"
                  type="password"
                  required
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                  placeholder="••••••••"
                  className="w-full pl-9 pr-3.5 py-2.5 bg-app border border-line rounded-ctl text-[13px] text-ink placeholder:text-mut focus:outline-none focus:border-ink dark:focus:border-acc transition-colors"
                />
              </div>
            </div>

            <button
              id="auth-submit-btn"
              type="submit"
              disabled={loading}
              className="w-full py-2.5 px-4 mt-2 bg-acc text-accink hover:opacity-90 font-bold rounded-ctl text-[13px] flex items-center justify-center gap-2 transition-opacity disabled:opacity-50 cursor-pointer"
            >
              {loading ? (
                <Loader2 className="w-4 h-4 animate-spin" strokeWidth={2} />
              ) : (
                <>
                  <span>{isRegister ? "Créer mon compte" : "Se connecter"}</span>
                  <ArrowRight className="w-4 h-4" strokeWidth={2} />
                </>
              )}
            </button>
          </form>

          {/* Divider */}
          <div className="relative my-5 text-center">
            <div className="absolute inset-0 flex items-center">
              <div className="w-full border-t border-line" />
            </div>
            <span className="relative px-3 bg-panel text-[11px] text-mut font-medium">
              Ou continuer avec
            </span>
          </div>

          {/* Alternative buttons */}
          <div className="space-y-2.5">
            <button
              id="auth-google-btn"
              type="button"
              onClick={handleGoogleSignIn}
              disabled={loading}
              className="w-full py-2.5 px-4 bg-wbg hover:bg-hov border border-line rounded-ctl text-[13px] font-semibold text-ink flex items-center justify-center gap-2.5 transition-colors disabled:opacity-50 cursor-pointer"
            >
              <svg className="w-4 h-4" viewBox="0 0 24 24">
                <path
                  fill="#EA4335"
                  d="M12 5c1.6 0 3 .6 4.1 1.7l3.1-3.1C17.3 1.8 14.8 1 12 1 7.4 1 3.5 3.6 1.6 7.4l3.7 2.9C6.2 7.3 8.9 5 12 5z"
                />
                <path
                  fill="#4285F4"
                  d="M23.5 12.3c0-.8-.1-1.6-.2-2.3H12v4.6h6.5c-.3 1.5-1.1 2.8-2.4 3.7l3.7 2.9c2.2-2 3.7-5 3.7-8.9z"
                />
                <path
                  fill="#FBBC05"
                  d="M5.3 14.7c-.2-.7-.4-1.4-.4-2.2s.2-1.5.4-2.2L1.6 7.4C.6 9.4 0 11.6 0 14s.6 4.6 1.6 6.6l3.7-2.9z"
                />
                <path
                  fill="#34A853"
                  d="M12 23c3.2 0 6-1.1 8-3l-3.7-2.9c-1.1.7-2.5 1.2-4.3 1.2-3.1 0-5.8-2.3-6.7-5.3L1.6 16C3.5 19.8 7.4 23 12 23z"
                />
              </svg>
              <span>Continuer avec Google</span>
            </button>

            <button
              id="auth-demo-btn"
              type="button"
              onClick={handleDemoSignIn}
              disabled={loading}
              className="w-full py-2.5 px-4 bg-wbg hover:bg-hov border border-line rounded-ctl text-[12px] font-semibold text-ink flex items-center justify-center gap-2 transition-colors cursor-pointer"
            >
              <Sparkles className="w-4 h-4" strokeWidth={1.9} />
              <span>Tester immédiatement (Mode Invité Démo)</span>
            </button>
          </div>
        </div>

        {/* Feature badge footer */}
        <div className="mt-6 grid grid-cols-3 gap-2 text-center text-[11px] text-mut">
          <div className="flex flex-col items-center gap-1">
            <Brain className="w-4 h-4 text-ink" strokeWidth={1.9} />
            <span>Gemini 3 Flash</span>
          </div>
          <div className="flex flex-col items-center gap-1">
            <Compass className="w-4 h-4 text-ink" strokeWidth={1.9} />
            <span>Embedding 768d</span>
          </div>
          <div className="flex flex-col items-center gap-1">
            <ShieldCheck className="w-4 h-4 text-ok" strokeWidth={1.9} />
            <span>Cloud Firestore</span>
          </div>
        </div>
      </div>
    </div>
  );
}
