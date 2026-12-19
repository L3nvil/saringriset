import { createContext, useCallback, useContext, useEffect, useMemo, useState } from "react";
import type { ReactNode } from "react";
import type { RoleKey } from "./api";
import en, { type TranslationDict } from "./translations/en";
import id from "./translations/id";

export type Language = "id" | "en";

/** localStorage key persisting the user's chosen UI language */
export const LANGUAGE_STORAGE_KEY = "saringriset_lang";

/** Default fallback when no stored preference or Indonesian browser locale is detected */
export const DEFAULT_FALLBACK_LANGUAGE: Language = "en";

const DICTIONARIES: Record<Language, TranslationDict> = { en, id };

function detectInitialLanguage(): Language {
  try {
    const stored = window.localStorage.getItem(LANGUAGE_STORAGE_KEY);
    if (stored === "id" || stored === "en") return stored;
  } catch {
    // ignore storage access issues
  }
  try {
    if (typeof navigator !== "undefined" && /^id\b/i.test(navigator.language || "")) {
      return "id";
    }
  } catch {
    // ignore navigator access issues
  }
  return DEFAULT_FALLBACK_LANGUAGE;
}

interface LanguageContextValue {
  lang: Language;
  setLang: (next: Language) => void;
  t: TranslationDict;
  formatDate: (value: string | null | undefined) => string;
  roleLabel: (role: RoleKey) => string;
  roleShort: (role: RoleKey) => string;
  roleHint: (role: RoleKey) => string;
  pageTag: (page: number) => string;
  pageShort: (page: number) => string;
}

const LanguageContext = createContext<LanguageContextValue | null>(null);

export function LanguageProvider({ children }: { children: ReactNode }) {
  const [lang, setLangState] = useState<Language>(detectInitialLanguage);

  useEffect(() => {
    document.documentElement.lang = lang;
  }, [lang]);

  const setLang = useCallback((next: Language) => {
    setLangState(next);
    try {
      window.localStorage.setItem(LANGUAGE_STORAGE_KEY, next);
    } catch {
      // ignore storage write failures
    }
  }, []);

  const value = useMemo<LanguageContextValue>(() => {
    const t = DICTIONARIES[lang];
    const locale = lang === "id" ? "id-ID" : "en-US";
    return {
      lang,
      setLang,
      t,
      formatDate: (raw: string | null | undefined) => {
        if (!raw) return "—";
        try {
          return new Intl.DateTimeFormat(locale, {
            dateStyle: "medium",
            timeStyle: "short",
          }).format(new Date(raw));
        } catch {
          return raw;
        }
      },
      roleLabel: (role: RoleKey) => t.common.roles[role].label,
      roleShort: (role: RoleKey) => t.common.roles[role].short,
      roleHint: (role: RoleKey) => t.common.roles[role].hint,
      pageTag: (page: number) => t.common.pageTag(page),
      pageShort: (page: number) => t.common.pageShort(page),
    };
  }, [lang, setLang]);

  return <LanguageContext.Provider value={value}>{children}</LanguageContext.Provider>;
}

export function useLanguage(): LanguageContextValue {
  const ctx = useContext(LanguageContext);
  if (!ctx) {
    throw new Error("useLanguage must be used within a LanguageProvider");
  }
  return ctx;
}
