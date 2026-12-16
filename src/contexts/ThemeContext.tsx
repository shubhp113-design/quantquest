import React, { createContext, useCallback, useContext, useEffect, useMemo, useState } from 'react';

export type ThemeId = 'glass-dark' | 'glass-light' | 'claude-dark' | 'claude-light';
export type ThemeAppearance = 'dark' | 'light';
export type ThemeSurfaceStyle = 'glass' | 'claude';

export interface ThemeMeta {
  id: ThemeId;
  label: string;
  shortLabel: string;
  appearance: ThemeAppearance;
  style: ThemeSurfaceStyle;
  themeColor: string;
  description: string;
}

export const THEME_STORAGE_KEY = 'qq_theme_v1';
export const DEFAULT_THEME: ThemeId = 'glass-dark';

export const THEME_OPTIONS: readonly ThemeMeta[] = [
  {
    id: 'glass-dark',
    label: 'Liquid Glass Dark',
    shortLabel: 'Glass Dark',
    appearance: 'dark',
    style: 'glass',
    themeColor: '#161513',
    description: 'Warm charcoal with translucent frosted glass',
  },
  {
    id: 'glass-light',
    label: 'Liquid Glass Light',
    shortLabel: 'Glass Light',
    appearance: 'light',
    style: 'glass',
    themeColor: '#f4f1ea',
    description: 'Warm alabaster with luminous frosted glass',
  },
  {
    id: 'claude-dark',
    label: 'Claude Dark',
    shortLabel: 'Claude Dark',
    appearance: 'dark',
    style: 'claude',
    themeColor: '#1a1917',
    description: 'Calm matte dark workspace',
  },
  {
    id: 'claude-light',
    label: 'Claude Light',
    shortLabel: 'Claude Light',
    appearance: 'light',
    style: 'claude',
    themeColor: '#faf9f5',
    description: 'Calm matte warm parchment',
  },
] as const;

const THEME_MAP: Record<ThemeId, ThemeMeta> = {
  'glass-dark': THEME_OPTIONS[0],
  'glass-light': THEME_OPTIONS[1],
  'claude-dark': THEME_OPTIONS[2],
  'claude-light': THEME_OPTIONS[3],
};

function isValidThemeId(value: string | null | undefined): value is ThemeId {
  return (
    value === 'glass-dark' ||
    value === 'glass-light' ||
    value === 'claude-dark' ||
    value === 'claude-light'
  );
}

function readStoredTheme(): ThemeId {
  if (typeof window === 'undefined') return DEFAULT_THEME;
  try {
    const stored = window.localStorage.getItem(THEME_STORAGE_KEY);
    if (isValidThemeId(stored)) return stored;
    const domTheme = document.documentElement.dataset.theme;
    if (isValidThemeId(domTheme)) return domTheme;
  } catch {
    // Ignore storage read errors in restricted environments
  }
  return DEFAULT_THEME;
}

function applyThemeToDocument(themeId: ThemeId): void {
  if (typeof document === 'undefined') return;
  const meta = THEME_MAP[themeId];
  const root = document.documentElement;
  root.dataset.theme = themeId;
  root.style.colorScheme = meta.appearance;
  root.classList.toggle('dark', meta.appearance === 'dark');

  let themeColorMeta = document.querySelector<HTMLMetaElement>('meta[name="theme-color"]');
  if (!themeColorMeta) {
    themeColorMeta = document.createElement('meta');
    themeColorMeta.name = 'theme-color';
    document.head.appendChild(themeColorMeta);
  }
  themeColorMeta.content = meta.themeColor;
}

function composeThemeId(style: ThemeSurfaceStyle, appearance: ThemeAppearance): ThemeId {
  return `${style}-${appearance}` as ThemeId;
}

export interface ThemeContextValue {
  theme: ThemeId;
  meta: ThemeMeta;
  appearance: ThemeAppearance;
  surfaceStyle: ThemeSurfaceStyle;
  isDark: boolean;
  isGlass: boolean;
  themes: readonly ThemeMeta[];
  setTheme: (theme: ThemeId) => void;
  setAppearance: (appearance: ThemeAppearance) => void;
  setSurfaceStyle: (style: ThemeSurfaceStyle) => void;
  toggleAppearance: () => void;
  toggleSurfaceStyle: () => void;
  cycleTheme: () => void;
}

const ThemeContext = createContext<ThemeContextValue | null>(null);

export function ThemeProvider({ children }: { children: React.ReactNode }) {
  const [theme, setThemeState] = useState<ThemeId>(readStoredTheme);

  useEffect(() => {
    applyThemeToDocument(theme);
    try {
      window.localStorage.setItem(THEME_STORAGE_KEY, theme);
    } catch {
      // Ignore storage write errors
    }
  }, [theme]);

  useEffect(() => {
    const onStorage = (e: StorageEvent) => {
      if (e.key === THEME_STORAGE_KEY && isValidThemeId(e.newValue)) {
        setThemeState(e.newValue);
      }
    };
    window.addEventListener('storage', onStorage);
    return () => window.removeEventListener('storage', onStorage);
  }, []);

  const setTheme = useCallback((next: ThemeId) => {
    setThemeState(next);
  }, []);

  const setAppearance = useCallback((appearance: ThemeAppearance) => {
    setThemeState((curr) => composeThemeId(THEME_MAP[curr].style, appearance));
  }, []);

  const setSurfaceStyle = useCallback((style: ThemeSurfaceStyle) => {
    setThemeState((curr) => composeThemeId(style, THEME_MAP[curr].appearance));
  }, []);

  const toggleAppearance = useCallback(() => {
    setThemeState((curr) => {
      const m = THEME_MAP[curr];
      return composeThemeId(m.style, m.appearance === 'dark' ? 'light' : 'dark');
    });
  }, []);

  const toggleSurfaceStyle = useCallback(() => {
    setThemeState((curr) => {
      const m = THEME_MAP[curr];
      return composeThemeId(m.style === 'glass' ? 'claude' : 'glass', m.appearance);
    });
  }, []);

  const cycleTheme = useCallback(() => {
    setThemeState((curr) => {
      const idx = THEME_OPTIONS.findIndex((item) => item.id === curr);
      return THEME_OPTIONS[(idx + 1) % THEME_OPTIONS.length].id;
    });
  }, []);

  const value = useMemo<ThemeContextValue>(() => {
    const meta = THEME_MAP[theme];
    return {
      theme,
      meta,
      appearance: meta.appearance,
      surfaceStyle: meta.style,
      isDark: meta.appearance === 'dark',
      isGlass: meta.style === 'glass',
      themes: THEME_OPTIONS,
      setTheme,
      setAppearance,
      setSurfaceStyle,
      toggleAppearance,
      toggleSurfaceStyle,
      cycleTheme,
    };
  }, [theme, setTheme, setAppearance, setSurfaceStyle, toggleAppearance, toggleSurfaceStyle, cycleTheme]);

  return <ThemeContext.Provider value={value}>{children}</ThemeContext.Provider>;
}

export function useTheme(): ThemeContextValue {
  const ctx = useContext(ThemeContext);
  if (!ctx) {
    throw new Error('useTheme must be used within a ThemeProvider');
  }
  return ctx;
}
