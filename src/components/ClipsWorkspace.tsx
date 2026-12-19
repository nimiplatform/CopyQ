import React, { useMemo, useState } from 'react';
import {
  ArrowDown,
  ArrowUp,
  Check,
  Copy,
  FolderPlus,
  Layers,
  Pin,
  PinOff,
  Plus,
  Regex,
  Search,
  ShieldAlert,
  ShieldCheck,
  Sparkles,
  Tag,
  Trash2,
  Wand2,
  X,
} from 'lucide-react';
import { applyCommandToText } from '@/core/commands';
import { copyTextToClipboard } from '@/core/clipboard';
import { redactText } from '@/core/redactor';
import { filterClips } from '@/core/search';
import {
  PINNED_TAB_ID,
  type ClipItem,
  type ClipMimeType,
  type ClipTab,
  type CommandRule,
} from '@/core/types';
import { MimeBadge } from './MimeBadge';

interface ClipsWorkspaceProps {
  readonly tabs: readonly ClipTab[];
  readonly clips: readonly ClipItem[];
  readonly commands: readonly CommandRule[];
  readonly activeTabId: string;
  readonly selectedClipId: string | null;
  readonly onSelectTab: (tabId: string) => void;
  readonly onAddTab: (name: string) => void;
  readonly onSelectClip: (clipId: string | null) => void;
  readonly onUpdateClip: (
    clipId: string,
    patch: Partial<
      Pick<ClipItem, 'title' | 'content' | 'mime' | 'tabId' | 'tags' | 'pinned' | 'note'>
    >,
  ) => void;
  readonly onDeleteClip: (clipId: string) => void;
  readonly onRecordCopy: (clipId: string) => void;
  readonly onReorderClip: (clipId: string, direction: 'up' | 'down') => void;
  readonly onMergeClips: (clipIds: readonly string[]) => void;
  readonly onOpenQuickAdd: () => void;
  readonly onOpenAssistantForClip: (clipId: string) => void;
}

const MIME_FILTERS: readonly (ClipMimeType | 'all')[] = [
  'all',
  'text/plain',
  'code/ts',
  'text/markdown',
  'application/json',
  'redacted/secret',
];

