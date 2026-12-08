/**
 * Cloudflare Pages Function — Authenticated Preview Adapter for Static Website.
 * Renders the Draft JSON using the website's real template with X-Robots-Tag: noindex, nofollow.
 */

export async function onRequestGet(context) {
  const { request, env } = context;
  const url = new URL(request.url);
  const draftId = url.searchParams.get('draftId') || '';
  const token = url.searchParams.get('token') || request.headers.get('X-Preview-Token') || '';

  if (!draftId || !token) {
    return new Response('Missing draftId or preview token', {
      status: 401,
      headers: { 'X-Robots-Tag': 'noindex, nofollow' }
    });
  }

  if (!env.POSTCMS_WORKER_URL) {
    return new Response('POSTCMS_WORKER_URL is not configured', {
      status: 500,
      headers: { 'X-Robots-Tag': 'noindex, nofollow' }
    });
  }

  const workerResp = await fetch(
    `${env.POSTCMS_WORKER_URL.replace(/\/+$/, '')}/preview/draft/${encodeURIComponent(draftId)}?token=${encodeURIComponent(token)}`
  );

  if (!workerResp.ok) {
    return new Response('Preview token invalid or draft expired', {
      status: 401,
      headers: { 'X-Robots-Tag': 'noindex, nofollow' }
    });
  }

  const data = await workerResp.json();
  const article = data.article;

  // Render minimal preview shell using the site's own /styles.css and enforcing noindex
  const html = `<!DOCTYPE html>
<html lang="vi-VN">
<head>
  <meta charset="UTF-8" />
  <title>[PREVIEW] ${escapeHtml(article.seo?.title || article.content?.title || '')}</title>
  <meta name="robots" content="noindex, nofollow, noarchive, nosnippet" />
  <link rel="stylesheet" href="/styles.css" />
</head>
<body>
  <div class="preview-banner">PREVIEW MODE — Draft only (Not published, not indexed)</div>
  <header class="masthead">
    <p class="masthead-title">Daily Brief</p>
    <p class="masthead-sub">Independent Static Newspaper Edition</p>
  </header>
  <main class="article-wrap">
    <article>
      <div class="kicker">${escapeHtml(article.content?.category?.name || '')}</div>
      <h1 class="headline">${escapeHtml(article.content?.title || '')}</h1>
      <p class="standfirst">${escapeHtml(article.content?.excerpt || '')}</p>
      <div class="article-body">
        ${(article.content?.content || []).map((b) => b.text ? `<p>${escapeHtml(b.text)}</p>` : '').join('\n')}
      </div>
    </article>
  </main>
</body>
</html>`;

  return new Response(html, {
    status: 200,
    headers: {
      'Content-Type': 'text/html; charset=utf-8',
      'X-Robots-Tag': 'noindex, nofollow, noarchive, nosnippet',
      'Cache-Control': 'no-store'
    }
  });
}

function escapeHtml(s) {
  return String(s || '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}
