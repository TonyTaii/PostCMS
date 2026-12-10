import { resolveTemplate } from '../config/templates.js';
import { escapeHtml } from '../utils/validation.js';
import type { SitePartials, UniversalContentJson, WebsiteRuntimeConfig } from '../types.js';

export interface RenderedArticleOutput {
  html: string;
  articleUrl: string;
  storageHtmlPath: string;
}

export function buildArticlePaths(
  article: UniversalContentJson,
  website: WebsiteRuntimeConfig
): { articleUrl: string; storageHtmlPath: string } {
  const slug = article.content.slug;
  const categorySlug = article.content.category.slug || 'news';
  const route = website.routePattern
    .replace('{slug}', encodeURIComponent(slug))
    .replace('{category}', encodeURIComponent(categorySlug));
  const normalizedRoute = route.startsWith('/') ? route : `/${route}`;
  const cleanDir = normalizedRoute.replace(/^\/+|\/+$/g, '');
  const articleUrl = `${website.siteUrl}${normalizedRoute.endsWith('/') ? normalizedRoute : `${normalizedRoute}/`}`;
  const storageHtmlPath = `${cleanDir}/index.html`;
  return { articleUrl, storageHtmlPath };
}

export function renderArticleHtml(
  article: UniversalContentJson,
  website: WebsiteRuntimeConfig,
  partials?: SitePartials
): RenderedArticleOutput {
  const template = resolveTemplate(website.templateId, website.templateVersion);
  const { articleUrl, storageHtmlPath } = buildArticlePaths(article, website);
  const seoHeadTags = buildSeoHeadTags(article, website, articleUrl);
  const bodyHtml = template.renderBlocks(article.content.content);

  const html = template.renderArticlePage({
    article,
    website,
    articleUrl,
    seoHeadTags,
    bodyHtml,
    partials
  });

  return { html, articleUrl, storageHtmlPath };
}

function resolveAbsUrl(pathOrUrl: string, siteUrl: string): string {
  if (!pathOrUrl) return '';
  if (/^https?:\/\//i.test(pathOrUrl)) return pathOrUrl;
  return `${siteUrl.replace(/\/+$/, '')}${pathOrUrl.startsWith('/') ? pathOrUrl : `/${pathOrUrl}`}`;
}

function buildSeoHeadTags(
  article: UniversalContentJson,
  website: WebsiteRuntimeConfig,
  articleUrl: string
): string {
  const title = article.seo.title || article.content.title;
  const description = article.seo.description || article.content.excerpt;
  const canonical = article.seo.canonical || articleUrl;

  const robotsParts = [
    article.seo.robots.index === false ? 'noindex' : 'index',
    article.seo.robots.follow === false ? 'nofollow' : 'follow'
  ];
  if (article.seo.robots.noarchive) robotsParts.push('noarchive');
  if (article.seo.robots.nosnippet) robotsParts.push('nosnippet');
  if (article.seo.robots.maxImagePreview) {
    robotsParts.push(`max-image-preview:${article.seo.robots.maxImagePreview}`);
  }
  const robots = robotsParts.join(', ');

  const ogImg = resolveAbsUrl(article.seo.openGraph.image || article.media.featuredImage.src, website.siteUrl);
  const twImg = resolveAbsUrl(article.seo.twitter.image || ogImg, website.siteUrl);
  const logoUrl = resolveAbsUrl(website.logoUrl, website.siteUrl);
  const publishedAt = article.publication.publishedAt || article.createdAt;
  const modifiedAt = article.publication.modifiedAt || article.updatedAt;

  const jsonLd = {
    '@context': 'https://schema.org',
    '@graph': [
      {
        '@type': 'Organization',
        '@id': `${website.siteUrl}/#organization`,
        name: website.organizationName,
        url: website.siteUrl,
        logo: { '@type': 'ImageObject', url: logoUrl }
      },
      {
        '@type': 'WebSite',
        '@id': `${website.siteUrl}/#website`,
        url: website.siteUrl,
        name: website.siteName,
        publisher: { '@id': `${website.siteUrl}/#organization` }
      },
      {
        '@type': article.seo.schema.pageType || 'WebPage',
        '@id': `${articleUrl}#webpage`,
        url: articleUrl,
        name: title,
        isPartOf: { '@id': `${website.siteUrl}/#website` },
        breadcrumb: { '@id': `${articleUrl}#breadcrumb` }
      },
      {
        '@type': 'BreadcrumbList',
        '@id': `${articleUrl}#breadcrumb`,
        itemListElement: [
          { '@type': 'ListItem', position: 1, name: 'Trang chủ', item: `${website.siteUrl}/` },
          {
            '@type': 'ListItem',
            position: 2,
            name: article.content.category.name,
            item: `${website.siteUrl}/category/${encodeURIComponent(article.content.category.slug)}/`
          },
          {
            '@type': 'ListItem',
            position: 3,
            name: article.seo.breadcrumbsTitle || article.content.title,
            item: articleUrl
          }
        ]
      },
      {
        '@type': article.seo.schema.articleType || 'NewsArticle',
        '@id': `${articleUrl}#article`,
        isPartOf: { '@id': `${articleUrl}#webpage` },
        mainEntityOfPage: { '@id': `${articleUrl}#webpage` },
        headline: article.content.title,
        description,
        datePublished: publishedAt,
        dateModified: modifiedAt,
        author: { '@type': 'Person', name: article.content.author.name },
        publisher: { '@id': `${website.siteUrl}/#organization` },
        ...(ogImg ? { image: { '@type': 'ImageObject', url: ogImg } } : {})
      }
    ]
  };

  const safeJsonLd = JSON.stringify(jsonLd).replace(/</g, '\\u003c');

  return [
    `<title>${escapeHtml(title)}</title>`,
    `<meta name="description" content="${escapeHtml(description)}" />`,
    `<link rel="canonical" href="${escapeHtml(canonical)}" />`,
    `<meta name="robots" content="${escapeHtml(robots)}" />`,
    `<meta property="og:type" content="${escapeHtml(article.seo.openGraph.type || 'article')}" />`,
    `<meta property="og:title" content="${escapeHtml(article.seo.openGraph.title || title)}" />`,
    `<meta property="og:description" content="${escapeHtml(article.seo.openGraph.description || description)}" />`,
    `<meta property="og:image" content="${escapeHtml(ogImg)}" />`,
    `<meta property="og:image:alt" content="${escapeHtml(article.seo.openGraph.imageAlt || title)}" />`,
    `<meta property="og:url" content="${escapeHtml(articleUrl)}" />`,
    `<meta property="og:site_name" content="${escapeHtml(website.siteName)}" />`,
    `<meta name="twitter:card" content="${escapeHtml(article.seo.twitter.card || 'summary_large_image')}" />`,
    `<meta name="twitter:title" content="${escapeHtml(article.seo.twitter.title || title)}" />`,
    `<meta name="twitter:description" content="${escapeHtml(article.seo.twitter.description || description)}" />`,
    `<meta name="twitter:image" content="${escapeHtml(twImg)}" />`,
    `<meta name="twitter:image:alt" content="${escapeHtml(article.seo.twitter.imageAlt || title)}" />`,
    `<script type="application/ld+json">${safeJsonLd}</script>`
  ].join('\n  ');
}
