import React from 'react';
import type { ClipMimeType } from '@/core/types';

interface MimeBadgeProps {
  readonly mime: ClipMimeType;
  readonly compact?: boolean;
}

const MIME_STYLES: Record<
  ClipMimeType,
  { readonly bg: string; readonly color: string; readonly border: string }
> = {
  'text/plain': {
    bg: 'var(--cq-surface-elevated)',
    color: 'var(--cq-text-muted)',
    border: 'var(--cq-border)',
  },
  'code/ts': {
    bg: 'var(--cq-info-soft)',
    color: 'var(--cq-info)',
    border: 'color-mix(in srgb, var(--cq-info) 32%, transparent)',
  },
  'text/markdown': {
    bg: 'var(--cq-purple-soft)',
    color: 'var(--cq-purple)',
    border: 'color-mix(in srgb, var(--cq-purple) 32%, transparent)',
  },
  'application/json': {
    bg: 'var(--cq-warn-soft)',
    color: 'var(--cq-warn)',
    border: 'var(--cq-warn-border)',
  },
  'redacted/secret': {
    bg: 'var(--cq-danger-soft)',
    color: 'var(--cq-danger)',
    border: 'var(--cq-danger-border)',
  },
};

export const MimeBadge: React.FC<MimeBadgeProps> = ({ mime, compact = false }) => {
  const style = MIME_STYLES[mime];
  return (
    <span
      className={`cq-mono inline-flex items-center rounded border font-medium ${
        compact ? 'px-1.5 py-0.5 text-[10px]' : 'px-2 py-0.5 text-[11px]'
      }`}
      style={{
        backgroundColor: style.bg,
        color: style.color,
        borderColor: style.border,
      }}
    >
      {mime}
    </span>
  );
};
