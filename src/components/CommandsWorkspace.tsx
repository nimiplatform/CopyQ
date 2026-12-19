import React, { useMemo, useRef, useState } from 'react';
import {
  CheckCircle2,
  Download,
  FileCode2,
  FileJson,
  Play,
  Plus,
  ShieldAlert,
  ShieldCheck,
  Terminal,
  Trash2,
  Upload,
  Zap,
} from 'lucide-react';
import { applyCommandToText } from '@/core/commands';
import { downloadTextFile } from '@/core/clipboard';
import {
  exportVaultToCpqJson,
  exportVaultToMarkdown,
  importCpqJsonIntoVault,
} from '@/core/portability';
import { redactText } from '@/core/redactor';
import type {
  ClipItem,
  ClipMimeType,
  CommandRule,
  CopyQVaultState,
} from '@/core/types';

interface CommandsWorkspaceProps {
  readonly vault: CopyQVaultState;
  readonly selectedClipId: string | null;
  readonly onToggleCommandEnabled: (commandId: string) => void;
  readonly onToggleCommandAutomatic: (commandId: string) => void;
  readonly onAddCustomCommand: (rule: Omit<CommandRule, 'id' | 'builtIn'>) => void;
  readonly onDeleteCommand: (commandId: string) => void;
  readonly onApplyTransformToClip: (
    clipId: string,
    nextContent: string,
    suggestedMime?: ClipMimeType,
  ) => void;
  readonly onSaveTransformAsNewClip: (
    sourceClip: ClipItem,
    ruleName: string,
    nextContent: string,
    suggestedMime?: ClipMimeType,
  ) => void;
  readonly onToggleAutoRedactOnExport: (enabled: boolean) => void;
  readonly onImportVaultState: (nextState: CopyQVaultState) => void;
}

