import React, { useState, useEffect, useMemo, useRef } from "react";
import { Search, ChevronDown, Check, X, Plus, Sparkles, Lock, Folder } from "lucide-react";
import { normalizeSectionPath } from "../lib/sectionUtils";

interface SectionSelectorProps {
  value: string;
  onChange: (nextValue: string) => void;
  sections: string[];
  placeholder?: string;
  allowAutoOption?: boolean;
  autoOptionLabel?: string;
  disabled?: boolean;
  inputId?: string;
  maxLength?: number;
  inputBgClass?: string;
  protectedSections?: Set<string>;
}

function normalizeForSearch(text: string): string {
  return text
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase()
    .trim();
}

export function SectionSelector({
  value,
  onChange,
  sections,
  placeholder = "Rechercher ou créer une section...",
  allowAutoOption = false,
  autoOptionLabel = "Classement automatique par l'IA",
  disabled = false,
  inputId,
  maxLength = 120,
  inputBgClass = "bg-app",
  protectedSections,
}: SectionSelectorProps) {
  const containerRef = useRef<HTMLDivElement>(null);
  const inputRef = useRef<HTMLInputElement>(null);

  const [isOpen, setIsOpen] = useState(false);
  const [isFiltering, setIsFiltering] = useState(false);
  const [highlightedIndex, setHighlightedIndex] = useState<number>(-1);

  const normalizedOptions = useMemo(() => {
    const seen = new Set<string>();
    const list: string[] = [];
    for (const raw of sections) {
      const clean = normalizeSectionPath(raw, maxLength);
      if (clean && !seen.has(clean)) {
        seen.add(clean);
        list.push(clean);
      }
    }
    return list;
  }, [sections, maxLength]);

  const searchQuery = isFiltering ? normalizeForSearch(value) : "";

  const filteredSections = useMemo(() => {
    if (!searchQuery) return normalizedOptions;
    return normalizedOptions.filter((sec) =>
      normalizeForSearch(sec).includes(searchQuery)
    );
  }, [normalizedOptions, searchQuery]);

  const normalizedTyped = useMemo(
    () => normalizeSectionPath(value, maxLength),
    [value, maxLength]
  );

  const hasExactMatch = useMemo(() => {
    if (!normalizedTyped) return true;
    const target = normalizeForSearch(normalizedTyped);
    return normalizedOptions.some((sec) => normalizeForSearch(sec) === target);
  }, [normalizedOptions, normalizedTyped]);

  const showAutoRow =
    allowAutoOption &&
    (!searchQuery ||
      normalizeForSearch(autoOptionLabel).includes(searchQuery) ||
      "auto ia".includes(searchQuery));

  const showCreateRow = Boolean(normalizedTyped && !hasExactMatch);

  type DropdownItem =
    | { type: "auto"; value: ""; label: string }
    | { type: "create"; value: string; label: string }
    | { type: "section"; value: string; label: string };

  const dropdownItems = useMemo<DropdownItem[]>(() => {
    const items: DropdownItem[] = [];
    if (showAutoRow) {
      items.push({ type: "auto", value: "", label: autoOptionLabel });
    }
    if (showCreateRow) {
      items.push({
        type: "create",
        value: normalizedTyped,
        label: normalizedTyped,
      });
    }
    for (const sec of filteredSections) {
      items.push({ type: "section", value: sec, label: sec });
    }
    return items;
  }, [showAutoRow, autoOptionLabel, showCreateRow, normalizedTyped, filteredSections]);

  useEffect(() => {
    const handleClickOutside = (event: MouseEvent) => {
      if (
        containerRef.current &&
        !containerRef.current.contains(event.target as Node)
      ) {
        setIsOpen(false);
        setIsFiltering(false);
        setHighlightedIndex(-1);
      }
    };
    document.addEventListener("mousedown", handleClickOutside);
    return () => document.removeEventListener("mousedown", handleClickOutside);
  }, []);

  useEffect(() => {
    if (!isOpen) {
      setHighlightedIndex(-1);
    }
  }, [isOpen]);

  const handleSelect = (nextVal: string) => {
    onChange(nextVal);
    setIsOpen(false);
    setIsFiltering(false);
    setHighlightedIndex(-1);
  };

  const handleClear = (e: React.MouseEvent) => {
    e.stopPropagation();
    onChange("");
    setIsFiltering(false);
    setIsOpen(true);
    setHighlightedIndex(-1);
    inputRef.current?.focus();
  };

  const handleToggleOpen = () => {
    if (disabled) return;
    if (isOpen) {
      setIsOpen(false);
      setIsFiltering(false);
    } else {
      setIsFiltering(false);
      setIsOpen(true);
      inputRef.current?.focus();
    }
  };

  const handleKeyDown = (e: React.KeyboardEvent<HTMLInputElement>) => {
    if (disabled) return;
    if (e.key === "ArrowDown") {
      e.preventDefault();
      if (!isOpen) {
        setIsOpen(true);
        setHighlightedIndex(0);
      } else if (dropdownItems.length > 0) {
        setHighlightedIndex((prev) => (prev + 1) % dropdownItems.length);
      }
    } else if (e.key === "ArrowUp") {
      e.preventDefault();
      if (!isOpen) {
        setIsOpen(true);
        setHighlightedIndex(Math.max(0, dropdownItems.length - 1));
      } else if (dropdownItems.length > 0) {
        setHighlightedIndex(
          (prev) => (prev - 1 + dropdownItems.length) % dropdownItems.length
        );
      }
    } else if (e.key === "Enter") {
      if (isOpen && highlightedIndex >= 0 && dropdownItems[highlightedIndex]) {
        e.preventDefault();
        handleSelect(dropdownItems[highlightedIndex].value);
      } else if (isOpen) {
        setIsOpen(false);
        setIsFiltering(false);
      }
    } else if (e.key === "Escape") {
      if (isOpen) {
        e.stopPropagation();
        setIsOpen(false);
        setIsFiltering(false);
      }
    }
  };

  const isSectionProtected = (sec: string): boolean => {
    if (!protectedSections || protectedSections.size === 0) return false;
    if (protectedSections.has(sec)) return true;
    const parts = sec.split(" / ");
    for (let i = 1; i <= parts.length; i++) {
      if (protectedSections.has(parts.slice(0, i).join(" / "))) return true;
    }
    return false;
  };

  return (
    <div ref={containerRef} className="relative w-full">
      <div className="relative flex items-center">
        {isOpen ? (
          <Search
            className="w-3.5 h-3.5 text-mut absolute left-3 pointer-events-none"
            strokeWidth={1.9}
          />
        ) : (
          <Folder
            className="w-3.5 h-3.5 text-mut absolute left-3 pointer-events-none"
            strokeWidth={1.9}
          />
        )}

        <input
          ref={inputRef}
          id={inputId}
          type="text"
          role="combobox"
          aria-expanded={isOpen}
          aria-autocomplete="list"
          disabled={disabled}
          maxLength={maxLength}
          value={value}
          onFocus={() => {
            if (!disabled) {
              setIsFiltering(false);
              setIsOpen(true);
            }
          }}
          onChange={(e) => {
            onChange(e.target.value);
            setIsFiltering(true);
            setIsOpen(true);
            setHighlightedIndex(0);
          }}
          onKeyDown={handleKeyDown}
          placeholder={
            allowAutoOption && !value
              ? `${autoOptionLabel} (ou rechercher...)`
              : placeholder
          }
          className={`w-full pl-8 pr-14 py-2 ${inputBgClass} border border-line rounded-ctl text-xs text-ink placeholder:text-mut focus:outline-none focus:border-ink dark:focus:border-acc disabled:opacity-50`}
        />

        <div className="absolute right-1.5 flex items-center gap-0.5">
          {value && !disabled && (
            <button
              type="button"
              onClick={handleClear}
              title={allowAutoOption ? "Revenir à Auto IA" : "Effacer"}
              className="p-1 text-mut hover:text-ink rounded-[5px] hover:bg-hov transition-colors cursor-pointer"
            >
              <X className="w-3.5 h-3.5" strokeWidth={2} />
            </button>
          )}
          <button
            type="button"
            disabled={disabled}
            onClick={handleToggleOpen}
            aria-label="Afficher la liste des sections"
            className="p-1 text-mut hover:text-ink rounded-[5px] hover:bg-hov transition-colors cursor-pointer disabled:opacity-40"
          >
            <ChevronDown
              className={`w-3.5 h-3.5 transition-transform duration-150 ${
                isOpen ? "rotate-180" : ""
              }`}
              strokeWidth={2}
            />
          </button>
        </div>
      </div>

      {isOpen && (
        <div
          role="listbox"
          className="absolute left-0 right-0 mt-1.5 z-40 bg-panel border border-line rounded-card shadow-lg max-h-52 overflow-y-auto py-1"
        >
          {dropdownItems.length === 0 ? (
            <div className="px-3 py-2.5 text-xs text-mut">
              Aucune section trouvée. Tapez un nom pour la créer.
            </div>
          ) : (
            dropdownItems.map((item, index) => {
              const isHighlighted = index === highlightedIndex;
              const isSelected =
                item.type === "auto"
                  ? value === ""
                  : item.type === "section" &&
                    normalizeSectionPath(value, maxLength) === item.value;

              if (item.type === "auto") {
                return (
                  <button
                    key="__auto_ia__"
                    type="button"
                    role="option"
                    aria-selected={isSelected}
                    onMouseEnter={() => setHighlightedIndex(index)}
                    onClick={() => handleSelect("")}
                    className={`w-full px-3 py-2 text-left text-xs flex items-center justify-between gap-2 transition-colors cursor-pointer border-b border-line ${
                      isSelected
                        ? "bg-acc/12 text-ink font-bold"
                        : isHighlighted
                        ? "bg-hov text-ink font-semibold"
                        : "text-ink hover:bg-hov font-medium"
                    }`}
                  >
                    <span className="flex items-center gap-2 min-w-0 truncate">
                      <Sparkles className="w-3.5 h-3.5 text-ink shrink-0" strokeWidth={1.9} />
                      <span className="truncate">{item.label}</span>
                    </span>
                    {isSelected && <Check className="w-3.5 h-3.5 text-ink shrink-0" strokeWidth={2.2} />}
                  </button>
                );
              }

              if (item.type === "create") {
                return (
                  <button
                    key={`__create__${item.value}`}
                    type="button"
                    role="option"
                    aria-selected={false}
                    onMouseEnter={() => setHighlightedIndex(index)}
                    onClick={() => handleSelect(item.value)}
                    className={`w-full px-3 py-2 text-left text-xs flex items-center gap-2 transition-colors cursor-pointer border-b border-line ${
                      isHighlighted
                        ? "bg-hov text-ink font-semibold"
                        : "text-ink hover:bg-hov font-medium"
                    }`}
                  >
                    <Plus className="w-3.5 h-3.5 text-ink shrink-0" strokeWidth={2.1} />
                    <span className="truncate">
                      Utiliser / créer <strong>« {item.label} »</strong>
                    </span>
                  </button>
                );
              }

              const locked = isSectionProtected(item.value);
              return (
                <button
                  key={item.value}
                  type="button"
                  role="option"
                  aria-selected={isSelected}
                  onMouseEnter={() => setHighlightedIndex(index)}
                  onClick={() => handleSelect(item.value)}
                  className={`w-full px-3 py-1.5 text-left text-xs flex items-center justify-between gap-2 transition-colors cursor-pointer ${
                    isSelected
                      ? "bg-acc text-accink font-bold"
                      : isHighlighted
                      ? "bg-hov text-ink font-medium"
                      : "text-ink hover:bg-hov font-medium"
                  }`}
                >
                  <span className="flex items-center gap-2 min-w-0 truncate">
                    {locked && (
                      <Lock
                        className={`w-3 h-3 shrink-0 ${
                          isSelected ? "text-accink" : "text-mut"
                        }`}
                        strokeWidth={2}
                      />
                    )}
                    <span className="truncate">{item.label}</span>
                  </span>
                  {isSelected && <Check className="w-3.5 h-3.5 shrink-0" strokeWidth={2.2} />}
                </button>
              );
            })
          )}
        </div>
      )}
    </div>
  );
}