export const ClipsWorkspace: React.FC<ClipsWorkspaceProps> = ({
  tabs,
  clips,
  commands,
  activeTabId,
  selectedClipId,
  onSelectTab,
  onAddTab,
  onSelectClip,
  onUpdateClip,
  onDeleteClip,
  onRecordCopy,
  onReorderClip,
  onMergeClips,
  onOpenQuickAdd,
  onOpenAssistantForClip,
}) => {
  const [searchQuery, setSearchQuery] = useState('');
  const [regexMode, setRegexMode] = useState(false);
  const [mimeFilter, setMimeFilter] = useState<ClipMimeType | 'all'>('all');
  const [tagFilter, setTagFilter] = useState<string | null>(null);
  const [checkedIds, setCheckedIds] = useState<string[]>([]);
  const [copiedId, setCopiedId] = useState<string | null>(null);
  const [newTabOpen, setNewTabOpen] = useState(false);
  const [newTabName, setNewTabName] = useState('');
  const [newTagInput, setNewTagInput] = useState('');
  const [actionNotice, setActionNotice] = useState<string | null>(null);

  const tabCounts = useMemo(() => {
    const counts: Record<string, number> = {};
    let pinned = 0;
    for (const clip of clips) {
      counts[clip.tabId] = (counts[clip.tabId] ?? 0) + 1;
      if (clip.pinned) pinned += 1;
    }
    counts[PINNED_TAB_ID] = pinned;
    return counts;
  }, [clips]);

  const allTags = useMemo(() => {
    const counts = new Map<string, number>();
    for (const clip of clips) {
      for (const tag of clip.tags) {
        counts.set(tag, (counts.get(tag) ?? 0) + 1);
      }
    }
    return [...counts.entries()].sort((a, b) => b[1] - a[1]).slice(0, 12);
  }, [clips]);

  const filtered = useMemo(
    () =>
      filterClips(clips, {
        tabId: activeTabId,
        query: searchQuery,
        regexMode,
        mimeFilter,
        tagFilter,
      }),
    [clips, activeTabId, searchQuery, regexMode, mimeFilter, tagFilter],
  );

  const selectedClip = useMemo(() => {
    if (selectedClipId) {
      const exact = clips.find((c) => c.id === selectedClipId);
      if (exact) return exact;
    }
    return filtered.clips[0] ?? null;
  }, [clips, selectedClipId, filtered.clips]);

  const selectedRedaction = useMemo(
    () => (selectedClip ? redactText(selectedClip.content) : null),
    [selectedClip],
  );

  const quickCommands = useMemo(
    () => commands.filter((c) => c.enabled && c.builtIn),
    [commands],
  );

  const handleCopy = async (clip: ClipItem) => {
    await copyTextToClipboard(clip.content);
    onRecordCopy(clip.id);
    setCopiedId(clip.id);
    setTimeout(() => {
      setCopiedId((prev) => (prev === clip.id ? null : prev));
    }, 1800);
  };

  const toggleChecked = (clipId: string) => {
    setCheckedIds((prev) =>
      prev.includes(clipId) ? prev.filter((id) => id !== clipId) : [...prev, clipId],
    );
  };

  const handleMergeSelected = () => {
    const validIds = checkedIds.filter((id) => clips.some((c) => c.id === id));
    if (validIds.length < 2) return;
    onMergeClips(validIds);
    setCheckedIds([]);
    setActionNotice(`Merged ${validIds.length} clips into a combined snippet.`);
    setTimeout(() => setActionNotice(null), 3000);
  };

  const handleCreateTab = (event: React.FormEvent) => {
    event.preventDefault();
    const clean = newTabName.trim();
    if (!clean) return;
    onAddTab(clean);
    setNewTabName('');
    setNewTabOpen(false);
  };

  const handleAddTag = (event: React.FormEvent) => {
    event.preventDefault();
    if (!selectedClip) return;
    const clean = newTagInput.trim().toLowerCase().replace(/^#/, '');
    if (!clean) return;
    if (!selectedClip.tags.includes(clean)) {
      onUpdateClip(selectedClip.id, { tags: [...selectedClip.tags, clean] });
    }
    setNewTagInput('');
  };

  const handleQuickCommand = (rule: CommandRule) => {
    if (!selectedClip) return;
    const res = applyCommandToText(rule, selectedClip.content);
    if (res.error) {
      setActionNotice(res.error);
      setTimeout(() => setActionNotice(null), 3000);
      return;
    }
    if (!res.changed) {
      setActionNotice(res.summary);
      setTimeout(() => setActionNotice(null), 2500);
      return;
    }
    onUpdateClip(selectedClip.id, {
      content: res.output,
      ...(res.suggestedMime ? { mime: res.suggestedMime } : {}),
    });
    setActionNotice(res.summary);
    setTimeout(() => setActionNotice(null), 3000);
  };

  return (
    <div className="flex min-h-0 flex-1 overflow-hidden">
      {/* Left Tab Rail */}
      <aside
        className="cq-scrollbar flex w-52 shrink-0 flex-col border-r p-3 overflow-y-auto"
        style={{
          borderColor: 'var(--cq-border)',
          backgroundColor: 'var(--cq-surface-muted)',
        }}
        aria-label="Clipboard Tabs"
      >
        <div className="mb-2 flex items-center justify-between px-1">
          <span
            className="text-[11px] font-semibold uppercase tracking-wider"
            style={{ color: 'var(--cq-text-subtle)' }}
          >
            Tabs
          </span>
          <button
            type="button"
            onClick={() => setNewTabOpen((prev) => !prev)}
            title="Create new clipboard tab"
            className="rounded p-1 transition hover:opacity-80"
            style={{ color: 'var(--cq-text-muted)' }}
          >
            <FolderPlus className="h-3.5 w-3.5" />
          </button>
        </div>

        {newTabOpen && (
          <form onSubmit={handleCreateTab} className="mb-2 flex items-center gap-1">
            <input
              type="text"
              value={newTabName}
              onChange={(e) => setNewTabName(e.target.value)}
              placeholder="Tab name…"
              className="cq-input min-w-0 flex-1 px-2 py-1 text-xs"
              autoFocus
            />
            <button
              type="submit"
              className="rounded px-2 py-1 text-xs font-semibold text-white"
              style={{ backgroundColor: 'var(--cq-accent)' }}
            >
              Add
            </button>
          </form>
        )}

        <nav className="space-y-1">
          {tabs.map((tab) => {
            const active = activeTabId === tab.id;
            return (
              <button
                key={tab.id}
                type="button"
                onClick={() => onSelectTab(tab.id)}
                className="flex w-full items-center justify-between rounded-lg px-2.5 py-2 text-left text-xs font-medium transition"
                style={{
                  backgroundColor: active ? 'var(--cq-accent-soft)' : 'transparent',
                  color: active ? 'var(--cq-accent)' : 'var(--cq-text)',
                  border: active
                    ? '1px solid var(--cq-accent-border)'
                    : '1px solid transparent',
                }}
              >
                <span className="truncate">{tab.name}</span>
                <span
                  className="cq-mono rounded-full px-1.5 py-0.5 text-[10px]"
                  style={{
                    backgroundColor: active ? 'var(--cq-surface)' : 'var(--cq-surface-elevated)',
                    color: 'var(--cq-text-muted)',
                  }}
                >
                  {tabCounts[tab.id] ?? 0}
                </span>
              </button>
            );
          })}

          {/* Smart Pinned Tab */}
          <button
            type="button"
            onClick={() => onSelectTab(PINNED_TAB_ID)}
            className="flex w-full items-center justify-between rounded-lg px-2.5 py-2 text-left text-xs font-medium transition"
            style={{
              backgroundColor: activeTabId === PINNED_TAB_ID ? 'var(--cq-accent-soft)' : 'transparent',
              color: activeTabId === PINNED_TAB_ID ? 'var(--cq-accent)' : 'var(--cq-text)',
              border:
                activeTabId === PINNED_TAB_ID
                  ? '1px solid var(--cq-accent-border)'
                  : '1px solid transparent',
            }}
          >
            <span className="inline-flex items-center gap-1.5 truncate">
              <Pin className="h-3 w-3" />
              <span>Pinned</span>
            </span>
            <span
              className="cq-mono rounded-full px-1.5 py-0.5 text-[10px]"
              style={{
                backgroundColor:
                  activeTabId === PINNED_TAB_ID ? 'var(--cq-surface)' : 'var(--cq-surface-elevated)',
                color: 'var(--cq-text-muted)',
              }}
            >
              {tabCounts[PINNED_TAB_ID] ?? 0}
            </span>
          </button>
        </nav>

        {/* Format Filters */}
        <div className="mt-5">
          <div
            className="mb-1.5 px-1 text-[11px] font-semibold uppercase tracking-wider"
            style={{ color: 'var(--cq-text-subtle)' }}
          >
            Format / MIME
          </div>
          <div className="space-y-1">
            {MIME_FILTERS.map((mime) => {
              const active = mimeFilter === mime;
              return (
                <button
                  key={mime}
                  type="button"
                  onClick={() => setMimeFilter(mime)}
                  className="cq-mono flex w-full items-center justify-between rounded-md px-2 py-1 text-left text-[11px] transition"
                  style={{
                    backgroundColor: active ? 'var(--cq-surface-elevated)' : 'transparent',
                    color: active ? 'var(--cq-text)' : 'var(--cq-text-muted)',
                    fontWeight: active ? 600 : 400,
                  }}
                >
                  <span>{mime === 'all' ? 'All formats' : mime}</span>
                </button>
              );
            })}
          </div>
        </div>

        {/* Tags */}
        {allTags.length > 0 && (
          <div className="mt-5">
            <div className="mb-1.5 flex items-center justify-between px-1">
              <span
                className="text-[11px] font-semibold uppercase tracking-wider"
                style={{ color: 'var(--cq-text-subtle)' }}
              >
                Tags
              </span>
              {tagFilter && (
                <button
                  type="button"
                  onClick={() => setTagFilter(null)}
                  className="text-[10px] underline"
                  style={{ color: 'var(--cq-accent)' }}
                >
                  Clear
                </button>
              )}
            </div>
            <div className="flex flex-wrap gap-1">
              {allTags.map(([tag, count]) => {
                const active = tagFilter === tag;
                return (
                  <button
                    key={tag}
                    type="button"
                    onClick={() => setTagFilter(active ? null : tag)}
                    className="inline-flex items-center gap-1 rounded-full border px-2 py-0.5 text-[10px] transition"
                    style={{
                      borderColor: active ? 'var(--cq-accent-border)' : 'var(--cq-border)',
                      backgroundColor: active ? 'var(--cq-accent-soft)' : 'var(--cq-surface)',
                      color: active ? 'var(--cq-accent)' : 'var(--cq-text-muted)',
                    }}
                  >
                    <span>#{tag}</span>
                    <span className="opacity-65">{count}</span>
                  </button>
                );
              })}
            </div>
          </div>
        )}

        <div
          className="mt-auto pt-4 text-[10px] leading-relaxed"
          style={{ color: 'var(--cq-text-subtle)' }}
        >
          100% local browser storage · Zero telemetry
        </div>
      </aside>

      {/* Middle Clip History Stream */}
      <section
        className="flex w-[24rem] shrink-0 flex-col border-r"
        style={{
          borderColor: 'var(--cq-border)',
          backgroundColor: 'var(--cq-surface)',
        }}
        aria-label="Clipboard History"
      >
        {/* Instant Search + RegExp Toolbar */}
        <div
          className="space-y-2 border-b p-3"
          style={{ borderColor: 'var(--cq-border)', backgroundColor: 'var(--cq-surface-muted)' }}
        >
          <div className="flex items-center gap-1.5">
            <div className="relative flex-1">
              <Search
                className="pointer-events-none absolute left-2.5 top-1/2 h-3.5 w-3.5 -translate-y-1/2"
                style={{ color: 'var(--cq-text-subtle)' }}
              />
              <input
                type="text"
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                placeholder={regexMode ? 'Filter by RegExp (e.g. ^copyq|json)…' : 'Filter clips, tags, MIME…'}
                aria-label="Filter clipboard history"
                data-testid="cq-search-input"
                className="cq-input w-full py-1.5 pl-8 pr-7 text-xs"
              />
              {searchQuery && (
                <button
                  type="button"
                  onClick={() => setSearchQuery('')}
                  aria-label="Clear search"
                  className="absolute right-2 top-1/2 -translate-y-1/2 opacity-70 hover:opacity-100"
                >
                  <X className="h-3.5 w-3.5" />
                </button>
              )}
            </div>

            <button
              type="button"
              onClick={() => setRegexMode((prev) => !prev)}
              aria-pressed={regexMode}
              title="Toggle RegExp filter mode"
              data-testid="cq-regex-toggle"
              className="inline-flex items-center gap-1 rounded-lg border px-2 py-1.5 text-xs font-semibold transition"
              style={{
                borderColor: regexMode ? 'var(--cq-accent-border)' : 'var(--cq-border-strong)',
                backgroundColor: regexMode ? 'var(--cq-accent-soft)' : 'var(--cq-surface)',
                color: regexMode ? 'var(--cq-accent)' : 'var(--cq-text-muted)',
              }}
            >
              <Regex className="h-3.5 w-3.5" />
              <span className="cq-mono text-[11px]">.*</span>
            </button>
          </div>

          {filtered.regexError && (
            <div
              data-testid="cq-regex-error"
              className="rounded-md border px-2.5 py-1.5 text-[11px]"
              style={{
                borderColor: 'var(--cq-danger-border)',
                backgroundColor: 'var(--cq-danger-soft)',
                color: 'var(--cq-danger)',
              }}
            >
              Invalid RegExp: {filtered.regexError}
            </div>
          )}

          <div className="flex items-center justify-between text-[11px]">
            <span style={{ color: 'var(--cq-text-subtle)' }}>
              Showing <strong style={{ color: 'var(--cq-text)' }}>{filtered.clips.length}</strong>{' '}
              item{filtered.clips.length === 1 ? '' : 's'}
            </span>
            <div className="flex items-center gap-1.5">
              {checkedIds.length >= 2 && (
                <button
                  type="button"
                  onClick={handleMergeSelected}
                  data-testid="cq-merge-btn"
                  className="inline-flex items-center gap-1 rounded-md border px-2 py-0.5 text-[11px] font-semibold transition"
                  style={{
                    borderColor: 'var(--cq-accent-border)',
                    backgroundColor: 'var(--cq-accent-soft)',
                    color: 'var(--cq-accent)',
                  }}
                >
                  <Layers className="h-3 w-3" />
                  <span>Merge ({checkedIds.length})</span>
                </button>
              )}
              <button
                type="button"
                onClick={onOpenQuickAdd}
                data-testid="cq-quick-add-btn"
                className="inline-flex items-center gap-1 rounded-md px-2 py-0.5 text-[11px] font-semibold text-white transition hover:opacity-95"
                style={{ backgroundColor: 'var(--cq-accent)' }}
              >
                <Plus className="h-3 w-3" />
                <span>Add</span>
              </button>
            </div>
          </div>
        </div>

        {/* Clip Rows */}
        <div className="cq-scrollbar flex-1 divide-y overflow-y-auto" style={{ borderColor: 'var(--cq-border)' }}>
          {filtered.clips.length === 0 ? (
            <div className="flex flex-col items-center justify-center px-6 py-14 text-center text-xs">
              <p className="font-medium" style={{ color: 'var(--cq-text-muted)' }}>
                No matching clips in this view
              </p>
              <p className="mt-1 text-[11px]" style={{ color: 'var(--cq-text-subtle)' }}>
                Adjust your search or add a new snippet to the local vault.
              </p>
            </div>
          ) : (
            filtered.clips.map((clip, idx) => {
              const isSelected = selectedClip?.id === clip.id;
              const isChecked = checkedIds.includes(clip.id);
              const secretScan = redactText(clip.content);
              const isCopied = copiedId === clip.id;

              return (
                <div
                  key={clip.id}
                  onClick={() => onSelectClip(clip.id)}
                  role="button"
                  tabIndex={0}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter' || e.key === ' ') {
                      e.preventDefault();
                      onSelectClip(clip.id);
                    }
                  }}
                  data-testid={`cq-clip-row-${clip.id}`}
                  className="group cursor-pointer px-3 py-2.5 transition"
                  style={{
                    backgroundColor: isSelected ? 'var(--cq-accent-soft)' : 'transparent',
                    borderColor: 'var(--cq-border)',
                  }}
                >
                  <div className="flex items-start gap-2">
                    <div
                      className="flex flex-col items-center gap-1 pt-0.5"
                      onClick={(e) => e.stopPropagation()}
                    >
                      <input
                        type="checkbox"
                        checked={isChecked}
                        onChange={() => toggleChecked(clip.id)}
                        aria-label={`Select clip ${clip.title} for merge`}
                        className="h-3.5 w-3.5 cursor-pointer"
                      />
                      <span
                        className="cq-mono text-[10px]"
                        style={{ color: 'var(--cq-text-subtle)' }}
                      >
                        #{idx}
                      </span>
                    </div>

                    <div className="min-w-0 flex-1">
                      <div className="flex items-center justify-between gap-1.5">
                        <span className="truncate text-xs font-semibold">{clip.title}</span>
                        <div
                          className="flex shrink-0 items-center gap-0.5"
                          onClick={(e) => e.stopPropagation()}
                        >
                          <button
                            type="button"
                            onClick={() => void handleCopy(clip)}
                            title="Copy to system clipboard"
                            aria-label={`Copy ${clip.title}`}
                            className="inline-flex items-center gap-1 rounded border px-1.5 py-0.5 text-[10px] font-medium transition hover:opacity-90"
                            style={{
                              borderColor: isCopied ? 'var(--cq-accent-border)' : 'var(--cq-border)',
                              backgroundColor: isCopied ? 'var(--cq-accent-soft)' : 'var(--cq-surface)',
                              color: isCopied ? 'var(--cq-accent)' : 'var(--cq-text-muted)',
                            }}
                          >
                            {isCopied ? <Check className="h-3 w-3" /> : <Copy className="h-3 w-3" />}
                            <span>{isCopied ? 'Copied' : 'Copy'}</span>
                          </button>
                          <button
                            type="button"
                            onClick={() => onUpdateClip(clip.id, { pinned: !clip.pinned })}
                            title={clip.pinned ? 'Unpin clip' : 'Pin clip'}
                            aria-label={clip.pinned ? `Unpin ${clip.title}` : `Pin ${clip.title}`}
                            className="rounded p-1 transition hover:opacity-80"
                            style={{
                              color: clip.pinned ? 'var(--cq-accent)' : 'var(--cq-text-subtle)',
                            }}
                          >
                            {clip.pinned ? <Pin className="h-3 w-3" /> : <PinOff className="h-3 w-3" />}
                          </button>
                        </div>
                      </div>

                      <p
                        className="cq-mono mt-1 line-clamp-2 break-all text-[11px] leading-snug"
                        style={{ color: 'var(--cq-text-muted)' }}
                      >
                        {clip.content}
                      </p>

                      <div className="mt-2 flex flex-wrap items-center justify-between gap-1.5">
                        <div className="flex flex-wrap items-center gap-1">
                          <MimeBadge mime={clip.mime} compact />
                          {secretScan.hasSecrets && (
                            <span
                              className="inline-flex items-center gap-0.5 rounded border px-1.5 py-0.5 text-[10px] font-semibold"
                              style={{
                                borderColor: 'var(--cq-danger-border)',
                                backgroundColor: 'var(--cq-danger-soft)',
                                color: 'var(--cq-danger)',
                              }}
                            >
                              <ShieldAlert className="h-2.5 w-2.5" />
                              <span>{secretScan.findings.length} secret</span>
                            </span>
                          )}
                          {clip.tags.slice(0, 3).map((tag) => (
                            <span
                              key={tag}
                              className="rounded px-1.5 py-0.5 text-[10px]"
                              style={{
                                backgroundColor: 'var(--cq-surface-elevated)',
                                color: 'var(--cq-text-subtle)',
                              }}
                            >
                              #{tag}
                            </span>
                          ))}
                        </div>

                        <div
                          className="flex items-center gap-0.5 opacity-70 transition group-hover:opacity-100"
                          onClick={(e) => e.stopPropagation()}
                        >
                          <button
                            type="button"
                            onClick={() => onReorderClip(clip.id, 'up')}
                            title="Move clip up"
                            aria-label={`Move ${clip.title} up`}
                            className="rounded p-0.5 hover:opacity-100"
                            style={{ color: 'var(--cq-text-subtle)' }}
                          >
                            <ArrowUp className="h-3 w-3" />
                          </button>
                          <button
                            type="button"
                            onClick={() => onReorderClip(clip.id, 'down')}
                            title="Move clip down"
                            aria-label={`Move ${clip.title} down`}
                            className="rounded p-0.5 hover:opacity-100"
                            style={{ color: 'var(--cq-text-subtle)' }}
                          >
                            <ArrowDown className="h-3 w-3" />
                          </button>
                        </div>
                      </div>
                    </div>
                  </div>
                </div>
              );
            })
          )}
        </div>
      </section>

      {/* Right Clip Inspector & Inline Editor */}
      <main className="cq-scrollbar flex min-w-0 flex-1 flex-col overflow-y-auto p-5">
        {!selectedClip ? (
          <div className="flex flex-1 flex-col items-center justify-center text-center text-xs">
            <p className="text-sm font-semibold">Select a clip to inspect or edit</p>
            <p className="mt-1 max-w-sm" style={{ color: 'var(--cq-text-subtle)' }}>
              Click any item in your clipboard history to edit inline, copy in one click, run
              deterministic commands, or refine on-device.
            </p>
          </div>
        ) : (
          <div className="mx-auto flex w-full max-w-3xl flex-col gap-4">
            {/* Inspector Header */}
            <div className="flex flex-wrap items-start justify-between gap-3">
              <div className="min-w-0 flex-1">
                <input
                  type="text"
                  value={selectedClip.title}
                  onChange={(e) => onUpdateClip(selectedClip.id, { title: e.target.value })}
                  aria-label="Clip title"
                  className="cq-input w-full px-3 py-1.5 text-sm font-semibold"
                />
              </div>

              <div className="flex flex-wrap items-center gap-1.5">
                <button
                  type="button"
                  onClick={() => void handleCopy(selectedClip)}
                  className="inline-flex items-center gap-1.5 rounded-lg px-3 py-1.5 text-xs font-semibold text-white transition hover:opacity-95"
                  style={{ backgroundColor: 'var(--cq-accent)' }}
                >
                  {copiedId === selectedClip.id ? (
                    <Check className="h-3.5 w-3.5" />
                  ) : (
                    <Copy className="h-3.5 w-3.5" />
                  )}
                  <span>{copiedId === selectedClip.id ? 'Copied!' : 'Copy Clip'}</span>
                </button>

                <button
                  type="button"
                  onClick={() => onOpenAssistantForClip(selectedClip.id)}
                  className="inline-flex items-center gap-1.5 rounded-lg border px-3 py-1.5 text-xs font-medium transition hover:opacity-85"
                  style={{
                    borderColor: 'var(--cq-accent-border)',
                    backgroundColor: 'var(--cq-accent-soft)',
                    color: 'var(--cq-accent)',
                  }}
                >
                  <Sparkles className="h-3.5 w-3.5" />
                  <span>Refine Locally</span>
                </button>

                <button
                  type="button"
                  onClick={() => onDeleteClip(selectedClip.id)}
                  title="Delete clip"
                  aria-label="Delete selected clip"
                  className="inline-flex items-center gap-1 rounded-lg border px-2.5 py-1.5 text-xs font-medium transition hover:opacity-85"
                  style={{
                    borderColor: 'var(--cq-danger-border)',
                    color: 'var(--cq-danger)',
                  }}
                >
                  <Trash2 className="h-3.5 w-3.5" />
                </button>
              </div>
            </div>

            {actionNotice && (
              <div
                className="rounded-lg border px-3 py-2 text-xs font-medium"
                style={{
                  borderColor: 'var(--cq-accent-border)',
                  backgroundColor: 'var(--cq-accent-soft)',
                  color: 'var(--cq-accent)',
                }}
              >
                {actionNotice}
              </div>
            )}

            {/* Metadata Controls */}
            <div className="flex flex-wrap items-center gap-2 text-xs">
              <select
                value={selectedClip.tabId}
                onChange={(e) => onUpdateClip(selectedClip.id, { tabId: e.target.value })}
                aria-label="Clip tab"
                className="cq-input px-2.5 py-1 text-xs"
              >
                {tabs.map((tab) => (
                  <option key={tab.id} value={tab.id}>
                    Tab: {tab.name}
                  </option>
                ))}
              </select>

              <select
                value={selectedClip.mime}
                onChange={(e) =>
                  onUpdateClip(selectedClip.id, { mime: e.target.value as ClipMimeType })
                }
                aria-label="Clip MIME format"
                className="cq-input cq-mono px-2.5 py-1 text-xs"
              >
                <option value="text/plain">text/plain</option>
                <option value="code/ts">code/ts</option>
                <option value="text/markdown">text/markdown</option>
                <option value="application/json">application/json</option>
                <option value="redacted/secret">redacted/secret</option>
              </select>

              <button
                type="button"
                onClick={() => onUpdateClip(selectedClip.id, { pinned: !selectedClip.pinned })}
                className="inline-flex items-center gap-1 rounded-lg border px-2.5 py-1 text-xs font-medium transition"
                style={{
                  borderColor: selectedClip.pinned
                    ? 'var(--cq-accent-border)'
                    : 'var(--cq-border-strong)',
                  backgroundColor: selectedClip.pinned ? 'var(--cq-accent-soft)' : 'var(--cq-surface)',
                  color: selectedClip.pinned ? 'var(--cq-accent)' : 'var(--cq-text-muted)',
                }}
              >
                <Pin className="h-3 w-3" />
                <span>{selectedClip.pinned ? 'Pinned' : 'Pin'}</span>
              </button>

              <span className="ml-auto text-[11px]" style={{ color: 'var(--cq-text-subtle)' }}>
                {selectedClip.content.length} chars · {selectedClip.content.split('\n').length} lines
                · copied {selectedClip.copiedCount}×
              </span>
            </div>

            {/* Secret & PII Guard Banner */}
            {selectedRedaction && selectedRedaction.hasSecrets ? (
              <div
                className="rounded-xl border p-3.5 text-xs"
                style={{
                  borderColor: 'var(--cq-danger-border)',
                  backgroundColor: 'var(--cq-danger-soft)',
                }}
              >
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="flex items-center gap-2 font-semibold" style={{ color: 'var(--cq-danger)' }}>
                    <ShieldAlert className="h-4 w-4 shrink-0" />
                    <span>
                      Secret &amp; PII Guard: {selectedRedaction.findings.length} sensitive item
                      {selectedRedaction.findings.length === 1 ? '' : 's'} detected
                    </span>
                  </div>
                  <button
                    type="button"
                    onClick={() => {
                      onUpdateClip(selectedClip.id, {
                        content: selectedRedaction.redacted,
                        mime: 'redacted/secret',
                      });
                      setActionNotice(
                        `Redacted ${selectedRedaction.findings.length} secret/PII match(es) in place.`,
                      );
                      setTimeout(() => setActionNotice(null), 3000);
                    }}
                    data-testid="cq-redact-now-btn"
                    className="rounded-lg px-3 py-1 text-[11px] font-semibold text-white transition hover:opacity-95"
                    style={{ backgroundColor: 'var(--cq-danger)' }}
                  >
                    Redact Secrets Now
                  </button>
                </div>
                <div className="mt-2 flex flex-wrap gap-1.5">
                  {selectedRedaction.findings.map((finding, idx) => (
                    <span
                      key={`${finding.kind}-${idx}`}
                      className="cq-mono rounded border px-2 py-0.5 text-[10px]"
                      style={{
                        borderColor: 'var(--cq-danger-border)',
                        backgroundColor: 'var(--cq-surface)',
                        color: 'var(--cq-text)',
                      }}
                    >
                      {finding.label}: {finding.maskedPreview}
                    </span>
                  ))}
                </div>
              </div>
            ) : (
              <div
                className="flex items-center gap-2 rounded-lg border px-3 py-2 text-[11px]"
                style={{
                  borderColor: 'var(--cq-border)',
                  backgroundColor: 'var(--cq-surface-muted)',
                  color: 'var(--cq-text-muted)',
                }}
              >
                <ShieldCheck className="h-3.5 w-3.5" style={{ color: 'var(--cq-accent)' }} />
                <span>Secret &amp; PII Guard: No unredacted API keys, JWTs, passwords, emails, or phones detected.</span>
              </div>
            )}

            {/* Inline Content Editor */}
            <div>
              <div className="mb-1.5 flex items-center justify-between">
                <label className="text-[11px] font-semibold" htmlFor="cq-editor-content">
                  Inline Clip Content
                </label>
                <MimeBadge mime={selectedClip.mime} compact />
              </div>
              <textarea
                id="cq-editor-content"
                rows={10}
                value={selectedClip.content}
                onChange={(e) => onUpdateClip(selectedClip.id, { content: e.target.value })}
                className="cq-input cq-mono w-full p-3 text-xs leading-relaxed"
              />
            </div>

            {/* Quick Built-in Transform Strip */}
            <div
              className="rounded-xl border p-3"
              style={{
                borderColor: 'var(--cq-border)',
                backgroundColor: 'var(--cq-surface-muted)',
              }}
            >
              <div className="mb-2 flex items-center gap-1.5 text-[11px] font-semibold">
                <Wand2 className="h-3.5 w-3.5" style={{ color: 'var(--cq-accent)' }} />
                <span>Quick Deterministic Transforms</span>
              </div>
              <div className="flex flex-wrap gap-1.5">
                {quickCommands.map((rule) => (
                  <button
                    key={rule.id}
                    type="button"
                    onClick={() => handleQuickCommand(rule)}
                    className="rounded-lg border px-2.5 py-1 text-[11px] font-medium transition hover:opacity-85"
                    style={{
                      borderColor: 'var(--cq-border-strong)',
                      backgroundColor: 'var(--cq-surface)',
                      color: 'var(--cq-text)',
                    }}
                  >
                    {rule.name}
                  </button>
                ))}
              </div>
            </div>

            {/* Tags & Note */}
            <div className="grid gap-4 md:grid-cols-2">
              <div
                className="rounded-xl border p-3"
                style={{ borderColor: 'var(--cq-border)', backgroundColor: 'var(--cq-surface)' }}
              >
                <div className="mb-2 flex items-center gap-1.5 text-[11px] font-semibold">
                  <Tag className="h-3.5 w-3.5" style={{ color: 'var(--cq-accent)' }} />
                  <span>Tags</span>
                </div>
                <div className="mb-2 flex flex-wrap gap-1.5">
                  {selectedClip.tags.length === 0 ? (
                    <span className="text-[11px]" style={{ color: 'var(--cq-text-subtle)' }}>
                      No tags yet
                    </span>
                  ) : (
                    selectedClip.tags.map((tag) => (
                      <span
                        key={tag}
                        className="inline-flex items-center gap-1 rounded-full border px-2 py-0.5 text-[11px]"
                        style={{
                          borderColor: 'var(--cq-accent-border)',
                          backgroundColor: 'var(--cq-accent-soft)',
                          color: 'var(--cq-accent)',
                        }}
                      >
                        <span>#{tag}</span>
                        <button
                          type="button"
                          onClick={() =>
                            onUpdateClip(selectedClip.id, {
                              tags: selectedClip.tags.filter((t) => t !== tag),
                            })
                          }
                          aria-label={`Remove tag ${tag}`}
                        >
                          <X className="h-2.5 w-2.5" />
                        </button>
                      </span>
                    ))
                  )}
                </div>
                <form onSubmit={handleAddTag} className="flex items-center gap-1.5">
                  <input
                    type="text"
                    value={newTagInput}
                    onChange={(e) => setNewTagInput(e.target.value)}
                    placeholder="Add tag…"
                    className="cq-input flex-1 px-2.5 py-1 text-xs"
                  />
                  <button
                    type="submit"
                    className="rounded-lg border px-2.5 py-1 text-xs font-medium"
                    style={{ borderColor: 'var(--cq-border-strong)' }}
                  >
                    Add
                  </button>
                </form>
              </div>

              <div
                className="rounded-xl border p-3"
                style={{ borderColor: 'var(--cq-border)', backgroundColor: 'var(--cq-surface)' }}
              >
                <label className="mb-1.5 block text-[11px] font-semibold" htmlFor="cq-clip-note">
                  CopyQ Item Note
                </label>
                <textarea
                  id="cq-clip-note"
                  rows={3}
                  value={selectedClip.note}
                  onChange={(e) => onUpdateClip(selectedClip.id, { note: e.target.value })}
                  placeholder="Optional context, source shortcut, or usage reminder…"
                  className="cq-input w-full px-2.5 py-1.5 text-xs"
                />
              </div>
            </div>
          </div>
        )}
      </main>
    </div>
  );
};
