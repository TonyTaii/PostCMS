import { getAllPublishedArticles, loadWebsiteConfig } from '../lib/cms-adapter.mjs';
import { buildArticleUrl } from '../../../packages/core/src/index.js';

export default function sitemap() {
  const config = loadWebsiteConfig();
  const articles = getAllPublishedArticles().filter((a: any) => a.seo?.robots?.index !== false);

  return [
    {
      url: `${config.siteUrl}/`,
      lastModified: new Date()
    },
    ...articles.map((article: any) => ({
      url: buildArticleUrl(article, config),
      lastModified: new Date(article.publication?.modifiedAt || article.updatedAt)
    }))
  ];
}
