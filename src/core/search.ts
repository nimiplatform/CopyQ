import { PINNED_TAB_ID, type ClipItem, type ClipMimeType } from './types';

export interface ClipFilterOptions {
  readonly tabId?: string | 'all';
  readonly query?: string;
  readonly regexMode?: boolean;
  readonly mimeFilter?: ClipMimeType | 'all';
  readonly tagFilter?: string | null;
}

export interface ClipFilterResult {
  readonly clips: readonly ClipItem[];
  readonly regexError: string | null;
}

/**
 * Filters and sorts CopyQ clips with instant substring or RegExp matching.
 * Pinned items stay prioritized within standard tabs, sorted by `order` ascending.
 */
export function filterClips(
  clips: readonly ClipItem[],
  options: ClipFilterOptions = {},
): ClipFilterResult {
  const {
    tabId = 'all',
    query = '',
    regexMode = false,
    mimeFilter = 'all',
    tagFilter = null,
  } = options;

  let regex: RegExp | null = null;
  const trimmedQuery = query.trim();

  if (trimmedQuery && regexMode) {
    try {
      regex = new RegExp(trimmedQuery, 'i');
    } catch (cause) {
      return {
        clips: [],
        regexError: cause instanceof Error ? cause.message : 'Invalid regular expression',
      };
    }
  }

  const lowerQuery = trimmedQuery.toLowerCase();

  const matched = clips.filter((clip) => {
    if (tabId === PINNED_TAB_ID) {
      if (!clip.pinned) return false;
    } else if (tabId !== 'all' && clip.tabId !== tabId) {
      return false;
    }

    if (mimeFilter !== 'all' && clip.mime !== mimeFilter) {
      return false;
    }

    if (tagFilter && !clip.tags.includes(tagFilter)) {
      return false;
    }

    if (!trimmedQuery) return true;

    const haystackFields = [
      clip.title,
      clip.content,
      clip.note,
      clip.mime,
      clip.tags.join(' '),
    ];

    if (regex) {
      return haystackFields.some((field) => regex.test(field));
    }
    return haystackFields.some((field) => field.toLowerCase().includes(lowerQuery));
  });

  const sorted = [...matched].sort((a, b) => {
    if (tabId !== PINNED_TAB_ID && a.pinned !== b.pinned) {
      return a.pinned ? -1 : 1;
    }
    if (a.order !== b.order) return a.order - b.order;
    return b.updatedAt.localeCompare(a.updatedAt);
  });

  return {
    clips: sorted,
    regexError: null,
  };
}
