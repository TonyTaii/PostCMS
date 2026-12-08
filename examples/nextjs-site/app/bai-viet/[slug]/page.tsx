import React from 'react';
import { notFound } from 'next/navigation';
import { ArticleTemplate } from '../../../components/ArticleTemplate';
import { getAllPublishedArticles, getArticleBySlug } from '../../../lib/cms-adapter.mjs';

export async function generateStaticParams() {
  return getAllPublishedArticles().map((article: any) => ({
    slug: article.content.slug
  }));
}

export async function generateMetadata({ params }: { params: Promise<{ slug: string }> }) {
  const { slug } = await params;
  const adapted = getArticleBySlug(slug);
  if (!adapted) return {};
  return adapted.nextMetadata;
}

export default async function PostPage({ params }: { params: Promise<{ slug: string }> }) {
  const { slug } = await params;
  const adapted = getArticleBySlug(slug);
  if (!adapted) notFound();

  return (
    <>
      <script
        type="application/ld+json"
        dangerouslySetInnerHTML={{
          __html: JSON.stringify(adapted.jsonLd).replace(/</g, '\\u003c')
        }}
      />
      <ArticleTemplate fields={adapted.fields} isPreview={false} />
    </>
  );
}
