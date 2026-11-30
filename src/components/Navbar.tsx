import React from "react";
import { useAuth } from "../context/AuthContext";
import {
  Bookmark,
  Plus,
  Sparkles,
  LogOut,
  MessageSquareText,
  Laptop,
  Share2,
} from "lucide-react";

interface NavbarProps {
  onOpenAddModal: () => void;
  onOpenAskAi: () => void;
  onOpenExtensionModal: () => void;
  onOpenMetaModal: () => void;
  totalBookmarks: number;
}

export function Navbar({
  onOpenAddModal,
  onOpenAskAi,
  onOpenExtensionModal,
  onOpenMetaModal,
  totalBookmarks,
}: NavbarProps) {
  const { user, logout } = useAuth();

  return (
    <header className="sticky top-0 z-30 bg-panel border-b border-line transition-colors">
      <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 h-16 flex items-center justify-between gap-4">
        <div className="flex items-center gap-3">
          <div className="w-9 h-9 rounded-ctl bg-acc text-accink flex items-center justify-center">
            <Bookmark className="w-4 h-4" strokeWidth={2} />
          </div>
          <div>
            <div className="flex items-center gap-2">
              <span className="font-extrabold text-ink text-[15px] tracking-tight">
                Bookmark Manager
              </span>
              <span className="px-1.5 py-0.5 text-[10px] font-bold uppercase tracking-wider rounded-[5px] bg-wbg text-ink border border-line">
                IA
              </span>
            </div>
            <p className="text-[11px] text-mut hidden sm:block tabular-nums">
              {totalBookmarks} ressource{totalBookmarks > 1 ? "s" : ""} indexée
              {totalBookmarks > 1 ? "s" : ""}
            </p>
          </div>
        </div>

        <div className="flex items-center gap-2">
          <button
            id="nav-extension-btn"
            type="button"
            onClick={onOpenExtensionModal}
            className="flex items-center gap-1.5 px-3 py-2 text-[12px] font-semibold rounded-ctl bg-wbg hover:bg-hov text-ink border border-line transition-colors cursor-pointer"
          >
            <Laptop className="w-4 h-4" strokeWidth={1.9} />
            <span className="hidden lg:inline">Extension Chrome</span>
          </button>

          <button
            id="nav-meta-sync-btn"
            type="button"
            onClick={onOpenMetaModal}
            className="flex items-center gap-1.5 px-3 py-2 text-[12px] font-semibold rounded-ctl bg-wbg hover:bg-hov text-ink border border-line transition-colors cursor-pointer"
          >
            <Share2 className="w-4 h-4" strokeWidth={1.9} />
            <span className="hidden lg:inline">Import Meta</span>
          </button>

          <button
            id="nav-ask-ai-btn"
            type="button"
            onClick={onOpenAskAi}
            className="flex items-center gap-1.5 px-3 py-2 text-[12px] font-semibold rounded-ctl bg-panel hover:bg-hov text-ink border border-line transition-colors cursor-pointer"
          >
            <MessageSquareText className="w-4 h-4" strokeWidth={1.9} />
            <span className="hidden md:inline">Demander à l'IA</span>
            <Sparkles className="w-3.5 h-3.5" strokeWidth={1.9} />
          </button>

          <button
            id="nav-add-link-btn"
            type="button"
            onClick={onOpenAddModal}
            className="flex items-center gap-1.5 px-3.5 py-2 text-[12px] font-bold rounded-ctl bg-acc text-accink hover:opacity-90 transition-opacity cursor-pointer"
          >
            <Plus className="w-4 h-4" strokeWidth={2} />
            <span>Nouveau Lien</span>
          </button>

          <div className="flex items-center gap-2 pl-2 border-l border-line">
            <div className="w-8 h-8 rounded-ctl bg-wbg border border-line flex items-center justify-center text-[11px] font-bold text-ink">
              {user?.displayName ? user.displayName.slice(0, 2).toUpperCase() : "U"}
            </div>
            <div className="hidden xl:block text-left">
              <p className="text-[12px] font-semibold text-ink truncate max-w-[120px]">
                {user?.displayName || "Utilisateur"}
              </p>
              <p className="text-[10px] text-mut truncate max-w-[120px]">
                {user?.isAnonymous ? "Session démo" : user?.email}
              </p>
            </div>
            <button
              id="nav-logout-btn"
              type="button"
              onClick={logout}
              className="p-2 text-mut hover:text-ko hover:bg-kobg rounded-ctl transition-colors cursor-pointer"
              title="Déconnexion"
            >
              <LogOut className="w-4 h-4" strokeWidth={1.9} />
            </button>
          </div>
        </div>
      </div>
    </header>
  );
}
