import React from 'react';

interface Block {
  type: string;
  text?: string;
  level?: number;
  anchor?: string;
  style?: 'ordered' | 'unordered';
  items?: string[];
  attribution?: string;
  caption?: string;
  headers?: string[];
  rows?: string[][];
  src?: string;
  alt?: string;
  url?: string;
  title?: string;
}

interface ArticleTemplateProps {
  fields: Record<string, any>;
  isPreview?: boolean;
}

export function ArticleTemplate({ fields, isPreview = false }: ArticleTemplateProps) {
  const blocks: Block[] = Array.isArray(fields.contentBlocks) ? fields.contentBlocks : [];

  return (
    <>
      {isPreview && (
        <div className="tp-preview-bar">
          PREVIEW MODE — Draft rendered with TechPulse Next template (noindex, nofollow)
        </div>
      )}
      <header className="tp-nav">
        <span className="tp-brand">TechPulse Next</span>
        <span>Independent Next.js Tech Edition</span>
      </header>
      <main className="tp-container">
        <article>
          <span className="tp-badge">{fields.categoryLabel}</span>
          <h1 className="tp-title">{fields.postTitle}</h1>
          <p className="tp-lead">{fields.leadText}</p>
          <div className="tp-meta">
            Tác giả: <strong>{fields.authorName}</strong> &middot;{' '}
            <time dateTime={fields.publishedDate}>{fields.publishedDate}</time>
          </div>

          {fields.coverImage && (
            <figure className="tp-hero">
              <img src={fields.coverImage} alt={fields.coverAlt || fields.postTitle} />
              {fields.coverCaption && <figcaption>{fields.coverCaption}</figcaption>}
            </figure>
          )}

          <div className="tp-prose">
            {blocks.map((block, i) => {
              switch (block.type) {
                case 'paragraph':
                  return <p key={i}>{block.text}</p>;
                case 'heading': {
                  const Tag = (`h${Math.min(6, Math.max(2, block.level || 2))}`) as keyof React.JSX.IntrinsicElements;
                  return <Tag key={i} id={block.anchor}>{block.text}</Tag>;
                }
                case 'list': {
                  const ListTag = block.style === 'ordered' ? 'ol' : 'ul';
                  return (
                    <ListTag key={i}>
                      {(block.items || []).map((item, j) => <li key={j}>{item}</li>)}
                    </ListTag>
                  );
                }
                case 'quote':
                  return (
                    <blockquote key={i}>
                      <p>{block.text}</p>
                      {block.attribution && <footer>— {block.attribution}</footer>}
                    </blockquote>
                  );
                case 'table':
                  return (
                    <table key={i}>
                      {block.caption && <caption>{block.caption}</caption>}
                      <thead>
                        <tr>{(block.headers || []).map((h, j) => <th key={j}>{h}</th>)}</tr>
                      </thead>
                      <tbody>
                        {(block.rows || []).map((row, r) => (
                          <tr key={r}>{row.map((cell, c) => <td key={c}>{cell}</td>)}</tr>
                        ))}
                      </tbody>
                    </table>
                  );
                case 'image':
                  return (
                    <figure key={i}>
                      <img src={block.src} alt={block.alt || ''} />
                      {block.caption && <figcaption>{block.caption}</figcaption>}
                    </figure>
                  );
                case 'separator':
                  return <hr key={i} />;
                default:
                  return null;
              }
            })}
          </div>

          {fields.sourceUrl && (
            <footer className="tp-meta" style={{ marginTop: 40 }}>
              Nguồn tham khảo:{' '}
              <a href={fields.sourceUrl} rel="noopener noreferrer" target="_blank">
                {fields.sourceName || fields.sourceUrl}
              </a>
            </footer>
          )}
        </article>
      </main>
    </>
  );
}
