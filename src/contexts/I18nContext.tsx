/* eslint-disable react-refresh/only-export-components */
import { createContext, useCallback, useContext, useEffect, useMemo, useState, ReactNode } from "react";
import en from "@/locales/en.json";
import fr from "@/locales/fr.json";

export type Lang = "en" | "fr";
type Dict = Record<string, string | Dict>;
const DICTS: Record<Lang, Dict> = { en: en as unknown as Dict, fr: fr as unknown as Dict };
const STORAGE_KEY = "rentaly.lang";

type Ctx = {
  lang: Lang;
  setLang: (l: Lang) => void;
  t: (key: string, vars?: Record<string, string | number>) => string;
};

const I18nContext = createContext<Ctx | null>(null);

function detectInitial(): Lang {
  if (typeof window === "undefined") return "en";
  const stored = window.localStorage.getItem(STORAGE_KEY) as Lang | null;
  if (stored === "en" || stored === "fr") return stored;
  const nav = window.navigator.language?.toLowerCase() ?? "";
  return nav.startsWith("fr") ? "fr" : "en";
}

function lookup(dict: Dict, key: string): string | undefined {
  const parts = key.split(".");
  let cur: string | Dict = dict;
  for (const p of parts) {
    if (cur && typeof cur === "object" && p in cur) {
      cur = cur[p] as string | Dict;
    }
    else return undefined;
  }
  return typeof cur === "string" ? cur : undefined;
}

function interpolate(str: string, vars?: Record<string, string | number>) {
  if (!vars) return str;
  return str.replace(/\{\{(\w+)\}\}/g, (_, k) => (vars[k] !== undefined ? String(vars[k]) : `{{${k}}}`));
}

export function I18nProvider({ children }: { children: ReactNode }) {
  const [lang, setLangState] = useState<Lang>(detectInitial);

  useEffect(() => {
    try { window.localStorage.setItem(STORAGE_KEY, lang); } catch { /* ignore */ }
    if (typeof document !== "undefined") document.documentElement.lang = lang;
  }, [lang]);

  const setLang = useCallback((l: Lang) => setLangState(l), []);

  const t = useCallback(
    (key: string, vars?: Record<string, string | number>) => {
      const v = lookup(DICTS[lang], key) ?? lookup(DICTS.en, key) ?? key;
      return interpolate(v, vars);
    },
    [lang]
  );

  const value = useMemo(() => ({ lang, setLang, t }), [lang, setLang, t]);
  return <I18nContext.Provider value={value}>{children}</I18nContext.Provider>;
}

export function useTranslation() {
  const ctx = useContext(I18nContext);
  if (ctx) return ctx;
  // Fallback: keep the app rendering (e.g. during HMR) instead of crashing.
  const lang = detectInitial();
  const t = (key: string, vars?: Record<string, string | number>) => {
    const v = lookup(DICTS[lang], key) ?? lookup(DICTS.en, key) ?? key;
    return interpolate(v, vars);
  };
  return { lang, setLang: () => { /* noop */ }, t } as Ctx;
}
