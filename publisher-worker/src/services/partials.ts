import type { SitePartials, WebsiteRuntimeConfig } from '../types.js';
import type { StorageAdapter } from './storage.js';

/**
 * Loads per-website branding partials & assets from Bunny Storage:
 * - /partials/header.html (full HTML header + menu + animation classes)
 * - /partials/footer.html (full HTML footer + subscription/lead forms)
 * - /assets/site-brand.css (site-specific CSS animations & header/footer styles)
 * - /assets/site-brand.js  (menu interactions & form submission handlers)
 *
 * Missing files gracefully fall back to the default template header/footer.
 */
export async function loadSitePartials(
  website: WebsiteRuntimeConfig,
  storage: StorageAdapter
): Promise<SitePartials> {
  const [headerHtml, footerHtml, brandCss, brandJs] = await Promise.all([
    storage.getFileText(website, 'partials/header.html'),
    storage.getFileText(website, 'partials/footer.html'),
    storage.getFileText(website, 'assets/site-brand.css'),
    storage.getFileText(website, 'assets/site-brand.js')
  ]);

  const prefix = website.storagePrefix ? `/${website.storagePrefix}` : '';

  return {
    ...(headerHtml !== null ? { headerHtml } : {}),
    ...(footerHtml !== null ? { footerHtml } : {}),
    ...(brandCss !== null ? { brandCssUrl: `${prefix}/assets/site-brand.css` } : {}),
    ...(brandJs !== null ? { brandJsUrl: `${prefix}/assets/site-brand.js` } : {})
  };
}
