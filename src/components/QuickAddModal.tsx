import React, { useMemo, useState } from 'react';
import { ClipboardPaste, Plus, ShieldAlert, X } from 'lucide-react';
import { applyAutomaticCommands } from '@/core/commands';
import { deriveClipTitle, detectClipMime, redactText } from '@/core/redactor';
import {
  DEFAULT_CLIPBOARD_TAB_ID,
  PINNED_TAB_ID,
  type ClipMimeType,
  type ClipTab,
  type CommandRule,
} from '@/core/types';

interface QuickAddModalProps {
  readonly open: boolean;
  readonly tabs: readonly ClipTab[];
  readonly activeTabId: string;
  readonly commands: readonly CommandRule[];
  readonly onClose: () => void;
  readonly onAddClip: (payload: {
    readonly tabId: string;
    readonly title: string;
    readonly content: string;
    readonly mime: ClipMimeType;
    readonly tags: readonly string[];
    readonly pinned: boolean;
    readonly note: string;
  }) => void;
}

const MIME_OPTIONS: readonly ClipMimeType[] = [
  'text/plain',
  'code/ts',
  'text/markdown',
  'application/json',
  'redacted/secret',
];

export const QuickAddModal: React.FC<QuickAddModalProps> = ({
  open,
  tabs,
  activeTabId,
  commands,
  onClose,
  onAddClip,
}) => {
  const initialTab =
    activeTabId === PINNED_TAB_ID
      ? tabs[0]?.id ?? DEFAULT_CLIPBOARD_TAB_ID
      : activeTabId;

  const [tabId, setTabId] = useState(initialTab);
  const [title, setTitle] = useState('');
  const [content, setContent] = useState('');
  const [mimeOverride, setMimeOverride] = useState<ClipMimeType | 'auto'>('auto');
  const [tagsRaw, setTagsRaw] = useState('');
  const [pinned, setPinned] = useState(activeTabId === PINNED_TAB_ID);
  const [runAutoCommands, setRunAutoCommands] = useState(true);
  const [redactNow, setRedactNow] = useState(false);

  const previewScan = useMemo(() => redactText(content), [content]);
  const autoRulesCount = useMemo(
    () => commands.filter((c) => c.enabled && c.automatic).length,
    [commands],
  );

  if (!open) return null;

  const handlePasteFromClipboard = async () => {
    if (typeof navigator !== 'undefined' && navigator.clipboard?.readText) {
      try {
        const pasted = await navigator.clipboard.readText();
        if (pasted) setContent(pasted);
      } catch {
        // Browser clipboard read permission denied; user can still paste manually.
      }
    }
  };

  const handleSubmit = (event: React.FormEvent) => {
    event.preventDefault();
    if (!content.trim()) return;

    let finalContent = content;
    let autoMime: ClipMimeType | undefined;
    let note = '';

    if (runAutoCommands) {
      const autoRes = applyAutomaticCommands(commands, finalContent);
      finalContent = autoRes.output;
      autoMime = autoRes.suggestedMime;
      if (autoRes.appliedRuleNames.length > 0) {
        note = `Auto-commands applied: ${autoRes.appliedRuleNames.join(', ')}`;
      }
    }

    if (redactNow) {
      finalContent = redactText(finalContent).redacted;
      autoMime = 'redacted/secret';
    }

    const finalMime: ClipMimeType =
      mimeOverride === 'auto' ? autoMime ?? detectClipMime(finalContent) : mimeOverride;
    const parsedTags = tagsRaw
      .split(',')
      .map((t) => t.trim().toLowerCase())
      .filter(Boolean);

    onAddClip({
      tabId: tabs.some((t) => t.id === tabId) ? tabId : tabs[0]?.id ?? DEFAULT_CLIPBOARD_TAB_ID,
      title: title.trim() || deriveClipTitle(finalContent),
      content: finalContent,
      mime: finalMime,
      tags: [...new Set(parsedTags)],
      pinned,
      note,
    });

    setTitle('');
    setContent('');
    setTagsRaw('');
    setMimeOverride('auto');
    setRedactNow(false);
    onClose();
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 p-4"
      role="dialog"
      aria-label="Add New Clip"
    >
      <form
        onSubmit={handleSubmit}
        className="flex w-full max-w-xl flex-col overflow-hidden rounded-xl border shadow-2xl"
        style={{
          backgroundColor: 'var(--cq-surface)',
          borderColor: 'var(--cq-border-strong)',
        }}
      >
        <div
          className="flex items-center justify-between border-b px-5 py-3.5"
          style={{
            borderColor: 'var(--cq-border)',
            backgroundColor: 'var(--cq-surface-muted)',
          }}
        >
          <div className="flex items-center gap-2">
            <Plus className="h-4 w-4" style={{ color: 'var(--cq-accent)' }} />
            <h2 className="text-sm font-semibold">Quick Add Clip to Local Vault</h2>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close new clip modal"
            className="rounded-lg border p-1 transition hover:opacity-80"
            style={{ borderColor: 'var(--cq-border-strong)' }}
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        <div className="space-y-3.5 p-5 text-xs">
          <div className="grid grid-cols-2 gap-3">
            <div>
              <label className="mb-1 block text-[11px] font-medium" htmlFor="cq-add-tab">
                Target Tab
              </label>
              <select
                id="cq-add-tab"
                value={tabId}
                onChange={(e) => setTabId(e.target.value)}
                className="cq-input w-full px-2.5 py-2 text-xs"
              >
                {tabs.map((tab) => (
                  <option key={tab.id} value={tab.id}>
                    {tab.name}
                  </option>
                ))}
              </select>
            </div>
            <div>
              <label className="mb-1 block text-[11px] font-medium" htmlFor="cq-add-mime">
                Format / MIME
              </label>
              <select
                id="cq-add-mime"
                value={mimeOverride}
                onChange={(e) => setMimeOverride(e.target.value as ClipMimeType | 'auto')}
                className="cq-input cq-mono w-full px-2.5 py-2 text-xs"
              >
                <option value="auto">Auto-detect ({detectClipMime(content)})</option>
                {MIME_OPTIONS.map((m) => (
                  <option key={m} value={m}>
                    {m}
                  </option>
                ))}
              </select>
            </div>
          </div>

          <div>
            <label className="mb-1 block text-[11px] font-medium" htmlFor="cq-add-title">
              Title (optional — derived from first line if blank)
            </label>
            <input
              id="cq-add-title"
              type="text"
              value={title}
              onChange={(e) => setTitle(e.target.value)}
              placeholder="e.g., Deploy Staging Command"
              className="cq-input w-full px-3 py-2 text-xs"
            />
          </div>

          <div>
            <div className="mb-1 flex items-center justify-between">
              <label className="text-[11px] font-medium" htmlFor="cq-add-content">
                Clipboard Content
              </label>
              <button
                type="button"
                onClick={() => void handlePasteFromClipboard()}
                className="inline-flex items-center gap-1 rounded border px-2 py-0.5 text-[11px] font-medium transition hover:opacity-80"
                style={{
                  borderColor: 'var(--cq-border-strong)',
                  backgroundColor: 'var(--cq-surface-muted)',
                }}
              >
                <ClipboardPaste className="h-3 w-3" />
                <span>Paste System Clipboard</span>
              </button>
            </div>
            <textarea
              id="cq-add-content"
              rows={6}
              required
              value={content}
              onChange={(e) => setContent(e.target.value)}
              placeholder="Paste or type text, code, JSON, Markdown, or URLs…"
              className="cq-input cq-mono w-full px-3 py-2 text-xs leading-relaxed"
            />
          </div>

          {previewScan.hasSecrets && (
            <div
              className="flex items-start justify-between gap-3 rounded-lg border px-3 py-2 text-[11px]"
              style={{
                borderColor: 'var(--cq-danger-border)',
                backgroundColor: 'var(--cq-danger-soft)',
                color: 'var(--cq-danger)',
              }}
            >
              <div className="flex items-start gap-2">
                <ShieldAlert className="mt-0.5 h-4 w-4 shrink-0" />
                <div>
                  <div className="font-semibold">
                    Secret &amp; PII Guard detected {previewScan.findings.length} sensitive match
                    {previewScan.findings.length === 1 ? '' : 'es'}
                  </div>
                  <div className="opacity-90">
                    {[...new Set(previewScan.findings.map((f) => f.label))].join(', ')}
                  </div>
                </div>
              </div>
              <label className="inline-flex shrink-0 cursor-pointer items-center gap-1.5 font-semibold">
                <input
                  type="checkbox"
                  checked={redactNow}
                  onChange={(e) => setRedactNow(e.target.checked)}
                />
                <span>Redact on save</span>
              </label>
            </div>
          )}

          <div className="grid grid-cols-2 gap-3">
            <div>
              <label className="mb-1 block text-[11px] font-medium" htmlFor="cq-add-tags">
                Tags (comma-separated)
              </label>
              <input
                id="cq-add-tags"
                type="text"
                value={tagsRaw}
                onChange={(e) => setTagsRaw(e.target.value)}
                placeholder="cli, snippet, notes"
                className="cq-input w-full px-3 py-2 text-xs"
              />
            </div>
            <div className="flex flex-col justify-end gap-1.5 pb-1">
              <label className="inline-flex cursor-pointer items-center gap-2 text-[11px]">
                <input
                  type="checkbox"
                  checked={pinned}
                  onChange={(e) => setPinned(e.target.checked)}
                />
                <span>Pin this clip immediately</span>
              </label>
              <label className="inline-flex cursor-pointer items-center gap-2 text-[11px]">
                <input
                  type="checkbox"
                  checked={runAutoCommands}
                  onChange={(e) => setRunAutoCommands(e.target.checked)}
                />
                <span>Run {autoRulesCount} automatic command{autoRulesCount === 1 ? '' : 's'}</span>
              </label>
            </div>
          </div>
        </div>

        <div
          className="flex items-center justify-end gap-2 border-t px-5 py-3"
          style={{
            borderColor: 'var(--cq-border)',
            backgroundColor: 'var(--cq-surface-muted)',
          }}
        >
          <button
            type="button"
            onClick={onClose}
            className="rounded-lg border px-3.5 py-2 text-xs font-medium transition hover:opacity-80"
            style={{ borderColor: 'var(--cq-border-strong)' }}
          >
            Cancel
          </button>
          <button
            type="submit"
            disabled={!content.trim()}
            className="inline-flex items-center gap-1.5 rounded-lg px-4 py-2 text-xs font-semibold text-white transition hover:opacity-95 disabled:opacity-50"
            style={{ backgroundColor: 'var(--cq-accent)' }}
          >
            <Plus className="h-3.5 w-3.5" />
            <span>Add Clip</span>
          </button>
        </div>
      </form>
    </div>
  );
};
