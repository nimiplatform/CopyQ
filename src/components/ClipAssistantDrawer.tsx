import React, { useMemo, useRef, useState } from 'react';
import {
  BookmarkPlus,
  CheckCircle2,
  ChevronDown,
  ChevronRight,
  Lock,
  ShieldCheck,
  Sparkles,
  Square,
  X,
} from 'lucide-react';
import type { ClipItem } from '@/core/types';
import {
  buildClipAssistantMessages,
  LOCAL_CLIP_ASSISTANT_SLOT_ID,
  runLocalClipAssistant,
  type RefinedClipDraft,
} from '@/nimi/assistant';
import type { RequireRuntimeFn } from '@/nimi/runtime';
import { MimeBadge } from './MimeBadge';

interface ClipAssistantDrawerProps {
  readonly open: boolean;
  readonly selectedClip: ClipItem | null;
  readonly activeTabName: string;
  readonly onClose: () => void;
  readonly onSaveRefinedClip: (draft: RefinedClipDraft) => void;
  readonly requireRuntimeFn?: RequireRuntimeFn;
}

const SAMPLE_PROMPTS = {
  primary:
    'Clean up this clip, preserve any redacted placeholders, and turn it into a reusable, well-formatted snippet template.',
  checklist:
    'Summarize this clip into a concise Markdown action checklist with clear bullet points.',
  typescript:
    'Convert this snippet into a clean, strictly typed TypeScript helper or interface.',
} as const;

