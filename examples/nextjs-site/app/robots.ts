import { loadWebsiteConfig } from '../lib/cms-adapter.mjs';

export default function robots() {
  const config = loadWebsiteConfig();
  return {
    rules: {
      userAgent: '*',
      allow: '/',
      disallow: ['/preview', '/api/preview']
    },
    sitemap: `${config.siteUrl}/sitemap.xml`
  };
}
