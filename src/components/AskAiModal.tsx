import React, { useState } from "react";
import { X, Sparkles, Send, Bot, User, ExternalLink, Loader2 } from "lucide-react";
import { Bookmark } from "../types";

interface AskAiModalProps {
  isOpen: boolean;
  onClose: () => void;
  bookmarks: Bookmark[];
}

interface Message {
  role: "user" | "assistant";
  content: string;
}

export function AskAiModal({ isOpen, onClose, bookmarks }: AskAiModalProps) {
  const [question, setQuestion] = useState("");
  const [messages, setMessages] = useState<Message[]>([
    {
      role: "assistant",
      content: `Bonjour ! Je suis votre assistant de recherche IA alimenté par Gemini 3 Flash. J'ai accès à vos ${bookmarks.length} liens enregistrés. Posez-moi une question, demandez des recommandations ou une synthèse thématique sur votre bibliothèque !`,
    },
  ]);
  const [loading, setLoading] = useState(false);

  if (!isOpen) return null;

  const handleSend = async (customPrompt?: string) => {
    const promptToSend = customPrompt || question;
    if (!promptToSend.trim() || loading) return;

    const newMessages: Message[] = [...messages, { role: "user", content: promptToSend }];
    setMessages(newMessages);
    setQuestion("");
    setLoading(true);

    try {
      const res = await fetch("/api/ask-bookmarks", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          question: promptToSend,
          bookmarks: bookmarks.map((b) => ({
            id: b.id,
            title: b.title,
            url: b.url,
            summary: b.summary,
            categoryName: b.categoryName,
            tags: b.tags,
          })),
        }),
      });

      if (!res.ok) {
        const errData = await res.json().catch(() => ({}));
        throw new Error(errData.error || "Échec de la réponse de l'assistant.");
      }

      const data = await res.json();
      setMessages([...newMessages, { role: "assistant", content: data.answer }]);
    } catch (err: any) {
      setMessages([
        ...newMessages,
        {
          role: "assistant",
          content:
            "Désolé, une erreur est survenue lors de l'analyse avec Gemini : " +
            (err.message || "Erreur serveur"),
        },
      ]);
    } finally {
      setLoading(false);
    }
  };

  const suggestions = [
    "Quelles sont les meilleures ressources que j'ai sauvegardées ?",
    "Qu'ai-je de répertorié sur le développement ou la tech ?",
    "Résume les sujets abordés dans mes liens récents",
  ];

  const renderMessageContent = (content: string) => {
    const parts = [];
    const linkRegex = /\[([^\]]+)\]\((https?:\/\/[^\s)]+)\)/g;
    let lastIndex = 0;
    let match;

    while ((match = linkRegex.exec(content)) !== null) {
      if (match.index > lastIndex) {
        parts.push(content.slice(lastIndex, match.index));
      }
      parts.push(
        <a
          key={match.index}
          href={match[2]}
          target="_blank"
          rel="noopener noreferrer"
          className="inline-flex items-center gap-1 font-bold underline underline-offset-2 mx-1 hover:opacity-80"
        >
          <span>{match[1]}</span>
          <ExternalLink className="w-3 h-3" strokeWidth={1.9} />
        </a>
      );
      lastIndex = match.index + match[0].length;
    }
    if (lastIndex < content.length) {
      parts.push(content.slice(lastIndex));
    }

    return (
      <div className="whitespace-pre-wrap leading-relaxed text-[13px]">
        {parts.map((part, i) => (
          <React.Fragment key={i}>{part}</React.Fragment>
        ))}
      </div>
    );
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-ink/45 dark:bg-black/75">
      <div className="w-full max-w-2xl bg-panel border border-line rounded-card overflow-hidden flex flex-col h-[650px] max-h-[90vh]">
        {/* Header */}
        <div className="px-6 py-4 border-b border-line flex items-center justify-between bg-panel">
          <div className="flex items-center gap-2.5">
            <div className="w-8 h-8 rounded-ctl bg-acc text-accink flex items-center justify-center shrink-0">
              <Sparkles className="w-4 h-4" strokeWidth={1.9} />
            </div>
            <div>
              <h2 className="text-[15px] font-bold text-ink">Assistant IA Bibliothèque</h2>
              <p className="text-[11px] text-mut">
                Interrogez vos {bookmarks.length} favoris sauvegardés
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

        {/* Message feed */}
        <div className="flex-1 p-5 overflow-y-auto space-y-4 bg-app">
          {messages.map((msg, idx) => (
            <div
              key={idx}
              className={`flex gap-2.5 ${msg.role === "user" ? "justify-end" : "justify-start"}`}
            >
              {msg.role === "assistant" && (
                <div className="w-8 h-8 rounded-ctl bg-panel border border-line text-ink flex items-center justify-center shrink-0">
                  <Bot className="w-4 h-4" strokeWidth={1.9} />
                </div>
              )}
              <div
                className={`max-w-[85%] rounded-card p-3.5 ${
                  msg.role === "user"
                    ? "bg-acc text-accink"
                    : "bg-panel text-ink border border-line"
                }`}
              >
                {renderMessageContent(msg.content)}
              </div>
              {msg.role === "user" && (
                <div className="w-8 h-8 rounded-ctl bg-wbg border border-line text-ink flex items-center justify-center shrink-0">
                  <User className="w-4 h-4" strokeWidth={1.9} />
                </div>
              )}
            </div>
          ))}

          {loading && (
            <div className="flex gap-2.5 justify-start items-center">
              <div className="w-8 h-8 rounded-ctl bg-panel border border-line text-ink flex items-center justify-center shrink-0">
                <Loader2 className="w-4 h-4 animate-spin" strokeWidth={1.9} />
              </div>
              <div className="bg-panel border border-line rounded-card p-3 text-[12px] text-mut flex items-center gap-2">
                <Sparkles className="w-3.5 h-3.5 text-ink dark:text-acc" strokeWidth={1.9} />
                <span>Gemini 3 Flash analyse vos liens...</span>
              </div>
            </div>
          )}
        </div>

        {/* Suggestions */}
        {messages.length <= 2 && (
          <div className="px-5 py-2.5 border-t border-line bg-panel flex flex-wrap gap-1.5">
            {suggestions.map((s, i) => (
              <button
                key={i}
                type="button"
                onClick={() => handleSend(s)}
                className="text-[11px] font-medium px-2.5 py-1 rounded-[5px] bg-wbg hover:bg-hov text-mut hover:text-ink border border-line transition-colors text-left cursor-pointer"
              >
                {s}
              </button>
            ))}
          </div>
        )}

        {/* Input box */}
        <div className="p-4 border-t border-line bg-panel">
          <form
            onSubmit={(e) => {
              e.preventDefault();
              handleSend();
            }}
            className="flex gap-2"
          >
            <input
              type="text"
              value={question}
              onChange={(e) => setQuestion(e.target.value)}
              placeholder="Posez une question sur vos favoris..."
              disabled={loading}
              className="flex-1 px-3.5 py-2 bg-app border border-line rounded-ctl text-[13px] text-ink placeholder:text-mut focus:outline-none focus:border-ink dark:focus:border-acc"
            />
            <button
              type="submit"
              disabled={!question.trim() || loading}
              className="px-4 py-2 bg-acc text-accink hover:opacity-90 disabled:opacity-50 rounded-ctl font-bold text-[12px] flex items-center gap-1.5 transition-opacity cursor-pointer"
            >
              <Send className="w-4 h-4" strokeWidth={1.9} />
            </button>
          </form>
        </div>
      </div>
    </div>
  );
}