export const ClipAssistantDrawer: React.FC<ClipAssistantDrawerProps> = ({
  open,
  selectedClip,
  activeTabName,
  onClose,
  onSaveRefinedClip,
  requireRuntimeFn,
}) => {
  const [prompt, setPrompt] = useState('');
  const [includeSelectedClip, setIncludeSelectedClip] = useState(true);
  const [showPromptPreview, setShowPromptPreview] = useState(false);
  const [running, setRunning] = useState(false);
  const [streamedText, setStreamedText] = useState('');
  const [draft, setDraft] = useState<RefinedClipDraft | null>(null);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [savedNotice, setSavedNotice] = useState<string | null>(null);
  const abortRef = useRef<AbortController | null>(null);

  const effectiveClip = includeSelectedClip ? selectedClip : null;

  const promptPreview = useMemo(
    () =>
      buildClipAssistantMessages({
        prompt: prompt || SAMPLE_PROMPTS.primary,
        clip: effectiveClip,
      }),
    [prompt, effectiveClip],
  );

  if (!open) return null;

  const handleGenerate = async () => {
    abortRef.current?.abort();
    const controller = new AbortController();
    abortRef.current = controller;

    setRunning(true);
    setErrorMessage(null);
    setSavedNotice(null);
    setStreamedText('');
    setDraft(null);

    const outcome = await runLocalClipAssistant({
      prompt,
      clip: effectiveClip,
      signal: controller.signal,
      onDelta: (_delta, accumulated) => {
        setStreamedText(accumulated);
      },
      requireRuntimeFn,
    });

    if (abortRef.current === controller) {
      abortRef.current = null;
    }
    setRunning(false);

    if (outcome.status === 'completed') {
      setDraft(outcome.draft);
      setStreamedText(outcome.rawText);
      setErrorMessage(null);
    } else if (outcome.status === 'failed') {
      setErrorMessage(outcome.message);
      if (outcome.partialText) {
        setStreamedText(outcome.partialText);
      }
    } else if (outcome.status === 'cancelled') {
      if (outcome.partialText) {
        setStreamedText(outcome.partialText);
      }
    } else if (outcome.status === 'connection-required') {
      // `<nimi-shell>` slides out contextual Nimi Center guidance; stay quiet without red errors.
      setErrorMessage(null);
    }
  };

  const handleCancel = () => {
    abortRef.current?.abort();
    abortRef.current = null;
    setRunning(false);
  };

  const handleSaveDraft = () => {
    if (!draft) return;
    onSaveRefinedClip(draft);
    setSavedNotice(`Saved "${draft.title}" to ${activeTabName}.`);
  };

  return (
    <div
      className="fixed inset-y-0 right-0 z-40 flex w-full max-w-lg flex-col border-l shadow-2xl"
      style={{
        backgroundColor: 'var(--cq-surface)',
        borderColor: 'var(--cq-border-strong)',
      }}
      data-testid="cq-ai-drawer"
      role="dialog"
      aria-label="On-Device Clipboard Assistant"
    >
      {/* Header */}
      <div
        className="flex items-start justify-between gap-3 border-b px-5 py-4"
        style={{
          borderColor: 'var(--cq-border)',
          backgroundColor: 'var(--cq-surface-muted)',
        }}
      >
        <div>
          <div className="flex items-center gap-2">
            <Sparkles className="h-4 w-4" style={{ color: 'var(--cq-accent)' }} />
            <h2 className="text-sm font-semibold">On-Device Clipboard Assistant</h2>
          </div>
          <div
            className="mt-2 inline-flex items-center gap-1.5 rounded-full border px-2.5 py-1 text-[11px] font-semibold"
            style={{
              borderColor: 'var(--cq-accent-border)',
              backgroundColor: 'var(--cq-accent-soft)',
              color: 'var(--cq-accent)',
            }}
          >
            <Lock className="h-3 w-3" />
            <span>Strict Local-Only Inference · Secrets Auto-Redacted</span>
          </div>
        </div>

        <button
          type="button"
          onClick={() => {
            handleCancel();
            onClose();
          }}
          aria-label="Close Clipboard Assistant drawer"
          className="rounded-lg border p-1.5 transition hover:opacity-80"
          style={{ borderColor: 'var(--cq-border-strong)' }}
        >
          <X className="h-4 w-4" />
        </button>
      </div>

      {/* Body */}
      <div className="cq-scrollbar flex-1 space-y-4 overflow-y-auto p-5 text-xs">
        {/* Local-Only Model Pill — mounted ONLY inside this on-demand drawer */}
        <div
          className="flex flex-wrap items-center justify-between gap-2 rounded-lg border px-3.5 py-2.5"
          style={{
            borderColor: 'var(--cq-border)',
            backgroundColor: 'var(--cq-surface-muted)',
          }}
        >
          <div>
            <div className="text-[11px] font-semibold">On-Device Local Model</div>
            <div className="text-[11px]" style={{ color: 'var(--cq-text-subtle)' }}>
              Enforced route: <code>local_only: true</code> · Zero cloud uploads
            </div>
          </div>
          <nimi-model-pill slot-id={LOCAL_CLIP_ASSISTANT_SLOT_ID}></nimi-model-pill>
        </div>

        {/* Selected Clip Context & Redaction Transparency */}
        <div
          className="rounded-lg border p-3"
          style={{
            borderColor: 'var(--cq-border)',
            backgroundColor: 'var(--cq-surface-muted)',
          }}
        >
          <div className="flex items-center justify-between gap-2">
            <label className="inline-flex cursor-pointer items-center gap-2 text-[11px] font-semibold">
              <input
                type="checkbox"
                checked={includeSelectedClip && Boolean(selectedClip)}
                disabled={!selectedClip}
                onChange={(e) => setIncludeSelectedClip(e.target.checked)}
              />
              <span>
                {selectedClip
                  ? `Attach active clip: ${selectedClip.title}`
                  : 'No active clip selected (prompt-only mode)'}
              </span>
            </label>
            {effectiveClip && <MimeBadge mime={effectiveClip.mime} compact />}
          </div>

          <div className="mt-2 flex items-center justify-between text-[11px]">
            <span className="inline-flex items-center gap-1.5" style={{ color: 'var(--cq-accent)' }}>
              <ShieldCheck className="h-3.5 w-3.5" />
              <span>
                {promptPreview.totalRedactions > 0
                  ? `${promptPreview.totalRedactions} secret/PII item(s) automatically redacted before prompting`
                  : '0 secrets detected — prompt verified safe for on-device model'}
              </span>
            </span>
          </div>

          <button
            type="button"
            onClick={() => setShowPromptPreview((prev) => !prev)}
            className="mt-2 inline-flex items-center gap-1 text-[11px] font-medium underline"
            style={{ color: 'var(--cq-text-muted)' }}
          >
            {showPromptPreview ? (
              <ChevronDown className="h-3.5 w-3.5" />
            ) : (
              <ChevronRight className="h-3.5 w-3.5" />
            )}
            <span>Inspect Redacted Prompt Payload</span>
          </button>

          {showPromptPreview && (
            <pre
              className="cq-mono mt-2 max-h-40 overflow-auto rounded border p-2.5 text-[10px] leading-relaxed"
              style={{
                borderColor: 'var(--cq-border)',
                backgroundColor: 'var(--cq-surface)',
                color: 'var(--cq-text-muted)',
              }}
            >
              {promptPreview.previewPayload}
            </pre>
          )}
        </div>

        {/* Sample Prompt Chips */}
        <div>
          <div className="mb-1.5 text-[11px] font-medium" style={{ color: 'var(--cq-text-subtle)' }}>
            Quick Snippet Tasks
          </div>
          <div className="flex flex-wrap gap-1.5">
            <button
              type="button"
              data-testid="cq-ai-sample-btn"
              onClick={() => setPrompt(SAMPLE_PROMPTS.primary)}
              disabled={running}
              className="rounded-full border px-2.5 py-1 text-[11px] font-medium transition hover:opacity-85"
              style={{
                borderColor: 'var(--cq-accent-border)',
                backgroundColor: 'var(--cq-accent-soft)',
                color: 'var(--cq-accent)',
              }}
            >
              Clean &amp; make reusable template
            </button>
            <button
              type="button"
              onClick={() => setPrompt(SAMPLE_PROMPTS.checklist)}
              disabled={running}
              className="rounded-full border px-2.5 py-1 text-[11px] font-medium transition hover:opacity-85"
              style={{
                borderColor: 'var(--cq-border-strong)',
                backgroundColor: 'var(--cq-surface-muted)',
                color: 'var(--cq-text-muted)',
              }}
            >
              Summarize as checklist
            </button>
            <button
              type="button"
              onClick={() => setPrompt(SAMPLE_PROMPTS.typescript)}
              disabled={running}
              className="rounded-full border px-2.5 py-1 text-[11px] font-medium transition hover:opacity-85"
              style={{
                borderColor: 'var(--cq-border-strong)',
                backgroundColor: 'var(--cq-surface-muted)',
                color: 'var(--cq-text-muted)',
              }}
            >
              Convert to TypeScript
            </button>
          </div>
        </div>

        {/* Prompt Textarea */}
        <div>
          <label className="mb-1 block text-[11px] font-medium" htmlFor="cq-ai-input">
            Assistant Instruction
          </label>
          <textarea
            id="cq-ai-input"
            data-testid="cq-ai-input"
            rows={4}
            value={prompt}
            onChange={(e) => setPrompt(e.target.value)}
            disabled={running}
            placeholder="Describe how to refine, summarize, format, or transform this clip…"
            className="cq-input w-full px-3 py-2 text-xs leading-relaxed"
          />
        </div>

        {/* Generate / Stop Row */}
        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={() => void handleGenerate()}
            disabled={running}
            data-testid="cq-ai-generate-btn"
            className="inline-flex flex-1 items-center justify-center gap-2 rounded-lg px-4 py-2.5 text-xs font-semibold text-white transition hover:opacity-95 disabled:opacity-60"
            style={{ backgroundColor: 'var(--cq-accent)' }}
          >
            <Sparkles className="h-4 w-4" />
            <span>{running ? 'Generating Locally…' : 'Generate Refined Clip'}</span>
          </button>

          {running && (
            <button
              type="button"
              onClick={handleCancel}
              className="inline-flex items-center gap-1 rounded-lg border px-3 py-2.5 text-xs font-medium"
              style={{ borderColor: 'var(--cq-border-strong)' }}
            >
              <Square className="h-3.5 w-3.5" />
              <span>Stop</span>
            </button>
          )}
        </div>

        {/* Error Banner */}
        {errorMessage && (
          <div
            data-testid="cq-ai-error"
            className="rounded-lg border px-3.5 py-2.5 text-xs"
            style={{
              borderColor: 'var(--cq-danger-border)',
              backgroundColor: 'var(--cq-danger-soft)',
              color: 'var(--cq-danger)',
            }}
          >
            {errorMessage}
          </div>
        )}

        {/* Saved Confirmation */}
        {savedNotice && (
          <div
            className="flex items-center gap-2 rounded-lg border px-3.5 py-2.5 text-xs font-medium"
            style={{
              borderColor: 'var(--cq-accent-border)',
              backgroundColor: 'var(--cq-accent-soft)',
              color: 'var(--cq-accent)',
            }}
          >
            <CheckCircle2 className="h-4 w-4 shrink-0" />
            <span>{savedNotice}</span>
          </div>
        )}

        {/* Live Streaming Preview before final parse */}
        {running && streamedText && !draft && (
          <div
            className="rounded-xl border p-3.5"
            style={{
              borderColor: 'var(--cq-border-strong)',
              backgroundColor: 'var(--cq-surface-muted)',
            }}
          >
            <div className="mb-1.5 text-[10px] font-semibold uppercase tracking-wide" style={{ color: 'var(--cq-accent)' }}>
              Streaming On-Device Output…
            </div>
            <pre className="cq-mono whitespace-pre-wrap break-words text-[11px] leading-relaxed">
              {streamedText}
            </pre>
          </div>
        )}

        {/* Parsed Saveable Refined Clip */}
        {draft && (
          <div className="space-y-3">
            <div
              className="rounded-xl border p-4"
              style={{
                borderColor: 'var(--cq-border-strong)',
                backgroundColor: 'var(--cq-surface-muted)',
              }}
            >
              <div className="mb-2 flex flex-wrap items-center justify-between gap-2">
                <span className="text-xs font-semibold">{draft.title}</span>
                <div className="flex items-center gap-1.5">
                  <MimeBadge mime={draft.mime} compact />
                  <span className="text-[10px]" style={{ color: 'var(--cq-text-subtle)' }}>
                    AI-generated · Local-only
                  </span>
                </div>
              </div>

              <pre
                data-testid="cq-ai-output"
                className="cq-mono max-h-64 overflow-auto whitespace-pre-wrap break-words rounded-lg border p-3 text-[11px] leading-relaxed"
                style={{
                  borderColor: 'var(--cq-border)',
                  backgroundColor: 'var(--cq-surface)',
                }}
              >
                {draft.content}
              </pre>

              {draft.note && (
                <p className="mt-2 text-[11px]" style={{ color: 'var(--cq-text-muted)' }}>
                  {draft.note}
                </p>
              )}

              <div className="mt-2 flex flex-wrap gap-1">
                {draft.tags.map((tag) => (
                  <span
                    key={tag}
                    className="rounded-full px-2 py-0.5 text-[10px]"
                    style={{
                      backgroundColor: 'var(--cq-surface-elevated)',
                      color: 'var(--cq-text-muted)',
                    }}
                  >
                    #{tag}
                  </span>
                ))}
              </div>
            </div>

            <button
              type="button"
              onClick={handleSaveDraft}
              disabled={running}
              data-testid="cq-ai-save-btn"
              className="inline-flex w-full items-center justify-center gap-2 rounded-lg border px-4 py-2.5 text-xs font-semibold transition hover:opacity-90 disabled:opacity-60"
              style={{
                borderColor: 'var(--cq-accent-border)',
                backgroundColor: 'var(--cq-accent-soft)',
                color: 'var(--cq-text)',
              }}
            >
              <BookmarkPlus className="h-4 w-4" style={{ color: 'var(--cq-accent)' }} />
              <span>Save Refined Clip to Vault ({activeTabName})</span>
            </button>
          </div>
        )}
      </div>
    </div>
  );
};