export const CommandsWorkspace: React.FC<CommandsWorkspaceProps> = ({
  vault,
  selectedClipId,
  onToggleCommandEnabled,
  onToggleCommandAutomatic,
  onAddCustomCommand,
  onDeleteCommand,
  onApplyTransformToClip,
  onSaveTransformAsNewClip,
  onToggleAutoRedactOnExport,
  onImportVaultState,
}) => {
  const [targetClipId, setTargetClipId] = useState<string>(
    selectedClipId && vault.clips.some((c) => c.id === selectedClipId)
      ? selectedClipId
      : vault.clips[0]?.id ?? '',
  );
  const [activeCommandId, setActiveCommandId] = useState<string>(
    vault.commands[0]?.id ?? '',
  );

  // New Custom RegExp Command state
  const [showAddRule, setShowAddRule] = useState(false);
  const [ruleName, setRuleName] = useState('');
  const [ruleDesc, setRuleDesc] = useState('');
  const [rulePattern, setRulePattern] = useState('');
  const [ruleFlags, setRuleFlags] = useState('g');
  const [ruleReplacement, setRuleReplacement] = useState('');
  const [ruleAuto, setRuleAuto] = useState(false);
  const [ruleError, setRuleError] = useState<string | null>(null);

  // Portability import/export state
  const [showPasteImport, setShowPasteImport] = useState(false);
  const [pasteJsonText, setPasteJsonText] = useState('');
  const [statusBanner, setStatusBanner] = useState<{
    readonly kind: 'ok' | 'error';
    readonly text: string;
  } | null>(null);
  const fileInputRef = useRef<HTMLInputElement | null>(null);

  const activeClip = useMemo(
    () => vault.clips.find((c) => c.id === targetClipId) ?? vault.clips[0] ?? null,
    [vault.clips, targetClipId],
  );

  const activeCommand = useMemo(
    () => vault.commands.find((c) => c.id === activeCommandId) ?? vault.commands[0] ?? null,
    [vault.commands, activeCommandId],
  );

  const previewResult = useMemo(() => {
    if (!activeClip || !activeCommand) return null;
    return applyCommandToText(activeCommand, activeClip.content);
  }, [activeClip, activeCommand]);

  const secretAudit = useMemo(() => {
    let clipsWithSecrets = 0;
    let totalFindings = 0;
    for (const clip of vault.clips) {
      const res = redactText(clip.content);
      if (res.hasSecrets) {
        clipsWithSecrets += 1;
        totalFindings += res.findings.length;
      }
    }
    return { clipsWithSecrets, totalFindings };
  }, [vault.clips]);

  const handleCreateCustomRule = (event: React.FormEvent) => {
    event.preventDefault();
    const cleanName = ruleName.trim();
    const cleanPattern = rulePattern.trim();
    if (!cleanName || !cleanPattern) {
      setRuleError('Provide both a command name and a RegExp pattern.');
      return;
    }
    try {
      new RegExp(cleanPattern, ruleFlags.replace(/[^dgimsuvy]/g, '') || 'g');
    } catch (cause) {
      setRuleError(cause instanceof Error ? cause.message : 'Invalid RegExp syntax');
      return;
    }

    onAddCustomCommand({
      name: cleanName,
      description: ruleDesc.trim() || `Regex replace /${cleanPattern}/${ruleFlags || 'g'}`,
      enabled: true,
      automatic: ruleAuto,
      kind: 'regex_replace',
      pattern: cleanPattern,
      flags: ruleFlags.replace(/[^dgimsuvy]/g, '') || 'g',
      replacement: ruleReplacement,
    });
    setRuleName('');
    setRuleDesc('');
    setRulePattern('');
    setRuleFlags('g');
    setRuleReplacement('');
    setRuleAuto(false);
    setRuleError(null);
    setShowAddRule(false);
    setStatusBanner({ kind: 'ok', text: `Added custom command "${cleanName}".` });
  };

  const handleExportCpqJson = () => {
    const json = exportVaultToCpqJson(vault, { redactSecrets: vault.autoRedactOnExport });
    const stamp = new Date().toISOString().slice(0, 10);
    downloadTextFile(`copyq-vault-${stamp}.cpq.json`, json, 'application/json;charset=utf-8');
    setStatusBanner({
      kind: 'ok',
      text: `Exported ${vault.clips.length} clip(s) to .cpq.json (${
        vault.autoRedactOnExport ? 'secrets auto-redacted' : 'raw mode'
      }).`,
    });
  };

  const handleExportMarkdown = () => {
    const md = exportVaultToMarkdown(vault, { redactSecrets: vault.autoRedactOnExport });
    const stamp = new Date().toISOString().slice(0, 10);
    downloadTextFile(`copyq-snippets-${stamp}.md`, md, 'text/markdown;charset=utf-8');
    setStatusBanner({
      kind: 'ok',
      text: `Exported Markdown snippet archive (${
        vault.autoRedactOnExport ? 'secrets auto-redacted' : 'raw mode'
      }).`,
    });
  };

  const runImportFromText = (raw: string) => {
    try {
      const result = importCpqJsonIntoVault(raw, vault);
      onImportVaultState(result.nextState);
      setStatusBanner({
        kind: 'ok',
        text: `Imported ${result.clipsAdded} clip(s), ${result.tabsAdded} tab(s), and ${result.commandsAdded} custom command(s).`,
      });
      setPasteJsonText('');
      setShowPasteImport(false);
    } catch (cause) {
      setStatusBanner({
        kind: 'error',
        text: cause instanceof Error ? cause.message : 'Failed to import .cpq.json bundle.',
      });
    }
  };

  const handleFileChange = async (event: React.ChangeEvent<HTMLInputElement>) => {
    const file = event.target.files?.[0];
    if (!file) return;
    const text = await file.text();
    runImportFromText(text);
    event.target.value = '';
  };

  return (
    <div className="cq-scrollbar flex-1 overflow-y-auto p-5">
      <div className="mx-auto max-w-6xl space-y-5">
        {/* Top Secret & PII Overview Strip */}
        <div
          className="flex flex-wrap items-center justify-between gap-4 rounded-xl border px-5 py-4"
          style={{
            borderColor: 'var(--cq-border)',
            backgroundColor: 'var(--cq-surface)',
          }}
        >
          <div className="flex items-start gap-3">
            {secretAudit.totalFindings > 0 ? (
              <ShieldAlert className="mt-0.5 h-5 w-5 shrink-0" style={{ color: 'var(--cq-danger)' }} />
            ) : (
              <ShieldCheck className="mt-0.5 h-5 w-5 shrink-0" style={{ color: 'var(--cq-accent)' }} />
            )}
            <div>
              <h2 className="text-sm font-semibold">
                Programmable Commands &amp; Local Secret Redaction Engine
              </h2>
              <p className="mt-0.5 text-xs" style={{ color: 'var(--cq-text-muted)' }}>
                {secretAudit.totalFindings > 0
                  ? `Detected ${secretAudit.totalFindings} secret/PII pattern(s) across ${secretAudit.clipsWithSecrets} clip(s). All exports and local AI calls auto-redact sensitive values.`
                  : 'Zero unredacted secrets or PII currently detected across your local clipboard vault.'}
              </p>
            </div>
          </div>

          <button
            type="button"
            onClick={() => setShowAddRule((prev) => !prev)}
            className="inline-flex items-center gap-1.5 rounded-lg px-3.5 py-2 text-xs font-semibold text-white transition hover:opacity-95"
            style={{ backgroundColor: 'var(--cq-accent)' }}
          >
            <Plus className="h-3.5 w-3.5" />
            <span>New RegExp Command</span>
          </button>
        </div>

        {statusBanner && (
          <div
            className="flex items-center gap-2 rounded-lg border px-4 py-2.5 text-xs font-medium"
            style={{
              borderColor:
                statusBanner.kind === 'ok' ? 'var(--cq-accent-border)' : 'var(--cq-danger-border)',
              backgroundColor:
                statusBanner.kind === 'ok' ? 'var(--cq-accent-soft)' : 'var(--cq-danger-soft)',
              color: statusBanner.kind === 'ok' ? 'var(--cq-accent)' : 'var(--cq-danger)',
            }}
          >
            <CheckCircle2 className="h-4 w-4 shrink-0" />
            <span>{statusBanner.text}</span>
          </div>
        )}

        {/* Custom RegExp Command Builder */}
        {showAddRule && (
          <form
            onSubmit={handleCreateCustomRule}
            className="space-y-3 rounded-xl border p-4 text-xs"
            style={{
              borderColor: 'var(--cq-accent-border)',
              backgroundColor: 'var(--cq-surface)',
            }}
          >
            <div className="flex items-center justify-between">
              <span className="font-semibold">Create Custom CopyQ RegExp Command</span>
              <button
                type="button"
                onClick={() => setShowAddRule(false)}
                className="text-[11px] underline"
                style={{ color: 'var(--cq-text-subtle)' }}
              >
                Cancel
              </button>
            </div>

            <div className="grid gap-3 md:grid-cols-2">
              <div>
                <label className="mb-1 block text-[11px] font-medium" htmlFor="cq-rule-name">
                  Command Name
                </label>
                <input
                  id="cq-rule-name"
                  type="text"
                  value={ruleName}
                  onChange={(e) => setRuleName(e.target.value)}
                  placeholder="e.g., Collapse Multiple Spaces"
                  className="cq-input w-full px-3 py-1.5 text-xs"
                />
              </div>
              <div>
                <label className="mb-1 block text-[11px] font-medium" htmlFor="cq-rule-desc">
                  Description
                </label>
                <input
                  id="cq-rule-desc"
                  type="text"
                  value={ruleDesc}
                  onChange={(e) => setRuleDesc(e.target.value)}
                  placeholder="Optional note on what this transform does"
                  className="cq-input w-full px-3 py-1.5 text-xs"
                />
              </div>
            </div>

            <div className="grid gap-3 md:grid-cols-6">
              <div className="md:col-span-3">
                <label className="mb-1 block text-[11px] font-medium" htmlFor="cq-rule-pattern">
                  RegExp Pattern
                </label>
                <input
                  id="cq-rule-pattern"
                  type="text"
                  value={rulePattern}
                  onChange={(e) => setRulePattern(e.target.value)}
                  placeholder="e.g., [ \t]{2,}"
                  className="cq-input cq-mono w-full px-3 py-1.5 text-xs"
                />
              </div>
              <div className="md:col-span-1">
                <label className="mb-1 block text-[11px] font-medium" htmlFor="cq-rule-flags">
                  Flags
                </label>
                <input
                  id="cq-rule-flags"
                  type="text"
                  value={ruleFlags}
                  onChange={(e) => setRuleFlags(e.target.value)}
                  placeholder="g"
                  className="cq-input cq-mono w-full px-3 py-1.5 text-xs"
                />
              </div>
              <div className="md:col-span-2">
                <label className="mb-1 block text-[11px] font-medium" htmlFor="cq-rule-replace">
                  Replacement
                </label>
                <input
                  id="cq-rule-replace"
                  type="text"
                  value={ruleReplacement}
                  onChange={(e) => setRuleReplacement(e.target.value)}
                  placeholder="Replacement string ($1, etc.)"
                  className="cq-input cq-mono w-full px-3 py-1.5 text-xs"
                />
              </div>
            </div>

            {ruleError && (
              <div className="text-[11px]" style={{ color: 'var(--cq-danger)' }}>
                {ruleError}
              </div>
            )}

            <div className="flex items-center justify-between pt-1">
              <label className="inline-flex cursor-pointer items-center gap-2 text-[11px]">
                <input
                  type="checkbox"
                  checked={ruleAuto}
                  onChange={(e) => setRuleAuto(e.target.checked)}
                />
                <span>Run automatically when adding new clips</span>
              </label>
              <button
                type="submit"
                className="rounded-lg px-4 py-1.5 text-xs font-semibold text-white"
                style={{ backgroundColor: 'var(--cq-accent)' }}
              >
                Save Command Rule
              </button>
            </div>
          </form>
        )}

        {/* Main 2-Column Commands List + Live Before/After Diff Runner */}
        <div className="grid gap-5 lg:grid-cols-12">
          {/* Left: Command Rules Catalog */}
          <div
            className="rounded-xl border lg:col-span-5"
            style={{
              borderColor: 'var(--cq-border)',
              backgroundColor: 'var(--cq-surface)',
            }}
          >
            <div
              className="flex items-center justify-between border-b px-4 py-3"
              style={{ borderColor: 'var(--cq-border)', backgroundColor: 'var(--cq-surface-muted)' }}
            >
              <div className="flex items-center gap-2 text-xs font-semibold">
                <Terminal className="h-3.5 w-3.5" style={{ color: 'var(--cq-accent)' }} />
                <span>Command Rules ({vault.commands.length})</span>
              </div>
              <span className="text-[10px]" style={{ color: 'var(--cq-text-subtle)' }}>
                Click a rule to preview diff
              </span>
            </div>

            <div className="divide-y" style={{ borderColor: 'var(--cq-border)' }}>
              {vault.commands.map((rule) => {
                const selected = activeCommand?.id === rule.id;
                return (
                  <div
                    key={rule.id}
                    onClick={() => setActiveCommandId(rule.id)}
                    role="button"
                    tabIndex={0}
                    onKeyDown={(e) => {
                      if (e.key === 'Enter' || e.key === ' ') {
                        e.preventDefault();
                        setActiveCommandId(rule.id);
                      }
                    }}
                    className="cursor-pointer p-3.5 transition"
                    style={{
                      backgroundColor: selected ? 'var(--cq-accent-soft)' : 'transparent',
                      borderColor: 'var(--cq-border)',
                    }}
                  >
                    <div className="flex items-start justify-between gap-2">
                      <div className="min-w-0">
                        <div className="flex items-center gap-1.5">
                          <span className="text-xs font-semibold">{rule.name}</span>
                          {rule.automatic && (
                            <span
                              className="inline-flex items-center gap-0.5 rounded-full px-1.5 py-0.5 text-[10px] font-semibold"
                              style={{
                                backgroundColor: 'var(--cq-accent-soft)',
                                color: 'var(--cq-accent)',
                                border: '1px solid var(--cq-accent-border)',
                              }}
                            >
                              <Zap className="h-2.5 w-2.5" />
                              Auto
                            </span>
                          )}
                        </div>
                        <p
                          className="mt-1 text-[11px] leading-relaxed"
                          style={{ color: 'var(--cq-text-muted)' }}
                        >
                          {rule.description}
                        </p>
                        {rule.kind === 'regex_replace' && rule.pattern && (
                          <div
                            className="cq-mono mt-1.5 inline-block rounded px-1.5 py-0.5 text-[10px]"
                            style={{
                              backgroundColor: 'var(--cq-surface-elevated)',
                              color: 'var(--cq-text-muted)',
                            }}
                          >
                            /{rule.pattern}/{rule.flags ?? 'g'} → {rule.replacement ?? ''}
                          </div>
                        )}
                      </div>

                      {!rule.builtIn && (
                        <button
                          type="button"
                          onClick={(e) => {
                            e.stopPropagation();
                            onDeleteCommand(rule.id);
                          }}
                          aria-label={`Delete command ${rule.name}`}
                          className="rounded p-1 transition hover:opacity-80"
                          style={{ color: 'var(--cq-danger)' }}
                        >
                          <Trash2 className="h-3.5 w-3.5" />
                        </button>
                      )}
                    </div>

                    <div
                      className="mt-2.5 flex items-center gap-4 text-[11px]"
                      onClick={(e) => e.stopPropagation()}
                    >
                      <label className="inline-flex cursor-pointer items-center gap-1.5">
                        <input
                          type="checkbox"
                          checked={rule.enabled}
                          onChange={() => onToggleCommandEnabled(rule.id)}
                        />
                        <span>Enabled</span>
                      </label>
                      <label className="inline-flex cursor-pointer items-center gap-1.5">
                        <input
                          type="checkbox"
                          checked={rule.automatic}
                          onChange={() => onToggleCommandAutomatic(rule.id)}
                        />
                        <span>Auto on capture</span>
                      </label>
                    </div>
                  </div>
                );
              })}
            </div>
          </div>

          {/* Right: Live Command Runner & Diff Preview */}
          <div
            className="flex flex-col rounded-xl border lg:col-span-7"
            style={{
              borderColor: 'var(--cq-border)',
              backgroundColor: 'var(--cq-surface)',
            }}
          >
            <div
              className="flex flex-wrap items-center justify-between gap-2 border-b px-4 py-3"
              style={{ borderColor: 'var(--cq-border)', backgroundColor: 'var(--cq-surface-muted)' }}
            >
              <div className="flex items-center gap-2 text-xs font-semibold">
                <Play className="h-3.5 w-3.5" style={{ color: 'var(--cq-accent)' }} />
                <span>Live Before / After Diff Preview</span>
              </div>
              <select
                value={activeClip?.id ?? ''}
                onChange={(e) => setTargetClipId(e.target.value)}
                aria-label="Target clip for command preview"
                data-testid="cq-cmd-clip-select"
                className="cq-input max-w-xs px-2.5 py-1 text-xs"
              >
                {vault.clips.map((clip) => (
                  <option key={clip.id} value={clip.id}>
                    {clip.title}
                  </option>
                ))}
              </select>
            </div>

            {!activeClip || !activeCommand || !previewResult ? (
              <div className="p-8 text-center text-xs" style={{ color: 'var(--cq-text-subtle)' }}>
                Select a clip and command rule to preview the deterministic transformation.
              </div>
            ) : (
              <div className="flex flex-1 flex-col gap-3 p-4 text-xs">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div>
                    <div className="font-semibold">
                      Rule: <span style={{ color: 'var(--cq-accent)' }}>{activeCommand.name}</span>
                    </div>
                    <div
                      className="mt-0.5 text-[11px]"
                      style={{
                        color: previewResult.error ? 'var(--cq-danger)' : 'var(--cq-text-muted)',
                      }}
                    >
                      {previewResult.summary}
                    </div>
                  </div>

                  <div className="flex items-center gap-2">
                    <button
                      type="button"
                      disabled={!previewResult.changed || Boolean(previewResult.error)}
                      onClick={() => {
                        onApplyTransformToClip(
                          activeClip.id,
                          previewResult.output,
                          previewResult.suggestedMime,
                        );
                        setStatusBanner({
                          kind: 'ok',
                          text: `Applied "${activeCommand.name}" to "${activeClip.title}".`,
                        });
                      }}
                      data-testid="cq-cmd-apply-btn"
                      className="rounded-lg px-3 py-1.5 text-xs font-semibold text-white transition hover:opacity-95 disabled:opacity-45"
                      style={{ backgroundColor: 'var(--cq-accent)' }}
                    >
                      Apply to Clip
                    </button>
                    <button
                      type="button"
                      disabled={!previewResult.changed || Boolean(previewResult.error)}
                      onClick={() => {
                        onSaveTransformAsNewClip(
                          activeClip,
                          activeCommand.name,
                          previewResult.output,
                          previewResult.suggestedMime,
                        );
                        setStatusBanner({
                          kind: 'ok',
                          text: `Saved transformed copy of "${activeClip.title}" as a new clip.`,
                        });
                      }}
                      data-testid="cq-cmd-save-new-btn"
                      className="rounded-lg border px-3 py-1.5 text-xs font-medium transition hover:opacity-85 disabled:opacity-45"
                      style={{ borderColor: 'var(--cq-border-strong)' }}
                    >
                      Save as New Clip
                    </button>
                  </div>
                </div>

                {/* Line-by-line Diff Output */}
                <div
                  data-testid="cq-diff-preview"
                  className="cq-scrollbar cq-mono max-h-80 overflow-auto rounded-lg border text-[11px] leading-relaxed"
                  style={{
                    borderColor: 'var(--cq-border)',
                    backgroundColor: 'var(--cq-surface-muted)',
                  }}
                >
                  {previewResult.diff.map((line, index) => {
                    const bg =
                      line.type === 'added'
                        ? 'var(--cq-diff-add-bg)'
                        : line.type === 'removed'
                          ? 'var(--cq-diff-del-bg)'
                          : 'transparent';
                    const color =
                      line.type === 'added'
                        ? 'var(--cq-diff-add-text)'
                        : line.type === 'removed'
                          ? 'var(--cq-diff-del-text)'
                          : 'var(--cq-text)';
                    const prefix =
                      line.type === 'added' ? '+' : line.type === 'removed' ? '-' : ' ';

                    return (
                      <div
                        key={index}
                        className="flex whitespace-pre-wrap break-all px-3 py-0.5"
                        style={{ backgroundColor: bg, color }}
                      >
                        <span className="w-5 shrink-0 select-none font-bold opacity-80">
                          {prefix}
                        </span>
                        <span className="flex-1">{line.text || ' '}</span>
                      </div>
                    );
                  })}
                </div>
              </div>
            )}
          </div>
        </div>

        {/* CopyQ Portability (.cpq.json & Markdown Export / Import) */}
        <section
          className="rounded-xl border p-5"
          style={{
            borderColor: 'var(--cq-border)',
            backgroundColor: 'var(--cq-surface)',
          }}
        >
          <div className="flex flex-wrap items-start justify-between gap-4">
            <div>
              <h3 className="text-sm font-semibold">
                CopyQ Vault Portability (.cpq.json &amp; Markdown Snippets)
              </h3>
              <p className="mt-1 text-xs" style={{ color: 'var(--cq-text-muted)' }}>
                Export your tabs, clips, and custom RegExp commands as portable local archives or
                import an existing <code>.cpq.json</code> backup.
              </p>
            </div>

            <label className="inline-flex cursor-pointer items-center gap-2 rounded-lg border px-3 py-2 text-xs font-medium"
              style={{
                borderColor: 'var(--cq-accent-border)',
                backgroundColor: 'var(--cq-accent-soft)',
                color: 'var(--cq-accent)',
              }}
            >
              <input
                type="checkbox"
                checked={vault.autoRedactOnExport}
                onChange={(e) => onToggleAutoRedactOnExport(e.target.checked)}
              />
              <span>Auto-redact secrets &amp; PII on export</span>
            </label>
          </div>

          <div className="mt-4 flex flex-wrap items-center gap-2.5 text-xs">
            <button
              type="button"
              onClick={handleExportCpqJson}
              className="inline-flex items-center gap-1.5 rounded-lg border px-3.5 py-2 font-medium transition hover:opacity-85"
              style={{
                borderColor: 'var(--cq-border-strong)',
                backgroundColor: 'var(--cq-surface-muted)',
              }}
            >
              <FileJson className="h-4 w-4" style={{ color: 'var(--cq-accent)' }} />
              <span>Export .cpq.json</span>
              <Download className="h-3.5 w-3.5 opacity-60" />
            </button>

            <button
              type="button"
              onClick={handleExportMarkdown}
              className="inline-flex items-center gap-1.5 rounded-lg border px-3.5 py-2 font-medium transition hover:opacity-85"
              style={{
                borderColor: 'var(--cq-border-strong)',
                backgroundColor: 'var(--cq-surface-muted)',
              }}
            >
              <FileCode2 className="h-4 w-4" style={{ color: 'var(--cq-purple)' }} />
              <span>Export Markdown (.md)</span>
              <Download className="h-3.5 w-3.5 opacity-60" />
            </button>

            <input
              ref={fileInputRef}
              type="file"
              accept=".json,.cpq.json,application/json"
              onChange={(e) => void handleFileChange(e)}
              className="hidden"
            />
            <button
              type="button"
              onClick={() => fileInputRef.current?.click()}
              className="inline-flex items-center gap-1.5 rounded-lg border px-3.5 py-2 font-medium transition hover:opacity-85"
              style={{
                borderColor: 'var(--cq-border-strong)',
                backgroundColor: 'var(--cq-surface-muted)',
              }}
            >
              <Upload className="h-4 w-4" style={{ color: 'var(--cq-info)' }} />
              <span>Import .cpq.json File</span>
            </button>

            <button
              type="button"
              onClick={() => setShowPasteImport((prev) => !prev)}
              className="rounded-lg border px-3 py-2 font-medium transition hover:opacity-85"
              style={{ borderColor: 'var(--cq-border-strong)' }}
            >
              {showPasteImport ? 'Hide Paste Import' : 'Paste .cpq.json'}
            </button>
          </div>

          {showPasteImport && (
            <div className="mt-3 space-y-2">
              <textarea
                rows={5}
                value={pasteJsonText}
                onChange={(e) => setPasteJsonText(e.target.value)}
                placeholder='Paste a CopyQ .cpq.json payload here ({"format":"copyq-nimi-vault","clips":[...]})'
                className="cq-input cq-mono w-full p-3 text-xs"
              />
              <button
                type="button"
                disabled={!pasteJsonText.trim()}
                onClick={() => runImportFromText(pasteJsonText)}
                className="rounded-lg px-4 py-1.5 text-xs font-semibold text-white disabled:opacity-50"
                style={{ backgroundColor: 'var(--cq-accent)' }}
              >
                Merge JSON into Vault
              </button>
            </div>
          )}
        </section>
      </div>
    </div>
  );
};
