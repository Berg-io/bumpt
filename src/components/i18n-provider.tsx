"use client";

import { useState, useEffect, useCallback } from "react";
import {
  I18nContext,
  LocaleContext,
  DateSettingsContext,
  getTranslation,
  getHtmlLang,
  SUPPORTED_LOCALES,
  type SupportedLocale,
  type DateSettings,
} from "@/i18n/config";
import { browserTimezone } from "@/lib/display-options";

const STORAGE_KEY = "app_language";

function isSupportedLocale(value: string): value is SupportedLocale {
  return (SUPPORTED_LOCALES as readonly string[]).includes(value);
}

const DEFAULT_DATE_SETTINGS: DateSettings = {
  timezone: "UTC",
  dateFormat: "DD.MM.YYYY",
  timeFormat: "24h",
};

export function I18nProvider({ children }: { children: React.ReactNode }) {
  const [locale, setLocaleState] = useState<SupportedLocale>(() => {
    if (typeof window !== "undefined") {
      const stored = localStorage.getItem(STORAGE_KEY);
      if (stored && isSupportedLocale(stored)) return stored;
    }
    return "en";
  });

  const [dateSettings, setDateSettings] = useState<DateSettings>(DEFAULT_DATE_SETTINGS);

  const setLocale = useCallback((newLocale: SupportedLocale) => {
    setLocaleState(newLocale);
    localStorage.setItem(STORAGE_KEY, newLocale);
    document.documentElement.lang = getHtmlLang(newLocale);
  }, []);

  useEffect(() => {
    document.documentElement.lang = getHtmlLang(locale);
  }, [locale]);

  const loadAppConfig = useCallback(async (isCancelled: () => boolean = () => false) => {
    try {
      // Public endpoint: works on the login page and for non-super-admin users.
      // Signed in, it returns the user's own display preferences over the app defaults.
      const res = await fetch("/api/app-config", { cache: "no-store" });
      if (!res.ok) return;
      const s = await res.json();
      if (!isCancelled() && s) {
        if (s.language && isSupportedLocale(s.language)) setLocale(s.language);
        setDateSettings({
          // No saved time zone: use the browser's, which is also what the General settings
          // page pre-selects, so the page and the displayed dates agree.
          timezone: s.timezone || browserTimezone(),
          dateFormat: s.dateFormat || DEFAULT_DATE_SETTINGS.dateFormat,
          timeFormat: s.timeFormat || DEFAULT_DATE_SETTINGS.timeFormat,
        });
      }
    } catch {
      // use defaults
    }
  }, [setLocale]);

  const reloadAppConfig = useCallback(() => loadAppConfig(), [loadAppConfig]);

  useEffect(() => {
    let cancelled = false;
    loadAppConfig(() => cancelled);
    return () => { cancelled = true; };
  }, [loadAppConfig]);

  return (
    <LocaleContext value={{ locale, setLocale, reloadAppConfig }}>
      <DateSettingsContext value={dateSettings}>
        <I18nContext value={getTranslation(locale)}>
          {children}
        </I18nContext>
      </DateSettingsContext>
    </LocaleContext>
  );
}
