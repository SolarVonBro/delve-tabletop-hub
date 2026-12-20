import { createDelveUi } from '@delve/ui';
import { createApp } from 'vue';
import UiGallery from './UiGallery.vue';
import { galleryEn, galleryRu } from './messages';

/** Mounts the design-system showcase (?ui=gallery): every component, both themes, both languages. */
export function mountGallery(selector: string): void {
  const ui = createDelveUi({ heavyWindowLimit: 2 });
  ui.i18n.registerMessages('ru', galleryRu);
  ui.i18n.registerMessages('en', galleryEn);
  // ?theme=light|dark and ?lang=ru|en open the showcase in a given state (links from docs, screenshots).
  const params = new URLSearchParams(location.search);
  const theme = params.get('theme');
  if (theme === 'light' || theme === 'dark' || theme === 'system')
    ui.preferences.state.theme = theme;
  const lang = params.get('lang');
  if (lang === 'ru' || lang === 'en') ui.preferences.state.locale = lang;
  document.title = `${ui.i18n.t('gallery.title')} · ${ui.i18n.t('gallery.product')}`;
  createApp(UiGallery).use(ui).mount(selector);
}
