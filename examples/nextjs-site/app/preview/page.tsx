import React from 'react';
import { ArticleTemplate } from '../../components/ArticleTemplate';
import { adaptArticleForTemplate, loadWebsiteConfig, verifyNextPreviewRequest } from '../../lib/cms-adapter.mjs';

export const dynamic = 'force-dynamic';

export const metadata = {
  title: 'Preview Draft — TechPulse Next',
  robots: { index: false, follow: false, nocache: true }
};

export default async function PreviewPage({
  searchParams
}: {
  searchParams: Promise<{ draftId?: string; token?: string }>;
}) {
  const { draftId, token } = await searchParams;
  const secret = process.env.PREVIEW_SECRET || '';
  const workerUrl = (process.env.POSTCMS_WORKER_URL || '').replace(/\/+$/, '');

  const auth = verifyNextPreviewRequest(token || '', secret);
  if (!auth.valid || !draftId || !workerUrl) {
    return (
      <main className="tp-container">
        <h1>Preview Unauthorized</h1>
        <p>Token không hợp lệ hoặc đã hết hạn ({auth.reason || 'missing draftId/workerUrl'}).</p>
      </main>
    );
  }

  const resp = await fetch(
    `${workerUrl}/preview/draft/${encodeURIComponent(draftId)}?token=${encodeURIComponent(token || '')}`,
    { cache: 'no-store' }
  );
  if (!resp.ok) {
    return (
      <main className="tp-container">
        <h1>Draft Not Found</h1>
        <p>Bản nháp đã hết hạn hoặc không tồn tại.</p>
      </main>
    );
  }

  const { article } = await resp.json();
  const adapted = adaptArticleForTemplate(article, loadWebsiteConfig(), { isPreview: true });

  return <ArticleTemplate fields={adapted.fields} isPreview={true} />;
}
