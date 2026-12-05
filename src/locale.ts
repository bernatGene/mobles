import { defineCustomClientStrategy, isLocale, locales } from './paraglide/runtime.js';

const pattern = new RegExp(`/(${locales.join('|')})/(index\\.html)?$`);

defineCustomClientStrategy('custom-path', {
  getLocale: () => {
    const locale = location.pathname.match(pattern)?.[1];
    return isLocale(locale) ? locale : undefined;
  },
  setLocale: locale => {
    const root = location.pathname.replace(pattern, '/').replace(/[^/]*$/, '');
    history.replaceState(null, '', `${root}${locale}/${location.search}${location.hash}`);
  },
});
