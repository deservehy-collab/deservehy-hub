import type { NewsItem } from '@hub/shared';
import { useCallback, useEffect, useState } from 'react';

export type NewsDisplayLang = 'zh' | 'en';

const STORAGE_KEY = 'deservehy_news_lang_v1';
const CHANGE_EVENT = 'deservehy:news-lang-change';

function readStoredLang(): NewsDisplayLang {
  try {
    const raw = window.localStorage.getItem(STORAGE_KEY);
    return raw === 'en' ? 'en' : 'zh';
  } catch {
    return 'zh';
  }
}

export function useNewsLang(): [NewsDisplayLang, (next: NewsDisplayLang) => void] {
  const [lang, setLangState] = useState<NewsDisplayLang>(() => readStoredLang());

  useEffect(() => {
    const handleSync = () => setLangState(readStoredLang());
    const handleStorage = (e: StorageEvent) => {
      if (e.key === STORAGE_KEY) handleSync();
    };
    window.addEventListener(CHANGE_EVENT, handleSync);
    window.addEventListener('storage', handleStorage);
    return () => {
      window.removeEventListener(CHANGE_EVENT, handleSync);
      window.removeEventListener('storage', handleStorage);
    };
  }, []);

  const setLang = useCallback((next: NewsDisplayLang) => {
    try {
      window.localStorage.setItem(STORAGE_KEY, next);
    } catch {
      // ignore storage errors
    }
    setLangState(next);
    window.dispatchEvent(new Event(CHANGE_EVENT));
  }, []);

  return [lang, setLang];
}

export interface BilingualNewsView {
  title: string;
  summary: string | null;
  secondaryTitle: string | null;
  secondarySummary: string | null;
  isTranslated: boolean;
}

export function getBilingualNews(
  item: NewsItem,
  lang: NewsDisplayLang,
): BilingualNewsView {
  const isIntl = item.region === 'international';

  if (isIntl) {
    const zhTitle = item.titleZh?.trim() || null;
    const zhSummary = item.summaryZh?.trim() || null;

    if (lang === 'zh' && zhTitle) {
      return {
        title: zhTitle,
        summary: zhSummary ?? item.summary,
        secondaryTitle: item.title,
        secondarySummary: item.summary,
        isTranslated: true,
      };
    }

    return {
      title: item.title,
      summary: item.summary,
      secondaryTitle: zhTitle,
      secondarySummary: zhSummary,
      isTranslated: Boolean(zhTitle),
    };
  }

  // domestic
  const enTitle = item.titleEn?.trim() || null;
  const enSummary = item.summaryEn?.trim() || null;

  if (lang === 'en' && enTitle) {
    return {
      title: enTitle,
      summary: enSummary ?? item.summary,
      secondaryTitle: item.title,
      secondarySummary: item.summary,
      isTranslated: true,
    };
  }

  return {
    title: item.title,
    summary: item.summary,
    secondaryTitle: enTitle,
    secondarySummary: enSummary,
    isTranslated: Boolean(enTitle),
  };
}
