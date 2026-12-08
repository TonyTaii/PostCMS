import { escapeHtml, isSafeUrl } from './sanitizer.js';

/**
 * Framework-agnostic SEO Metadata, Schema.org JSON-LD, Semantic Block HTML,
 * Sitemap, and Robots.txt builder.
 */

export function resolveAbsoluteUrl(pathOrUrl, siteUrl) {
  if (!pathOrUrl) return '';
  if (/^https?:\/\//i.test(pathOrUrl)) return pathOrUrl;
  const base = String(siteUrl || '').replace(/\/+$/, '');
  const rel = String(pathOrUrl).startsWith('/') ? pathOrUrl : `/${pathOrUrl}`;
  return `${base}${rel}`;
}

export function buildArticleUrl(article, websiteConfig) {
  const base = String(websiteConfig.siteUrl || '').replace(/\/+$/, '');
  const pattern = websiteConfig.postTemplate?.routePattern || '/posts/{slug}';
  const slug = article.content?.slug || '';
  const categorySlug = article.content?.category?.slug || 'news';
  const resolvedPath = pattern
    .replace('{slug}', encodeURIComponent(slug))
    .replace('{category}', encodeURIComponent(categorySlug));
  return `${base}${resolvedPath.startsWith('/') ? resolvedPath : `/${resolvedPath}`}`;
}

export function buildRobotsDirective(seoRobots = {}, { isPreview = false } = {}) {
  if (isPreview) {
    return 'noindex, nofollow, noarchive, nosnippet';
  }
  const parts = [
    seoRobots.index === false ? 'noindex' : 'index',
    seoRobots.follow === false ? 'nofollow' : 'follow'
  ];
  if (seoRobots.noarchive) parts.push('noarchive');
  if (seoRobots.nosnippet) parts.push('nosnippet');
  if (typeof seoRobots.maxSnippet === 'number') parts.push(`max-snippet:${seoRobots.maxSnippet}`);
  if (seoRobots.maxImagePreview) parts.push(`max-image-preview:${seoRobots.maxImagePreview}`);
  if (typeof seoRobots.maxVideoPreview === 'number') {
    parts.push(`max-video-preview:${seoRobots.maxVideoPreview}`);
  }
  return parts.join(', ');
}

export function buildSeoMetadata(article, websiteConfig, { isPreview = false } = {}) {
  const articleUrl = buildArticleUrl(article, websiteConfig);
  const canonical = isPreview
    ? articleUrl
    : article.seo?.canonical
      ? article.seo.canonical
      : articleUrl;

  const title = article.seo?.title || article.content?.title || '';
  const description = article.seo?.description || article.content?.excerpt || '';
  const ogImageRaw = article.seo?.openGraph?.image || article.media?.featuredImage?.src || '';
  const ogImage = resolveAbsoluteUrl(ogImageRaw, websiteConfig.siteUrl);
  const ogImageAlt =
    article.seo?.openGraph?.imageAlt || article.media?.featuredImage?.alt || title;

  const twitterImageRaw = article.seo?.twitter?.image || ogImageRaw;
  const twitterImage = resolveAbsoluteUrl(twitterImageRaw, websiteConfig.siteUrl);

  return {
    title,
    description,
    canonical,
    robots: buildRobotsDirective(article.seo?.robots, { isPreview }),
    isPreview,
    openGraph: {
      type: article.seo?.openGraph?.type || 'article',
      title: article.seo?.openGraph?.title || title,
      description: article.seo?.openGraph?.description || description,
      image: ogImage,
      imageAlt: ogImageAlt,
      url: articleUrl,
      siteName: websiteConfig.siteName,
      locale: websiteConfig.seo?.locale || article.seo?.openGraph?.locale || 'vi_VN',
      publishedTime: article.publication?.publishedAt || undefined,
      modifiedTime: article.publication?.modifiedAt || article.updatedAt || undefined,
      section: article.content?.category?.name || undefined,
      tags: (article.content?.tags || []).map((t) => t.name)
    },
    twitter: {
      card: article.seo?.twitter?.card || 'summary_large_image',
      title: article.seo?.twitter?.title || title,
      description: article.seo?.twitter?.description || description,
      image: twitterImage,
      imageAlt: article.seo?.twitter?.imageAlt || ogImageAlt,
      site: websiteConfig.seo?.twitterHandle || undefined
    }
  };
}

export function buildJsonLd(article, websiteConfig) {
  const siteUrl = String(websiteConfig.siteUrl || '').replace(/\/+$/, '');
  const articleUrl = buildArticleUrl(article, websiteConfig);
  const orgId = `${siteUrl}/#organization`;
  const websiteId = `${siteUrl}/#website`;
  const webpageId = `${articleUrl}#webpage`;
  const breadcrumbId = `${articleUrl}#breadcrumb`;
  const articleId = `${articleUrl}#article`;

  const logoUrl = resolveAbsoluteUrl(websiteConfig.seo?.logo || '/logo.png', siteUrl);
  const featured = article.media?.featuredImage;
  const featuredUrl = featured ? resolveAbsoluteUrl(featured.src, siteUrl) : undefined;

  const graph = [
    {
      '@type': 'Organization',
      '@id': orgId,
      name: websiteConfig.seo?.organizationName || websiteConfig.siteName,
      url: websiteConfig.seo?.organizationUrl || siteUrl,
      logo: {
        '@type': 'ImageObject',
        url: logoUrl
      }
    },
    {
      '@type': 'WebSite',
      '@id': websiteId,
      url: siteUrl,
      name: websiteConfig.siteName,
      inLanguage: websiteConfig.language || article.publication?.language || 'vi-VN',
      publisher: { '@id': orgId }
    },
    {
      '@type': article.seo?.schema?.pageType || 'WebPage',
      '@id': webpageId,
      url: articleUrl,
      name: article.seo?.title || article.content?.title,
      description: article.seo?.description || article.content?.excerpt,
      isPartOf: { '@id': websiteId },
      breadcrumb: { '@id': breadcrumbId },
      inLanguage: article.publication?.language || websiteConfig.language || 'vi-VN'
    },
    {
      '@type': 'BreadcrumbList',
      '@id': breadcrumbId,
      itemListElement: [
        {
          '@type': 'ListItem',
          position: 1,
          name: 'Home',
          item: `${siteUrl}/`
        },
        ...(article.content?.category?.name
          ? [
              {
                '@type': 'ListItem',
                position: 2,
                name: article.content.category.name,
                item: `${siteUrl}/category/${encodeURIComponent(article.content.category.slug)}`
              }
            ]
          : []),
        {
          '@type': 'ListItem',
          position: article.content?.category?.name ? 3 : 2,
          name: article.seo?.breadcrumbsTitle || article.content?.title,
          item: articleUrl
        }
      ]
    },
    {
      '@type': article.seo?.schema?.articleType || 'NewsArticle',
      '@id': articleId,
      isPartOf: { '@id': webpageId },
      mainEntityOfPage: { '@id': webpageId },
      headline: article.content?.title,
      description: article.seo?.description || article.content?.excerpt,
      datePublished: article.publication?.publishedAt || article.createdAt,
      dateModified: article.publication?.modifiedAt || article.updatedAt,
      inLanguage: article.publication?.language || websiteConfig.language || 'vi-VN',
      author: {
        '@type': 'Person',
        name: article.content?.author?.name || 'Editorial Team',
        ...(article.content?.author?.url ? { url: article.content.author.url } : {})
      },
      publisher: { '@id': orgId },
      ...(featuredUrl
        ? {
            image: {
              '@type': 'ImageObject',
              url: featuredUrl,
              ...(featured.width ? { width: featured.width } : {}),
              ...(featured.height ? { height: featured.height } : {}),
              ...(featured.caption ? { caption: featured.caption } : {})
            }
          }
        : {}),
      ...(article.content?.category?.name
        ? { articleSection: article.content.category.name }
        : {}),
      ...(Array.isArray(article.content?.tags) && article.content.tags.length > 0
        ? { keywords: article.content.tags.map((t) => t.name).join(', ') }
        : {})
    }
  ];

  // Append VideoObject nodes if article contains video blocks
  const videoBlocks = (article.content?.content || []).filter((b) => b.type === 'video');
  videoBlocks.forEach((vb, idx) => {
    graph.push({
      '@type': 'VideoObject',
      '@id': `${articleUrl}#video-${idx + 1}`,
      name: vb.title,
      description: vb.caption || vb.title,
      contentUrl: vb.url,
      ...(vb.thumbnailUrl ? { thumbnailUrl: resolveAbsoluteUrl(vb.thumbnailUrl, siteUrl) } : {}),
      ...(vb.uploadDate ? { uploadDate: vb.uploadDate } : {}),
      ...(vb.duration ? { duration: vb.duration } : {})
    });
  });

  return {
    '@context': 'https://schema.org',
    '@graph': graph
  };
}

export function renderSeoHeadTags(seoMeta, jsonLd) {
  const tags = [
    `<title>${escapeHtml(seoMeta.title)}</title>`,
    `<meta name="description" content="${escapeHtml(seoMeta.description)}" />`,
    `<link rel="canonical" href="${escapeHtml(seoMeta.canonical)}" />`,
    `<meta name="robots" content="${escapeHtml(seoMeta.robots)}" />`,
    `<meta property="og:type" content="${escapeHtml(seoMeta.openGraph.type)}" />`,
    `<meta property="og:title" content="${escapeHtml(seoMeta.openGraph.title)}" />`,
    `<meta property="og:description" content="${escapeHtml(seoMeta.openGraph.description)}" />`,
    `<meta property="og:image" content="${escapeHtml(seoMeta.openGraph.image)}" />`,
    `<meta property="og:image:alt" content="${escapeHtml(seoMeta.openGraph.imageAlt)}" />`,
    `<meta property="og:url" content="${escapeHtml(seoMeta.openGraph.url)}" />`,
    `<meta property="og:site_name" content="${escapeHtml(seoMeta.openGraph.siteName)}" />`,
    `<meta property="og:locale" content="${escapeHtml(seoMeta.openGraph.locale)}" />`,
    `<meta name="twitter:card" content="${escapeHtml(seoMeta.twitter.card)}" />`,
    `<meta name="twitter:title" content="${escapeHtml(seoMeta.twitter.title)}" />`,
    `<meta name="twitter:description" content="${escapeHtml(seoMeta.twitter.description)}" />`,
    `<meta name="twitter:image" content="${escapeHtml(seoMeta.twitter.image)}" />`,
    `<meta name="twitter:image:alt" content="${escapeHtml(seoMeta.twitter.imageAlt)}" />`
  ];

  if (seoMeta.openGraph.publishedTime) {
    tags.push(
      `<meta property="article:published_time" content="${escapeHtml(seoMeta.openGraph.publishedTime)}" />`
    );
  }
  if (seoMeta.openGraph.modifiedTime) {
    tags.push(
      `<meta property="article:modified_time" content="${escapeHtml(seoMeta.openGraph.modifiedTime)}" />`
    );
  }
  if (seoMeta.openGraph.section) {
    tags.push(
      `<meta property="article:section" content="${escapeHtml(seoMeta.openGraph.section)}" />`
    );
  }

  if (jsonLd) {
    const safeJson = JSON.stringify(jsonLd).replace(/</g, '\\u003c');
    tags.push(`<script type="application/ld+json">${safeJson}</script>`);
  }

  return tags.join('\n  ');
}

/**
 * Pure semantic HTML renderer for Structured Content Blocks.
 * Escapes all text and never executes embedded JS or raw HTML.
 */
export function renderContentBlocksToHtml(blocks = []) {
  return blocks
    .map((block) => {
      switch (block.type) {
        case 'paragraph':
          return `<p>${escapeHtml(block.text)}</p>`;
        case 'heading': {
          const level = Math.min(6, Math.max(2, Number(block.level) || 2));
          const idAttr = block.anchor ? ` id="${escapeHtml(block.anchor)}"` : '';
          return `<h${level}${idAttr}>${escapeHtml(block.text)}</h${level}>`;
        }
        case 'image': {
          const src = isSafeUrl(block.src, { allowRelative: true }) ? escapeHtml(block.src) : '';
          const dims =
            block.width && block.height
              ? ` width="${Number(block.width)}" height="${Number(block.height)}"`
              : '';
          const caption = [block.caption, block.credit ? `(${block.credit})` : '']
            .filter(Boolean)
            .join(' ');
          return `<figure><img src="${src}" alt="${escapeHtml(block.alt)}" loading="lazy"${dims} />${
            caption ? `<figcaption>${escapeHtml(caption)}</figcaption>` : ''
          }</figure>`;
        }
        case 'gallery': {
          const imgs = (block.items || [])
            .filter((item) => isSafeUrl(item.src, { allowRelative: true }))
            .map(
              (item) =>
                `<img src="${escapeHtml(item.src)}" alt="${escapeHtml(item.alt)}" loading="lazy" />`
            )
            .join('');
          return `<div class="cms-gallery">${imgs}${
            block.caption ? `<p class="cms-gallery-caption">${escapeHtml(block.caption)}</p>` : ''
          }</div>`;
        }
        case 'quote': {
          const footer = block.attribution
            ? `<footer>— ${escapeHtml(block.attribution)}</footer>`
            : '';
          return `<blockquote><p>${escapeHtml(block.text)}</p>${footer}</blockquote>`;
        }
        case 'list': {
          const tag = block.style === 'ordered' ? 'ol' : 'ul';
          const items = (block.items || []).map((it) => `<li>${escapeHtml(it)}</li>`).join('');
          return `<${tag}>${items}</${tag}>`;
        }
        case 'table': {
          const caption = block.caption ? `<caption>${escapeHtml(block.caption)}</caption>` : '';
          const thead = `<thead><tr>${(block.headers || [])
            .map((h) => `<th>${escapeHtml(h)}</th>`)
            .join('')}</tr></thead>`;
          const tbody = `<tbody>${(block.rows || [])
            .map(
              (row) =>
                `<tr>${(row || []).map((cell) => `<td>${escapeHtml(cell)}</td>`).join('')}</tr>`
            )
            .join('')}</tbody>`;
          return `<table>${caption}${thead}${tbody}</table>`;
        }
        case 'video': {
          if (!isSafeUrl(block.url, { allowRelative: false })) return '';
          return `<figure class="cms-video"><a href="${escapeHtml(block.url)}" rel="noopener noreferrer" target="_blank">${escapeHtml(block.title)}</a>${
            block.caption ? `<figcaption>${escapeHtml(block.caption)}</figcaption>` : ''
          }</figure>`;
        }
        case 'embed': {
          if (!isSafeUrl(block.url, { allowRelative: false })) return '';
          return `<aside class="cms-embed" data-provider="${escapeHtml(block.provider)}"><a href="${escapeHtml(block.url)}" rel="noopener noreferrer" target="_blank">${escapeHtml(block.title || block.url)}</a></aside>`;
        }
        case 'separator':
          return '<hr />';
        default:
          return '';
      }
    })
    .filter(Boolean)
    .join('\n');
}

export function buildSitemapXml(articles, websiteConfig) {
  const siteUrl = String(websiteConfig.siteUrl || '').replace(/\/+$/, '');
  const indexable = (articles || []).filter(
    (a) => a.status === 'published' && a.seo?.robots?.index !== false
  );

  const urls = [
    `  <url>\n    <loc>${escapeHtml(siteUrl)}/</loc>\n    <changefreq>daily</changefreq>\n    <priority>1.0</priority>\n  </url>`,
    ...indexable.map((article) => {
      const loc = buildArticleUrl(article, websiteConfig);
      const lastmod = article.publication?.modifiedAt || article.updatedAt || article.publication?.publishedAt;
      return [
        '  <url>',
        `    <loc>${escapeHtml(loc)}</loc>`,
        lastmod ? `    <lastmod>${escapeHtml(lastmod)}</lastmod>` : null,
        '    <changefreq>weekly</changefreq>',
        '    <priority>0.8</priority>',
        '  </url>'
      ]
        .filter(Boolean)
        .join('\n');
    })
  ];

  return `<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">\n${urls.join('\n')}\n</urlset>\n`;
}

export function buildRobotsTxt(websiteConfig) {
  const siteUrl = String(websiteConfig.siteUrl || '').replace(/\/+$/, '');
  return [
    'User-agent: *',
    'Allow: /',
    'Disallow: /preview',
    'Disallow: /api/preview',
    '',
    `Sitemap: ${siteUrl}/sitemap.xml`,
    ''
  ].join('\n');
}
