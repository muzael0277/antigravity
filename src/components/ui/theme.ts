/** Mavzu (yorug'/qorong'i) sozlamasi localStorage da shu kalit bilan saqlanadi */
export const THEME_STORAGE_KEY = 'lxcrm-theme';

export type ThemePreference = 'light' | 'dark' | 'system';

/**
 * <head> ichida sahifa chizilishidan oldin ishlaydi: saqlangan tanlov bo'lmasa,
 * tizim sozlamasi (prefers-color-scheme) olinadi. Shu sababli "miltillash" yo'q.
 */
export const themeInitScript = `(function(){try{var p=localStorage.getItem('${THEME_STORAGE_KEY}');var d=p==='dark'||((!p||p==='system')&&window.matchMedia('(prefers-color-scheme: dark)').matches);document.documentElement.setAttribute('data-theme',d?'dark':'light')}catch(e){}})()`;

export function resolveTheme(pref: ThemePreference): 'light' | 'dark' {
  if (pref === 'system') {
    return typeof window !== 'undefined' && window.matchMedia('(prefers-color-scheme: dark)').matches
      ? 'dark'
      : 'light';
  }
  return pref;
}
