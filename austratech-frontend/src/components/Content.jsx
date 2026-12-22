import React from 'react';
import { mediaUrl } from '../lib/api';

export function Image({ media, alt = '', className = '', ...props }) {
  const src = mediaUrl(media);
  if (!src) return <div className={`image-placeholder ${className}`} aria-label="Image unavailable" />;
  return <img src={src} alt={alt || media?.alt || ''} loading="lazy" className={className} {...props} onError={(e) => { e.currentTarget.style.display = 'none'; }} />;
}

function Marks({ marks = [], children }) {
  return marks.reduce((node, mark) => {
    if (mark.type === 'bold') return <strong>{node}</strong>;
    if (mark.type === 'italic') return <em>{node}</em>;
    if (mark.type === 'underline') return <u>{node}</u>;
    if (mark.type === 'code') return <code>{node}</code>;
    if (mark.type === 'link') return <a href={mark.attrs?.href} target="_blank" rel="noreferrer">{node}</a>;
    return node;
  }, children);
}
function Node({ node }) {
  if (!node) return null;
  const children = (node.content || []).map((child, i) => <Node key={i} node={child} />);
  if (node.type === 'text') return <Marks marks={node.marks}><>{node.text}</></Marks>;
  if (node.type === 'paragraph') return <p>{children}</p>;
  if (node.type === 'heading') { const Tag = `h${Math.min(4, Math.max(2, node.attrs?.level || 2))}`; return <Tag>{children}</Tag>; }
  if (node.type === 'bulletList') return <ul>{children}</ul>;
  if (node.type === 'orderedList') return <ol>{children}</ol>;
  if (node.type === 'listItem') return <li>{children}</li>;
  if (node.type === 'blockquote') return <blockquote>{children}</blockquote>;
  if (node.type === 'horizontalRule') return <hr />;
  if (node.type === 'hardBreak') return <br />;
  if (node.type === 'image') return <img src={node.attrs?.src} alt={node.attrs?.alt || ''} />;
  return <>{children}</>;
}
export function RichText({ value, className = '' }) {
  if (!value) return null;
  if (typeof value === 'string') return <div className={className}>{value}</div>;
  return <div className={`prose-content ${className}`}><Node node={value} /></div>;
}
