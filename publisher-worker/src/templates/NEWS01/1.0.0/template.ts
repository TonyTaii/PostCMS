import { escapeHtml } from '../../../utils/validation.js';
import type {
  ContentBlock,
  PublishedArticleIndexEntry,
  SitePartials,
  UniversalContentJson,
  WebsiteRuntimeConfig
} from '../../../types.js';

export interface ArticleRenderInput {
  article: UniversalContentJson;
  website: WebsiteRuntimeConfig;
  articleUrl: string;
  seoHeadTags: string;
  bodyHtml: string;
  partials?: SitePartials;
}

export interface ListingRenderInput {
  website: WebsiteRuntimeConfig;
  pageTitle: string;
  pageDescription: string;
  canonicalUrl: string;
  heading: string;
  articles: PublishedArticleIndexEntry[];
  partials?: SitePartials;
}

export interface VersionedTemplate {
  readonly templateId: string;
  readonly version: string;
  renderArticlePage(input: ArticleRenderInput): string;
  renderListingPage(input: ListingRenderInput): string;
  renderBlocks(blocks: ContentBlock[]): string;
}

export const NEWS01_V1_0_0: VersionedTemplate = {
  templateId: 'NEWS01',
  version: '1.0.0',

  renderArticlePage(input: ArticleRenderInput): string {
    const { article, website, seoHeadTags, bodyHtml, partials } = input;
    const featured = article.media.featuredImage;
    const publishedAt = article.publication.publishedAt || article.createdAt;
    const source = article.content.source;
    const headerBlock =
      partials?.headerHtml ||
      `<header class="masthead">
    <p class="masthead-title"><a href="/">${escapeHtml(website.siteName)}</a></p>
    <p class="masthead-sub">${escapeHtml(website.organizationName)}</p>
  </header>`;
    const footerBlock = partials?.footerHtml ? `\n  ${partials.footerHtml}` : '';
    const brandCssTag = partials?.brandCssUrl
      ? `\n  <link rel="stylesheet" href="${escapeHtml(partials.brandCssUrl)}" />`
      : '';
    const brandJsTag = partials?.brandJsUrl
      ? `\n  <script src="${escapeHtml(partials.brandJsUrl)}" defer></script>`
      : '';

    return `<!DOCTYPE html>
<html lang="${escapeHtml(website.language)}">
<head>
  <meta charset="UTF-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1.0" />
  ${seoHeadTags}
  <link rel="stylesheet" href="/assets/styles.css" />${brandCssTag}
</head>
<body>
  ${headerBlock}

  <main class="article-wrap">
    <nav class="breadcrumb" aria-label="Breadcrumb">
      <a href="/">Trang chủ</a> &rsaquo;
      <a href="/category/${escapeHtml(article.content.category.slug)}/">${escapeHtml(article.content.category.name)}</a> &rsaquo;
      <span>${escapeHtml(article.seo.breadcrumbsTitle || article.content.title)}</span>
    </nav>

    <article>
      <div class="kicker">${escapeHtml(article.content.category.name)}</div>
      <h1 class="headline">${escapeHtml(article.content.title)}</h1>
      <p class="standfirst">${escapeHtml(article.content.excerpt)}</p>
      <div class="byline">Bởi <strong>${escapeHtml(article.content.author.name)}</strong> &middot; <time datetime="${escapeHtml(publishedAt)}">${escapeHtml(publishedAt)}</time></div>

      ${
        featured?.src
          ? `<figure class="hero-figure">
        <img src="${escapeHtml(featured.src)}" alt="${escapeHtml(featured.alt)}"${featured.width ? ` width="${featured.width}"` : ''}${featured.height ? ` height="${featured.height}"` : ''} />
        ${featured.caption ? `<figcaption>${escapeHtml(featured.caption)}</figcaption>` : ''}
      </figure>`
          : ''
      }

      <div class="article-body">
        ${bodyHtml}
      </div>

      ${
        source?.name
          ? `<footer class="source-box">
        Nguồn tham khảo: ${
          source.url
            ? `<a href="${escapeHtml(source.url)}" rel="noopener noreferrer" target="_blank">${escapeHtml(source.name)}</a>`
            : escapeHtml(source.name)
        }
      </footer>`
          : ''
      }
    </article>
  </main>${footerBlock}${brandJsTag}
</body>
</html>
`;
  },

  renderListingPage(input: ListingRenderInput): string {
    const { website, pageTitle, pageDescription, canonicalUrl, heading, articles, partials } = input;
    const headerBlock =
      partials?.headerHtml ||
      `<header class="masthead">
    <p class="masthead-title"><a href="/">${escapeHtml(website.siteName)}</a></p>
    <p class="masthead-sub">${escapeHtml(website.organizationName)}</p>
  </header>`;
    const footerBlock = partials?.footerHtml ? `\n  ${partials.footerHtml}` : '';
    const brandCssTag = partials?.brandCssUrl
      ? `\n  <link rel="stylesheet" href="${escapeHtml(partials.brandCssUrl)}" />`
      : '';
    const brandJsTag = partials?.brandJsUrl
      ? `\n  <script src="${escapeHtml(partials.brandJsUrl)}" defer></script>`
      : '';
    const cards = articles
      .map(
        (a) => `    <article class="listing-card">
      ${a.featured_image_url ? `<a href="${escapeHtml(a.article_url)}"><img src="${escapeHtml(a.featured_image_url)}" alt="${escapeHtml(a.featured_image_alt || a.title)}" loading="lazy" /></a>` : ''}
      <div class="kicker"><a href="/category/${escapeHtml(a.category_slug)}/">${escapeHtml(a.category_name)}</a></div>
      <h2><a href="${escapeHtml(a.article_url)}">${escapeHtml(a.title)}</a></h2>
      <p>${escapeHtml(a.excerpt)}</p>
      <div class="byline">${escapeHtml(a.author_name)} &middot; <time datetime="${escapeHtml(a.published_at)}">${escapeHtml(a.published_at)}</time></div>
    </article>`
      )
      .join('\n');

    return `<!DOCTYPE html>
<html lang="${escapeHtml(website.language)}">
<head>
  <meta charset="UTF-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1.0" />
  <title>${escapeHtml(pageTitle)}</title>
  <meta name="description" content="${escapeHtml(pageDescription)}" />
  <link rel="canonical" href="${escapeHtml(canonicalUrl)}" />
  <meta name="robots" content="index, follow" />
  <link rel="stylesheet" href="/assets/styles.css" />${brandCssTag}
</head>
<body>
  ${headerBlock}
  <main class="listing-wrap">
    <h1>${escapeHtml(heading)}</h1>
    <section class="listing-grid">
${cards}
    </section>
  </main>${footerBlock}${brandJsTag}
</body>
</html>
`;
  },

  renderBlocks(blocks: ContentBlock[]): string {
    return blocks
      .map((block) => {
        switch (block.type) {
          case 'paragraph':
            return `<p>${escapeHtml(block.text)}</p>`;
          case 'heading': {
            const lvl = Math.min(6, Math.max(2, Number(block.level) || 2));
            const idAttr = block.anchor ? ` id="${escapeHtml(block.anchor)}"` : '';
            return `<h${lvl}${idAttr}>${escapeHtml(block.text)}</h${lvl}>`;
          }
          case 'image':
            return `<figure><img src="${escapeHtml(block.src)}" alt="${escapeHtml(block.alt)}" loading="lazy" />${
              block.caption ? `<figcaption>${escapeHtml(block.caption)}</figcaption>` : ''
            }</figure>`;
          case 'gallery':
            return `<div class="cms-gallery">${block.items
              .map((it) => `<img src="${escapeHtml(it.src)}" alt="${escapeHtml(it.alt)}" loading="lazy" />`)
              .join('')}</div>`;
          case 'quote':
            return `<blockquote><p>${escapeHtml(block.text)}</p>${
              block.attribution ? `<footer>— ${escapeHtml(block.attribution)}</footer>` : ''
            }</blockquote>`;
          case 'list': {
            const tag = block.style === 'ordered' ? 'ol' : 'ul';
            return `<${tag}>${block.items.map((it) => `<li>${escapeHtml(it)}</li>`).join('')}</${tag}>`;
          }
          case 'table': {
            const cap = block.caption ? `<caption>${escapeHtml(block.caption)}</caption>` : '';
            const thead = `<thead><tr>${block.headers.map((h) => `<th>${escapeHtml(h)}</th>`).join('')}</tr></thead>`;
            const tbody = `<tbody>${block.rows
              .map((row) => `<tr>${row.map((c) => `<td>${escapeHtml(c)}</td>`).join('')}</tr>`)
              .join('')}</tbody>`;
            return `<table>${cap}${thead}${tbody}</table>`;
          }
          case 'video':
          case 'embed':
            return `<p><a href="${escapeHtml(block.url)}" rel="noopener noreferrer" target="_blank">${escapeHtml(block.title || block.url)}</a></p>`;
          case 'separator':
            return '<hr />';
        }
      })
      .join('\n');
  }
};
