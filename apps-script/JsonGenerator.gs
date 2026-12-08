/**
 * Module D — Universal Content JSON Generator (Project-Tab Aware).
 * Strictly produces CONTENT_SCHEMA.json v1.0.0 JSON + Image references
 * ready to be mapped by ANY website adapter (Next.js, Static HTML/CSS/JS, Astro...).
 */

function buildUniversalJsonFromProjectSheet_(projectSheet, articleId, siteRow) {
  const row = findRowByColumn_(projectSheet, 'Article ID', articleId);
  if (!row) throw new Error('Article "' + articleId + '" not found in ' + projectSheet.getName() + '.');

  const settings = getSettings_();
  const blocks = safeJsonParse_(row['Structured Content Blocks (JSON)'], []);
  const sourceObj = safeJsonParse_(row['Source Attribution (JSON)'], {
    name: row['Source Name'] || 'Original',
    url: row['Source URL'] || 'https://example.com',
    type: row['Source Type'] || 'article'
  });

  // Auto-compute image public path if Featured Image Path is blank but Image Filename + site Image Public Base URL exist
  let featuredSrc = String(row['Featured Image Path'] || '').trim();
  const filename = String(row['Image Filename'] || '').trim();
  if (!featuredSrc && filename && siteRow) {
    const base = String(siteRow['Image Public Base URL'] || '/images/posts').replace(/\/+$/, '');
    featuredSrc = base + '/' + articleId + '/' + filename;
  }

  const featuredImage = {
    src: featuredSrc,
    alt: String(row['Image Alt Text'] || row['Title'] || '').trim(),
    mimeType: String(row['Image MIME Type'] || 'image/webp').trim()
  };
  if (row['Image Caption']) featuredImage.caption = String(row['Image Caption']);
  if (row['Image Credit']) featuredImage.credit = String(row['Image Credit']);
  if (row['Image Width']) featuredImage.width = Number(row['Image Width']);
  if (row['Image Height']) featuredImage.height = Number(row['Image Height']);
  if (row['Image License / Rights']) featuredImage.license = String(row['Image License / Rights']);
  if (row['Original Image URL']) featuredImage.originalUrl = String(row['Original Image URL']);

  const categoryName = String(row['Category'] || 'Tin tức').trim();
  const tags = String(row['Tags'] || '')
    .split(',')
    .map(function (t) { return t.trim(); })
    .filter(Boolean)
    .map(function (t) { return { name: t, slug: slugify_(t) }; });

  const robots = safeJsonParse_(row['Robots Directives (JSON)'], { index: true, follow: true, maxImagePreview: 'large' });
  const openGraph = safeJsonParse_(row['Open Graph (JSON)'], {
    type: 'article',
    title: row['SEO Title'] || row['Title'],
    description: row['Meta Description'] || row['Excerpt'],
    image: featuredImage.src,
    imageAlt: featuredImage.alt,
    locale: settings.defaultLanguage.replace('-', '_')
  });
  if (!openGraph.image) openGraph.image = featuredImage.src;
  if (!openGraph.imageAlt) openGraph.imageAlt = featuredImage.alt;

  const twitter = safeJsonParse_(row['Twitter Card (JSON)'], {
    card: 'summary_large_image',
    title: row['SEO Title'] || row['Title'],
    description: row['Meta Description'] || row['Excerpt'],
    image: featuredImage.src,
    imageAlt: featuredImage.alt
  });
  if (!twitter.image) twitter.image = featuredImage.src;
  if (!twitter.imageAlt) twitter.imageAlt = featuredImage.alt;

  const synonyms = String(row['Keyphrase Synonyms'] || '')
    .split(',')
    .map(function (s) { return s.trim(); })
    .filter(Boolean);

  const now = new Date().toISOString();
  const websiteId = getWebsiteIdFromSheet_(projectSheet);

  return {
    schemaVersion: SCHEMA_VERSION,
    id: String(articleId),
    status: String(row['Editorial Status'] || 'draft'),
    createdAt: row['Date Added'] ? toIso_(row['Date Added']) : now,
    updatedAt: row['Modified Date'] ? toIso_(row['Modified Date']) : now,
    content: {
      title: String(row['Title'] || '').trim(),
      slug: slugify_(row['Slug'] || row['Title']),
      excerpt: String(row['Excerpt'] || '').trim(),
      content: blocks,
      category: { name: categoryName, slug: slugify_(categoryName) },
      tags: tags,
      author: { name: String(row['Author'] || 'Ban Biên Tập').trim() },
      source: sourceObj
    },
    media: {
      featuredImage: featuredImage
    },
    seo: {
      title: String(row['SEO Title'] || row['Title'] || '').trim(),
      description: String(row['Meta Description'] || row['Excerpt'] || '').trim(),
      focusKeyphrase: String(row['Focus Keyphrase'] || '').trim(),
      keyphraseSynonyms: synonyms,
      canonical: row['Canonical'] ? String(row['Canonical']).trim() : null,
      breadcrumbsTitle: String(row['Breadcrumb Title'] || row['Title'] || '').trim(),
      robots: robots,
      openGraph: openGraph,
      twitter: twitter,
      schema: {
        pageType: 'WebPage',
        articleType: String(row['Schema Type'] || 'NewsArticle')
      }
    },
    publication: {
      publishedAt: row['Publication Date'] ? toIso_(row['Publication Date']) : null,
      modifiedAt: row['Modified Date'] ? toIso_(row['Modified Date']) : now,
      language: settings.defaultLanguage
    },
    distribution: {
      targets: websiteId ? [websiteId] : [],
      overrides: {}
    }
  };
}

function safeJsonParse_(str, fallback) {
  if (!str) return fallback;
  if (typeof str === 'object') return str;
  try {
    return JSON.parse(String(str));
  } catch (e) {
    return fallback;
  }
}

function toIso_(val) {
  if (val instanceof Date) return val.toISOString();
  const parsed = new Date(val);
  return isNaN(parsed.getTime()) ? new Date().toISOString() : parsed.toISOString();
}
