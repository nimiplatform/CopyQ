import { deriveClipTitle, detectClipMime, redactText } from './redactor';
import {
  DEFAULT_CLIPBOARD_TAB_ID,
  type ClipItem,
  type ClipMimeType,
  type ClipTab,
  type CommandRule,
  type CopyQExportBundle,
  type CopyQVaultState,
} from './types';

const VALID_MIMES = new Set<ClipMimeType>([
  'text/plain',
  'code/ts',
  'text/markdown',
  'application/json',
  'redacted/secret',
]);

function fenceLanguageForMime(mime: ClipMimeType): string {
  switch (mime) {
    case 'code/ts':
      return 'ts';
    case 'application/json':
      return 'json';
    case 'text/markdown':
      return 'markdown';
    case 'redacted/secret':
      return 'text';
    default:
      return 'text';
  }
}

/**
 * Serializes the vault to CopyQ's portable `.cpq.json` format.
 * Redacts detected secrets & PII by default (`redactSecrets = true`).
 */
export function exportVaultToCpqJson(
  state: CopyQVaultState,
  options: { readonly redactSecrets?: boolean; readonly now?: Date } = {},
): string {
  const redactSecrets = options.redactSecrets ?? state.autoRedactOnExport;
  const nowIso = (options.now ?? new Date()).toISOString();

  const exportedClips: ClipItem[] = state.clips.map((clip) => {
    if (!redactSecrets) return clip;
    const redContent = redactText(clip.content);
    const redTitle = redactText(clip.title);
    const redNote = redactText(clip.note);
    const changed = redContent.hasSecrets || redTitle.hasSecrets || redNote.hasSecrets;
    return {
      ...clip,
      title: redTitle.redacted,
      content: redContent.redacted,
      note: redNote.redacted,
      mime: changed && redContent.hasHighRiskSecrets ? 'redacted/secret' : clip.mime,
    };
  });

  const bundle: CopyQExportBundle = {
    format: 'copyq-nimi-vault',
    version: 1,
    exportedAt: nowIso,
    redacted: redactSecrets,
    tabs: state.tabs,
    clips: exportedClips,
    commands: state.commands,
  };

  return JSON.stringify(bundle, null, 2);
}

/**
 * Exports all clips grouped by tab to a clean Markdown Snippet Archive (`.md`).
 */
export function exportVaultToMarkdown(
  state: CopyQVaultState,
  options: { readonly redactSecrets?: boolean; readonly now?: Date } = {},
): string {
  const redactSecrets = options.redactSecrets ?? state.autoRedactOnExport;
  const nowIso = (options.now ?? new Date()).toISOString();

  const lines: string[] = [
    '# CopyQ Snippet Vault Export',
    '',
    `- Exported: \`${nowIso}\``,
    `- Total Clips: ${state.clips.length}`,
    `- Secret & PII Redaction: ${redactSecrets ? 'Enabled (Auto-Masked)' : 'Off (Raw Export)'}`,
    '',
  ];

  for (const tab of state.tabs) {
    const tabClips = state.clips
      .filter((c) => c.tabId === tab.id)
      .sort((a, b) => a.order - b.order);

    lines.push(`## ${tab.name} (${tabClips.length})`);
    lines.push('');

    if (tabClips.length === 0) {
      lines.push('_No clips in this tab._');
      lines.push('');
      continue;
    }

    for (const clip of tabClips) {
      const title = redactSecrets ? redactText(clip.title).redacted : clip.title;
      const content = redactSecrets ? redactText(clip.content).redacted : clip.content;
      const note = redactSecrets ? redactText(clip.note).redacted : clip.note;
      const lang = fenceLanguageForMime(clip.mime);
      const tagBadge = clip.tags.length > 0 ? ` · tags: ${clip.tags.map((t) => `#${t}`).join(' ')}` : '';
      const pinBadge = clip.pinned ? ' [Pinned]' : '';

      lines.push(`### ${title}${pinBadge}`);
      lines.push(`> Format: \`${clip.mime}\`${tagBadge}`);
      if (note.trim()) {
        lines.push(`> Note: ${note.trim()}`);
      }
      lines.push('');
      lines.push(`\`\`\`${lang}`);
      lines.push(content);
      lines.push('```');
      lines.push('');
    }
  }

  return lines.join('\n');
}

export interface CpqImportResult {
  readonly nextState: CopyQVaultState;
  readonly tabsAdded: number;
  readonly clipsAdded: number;
  readonly commandsAdded: number;
}

/**
 * Parses and merges a `.cpq.json` export bundle into the existing local vault.
 * Validates all unknown inputs at the trust boundary and fails closed on invalid JSON.
 */
export function importCpqJsonIntoVault(
  rawJson: string,
  current: CopyQVaultState,
  now: Date = new Date(),
): CpqImportResult {
  let parsed: unknown;
  try {
    parsed = JSON.parse(rawJson);
  } catch {
    throw new Error('Invalid JSON file. Expected a valid CopyQ .cpq.json bundle.');
  }

  if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
    throw new Error('Invalid CopyQ bundle: root payload must be a JSON object.');
  }

  const record = parsed as Record<string, unknown>;
  if (!Array.isArray(record.clips)) {
    throw new Error('Invalid CopyQ bundle: missing `clips` array.');
  }

  const nowIso = now.toISOString();
  const tabsById = new Map<string, ClipTab>(current.tabs.map((t) => [t.id, t]));
  let tabsAdded = 0;

  if (Array.isArray(record.tabs)) {
    for (const rawTab of record.tabs) {
      if (!rawTab || typeof rawTab !== 'object') continue;
      const t = rawTab as Record<string, unknown>;
      const id = typeof t.id === 'string' && t.id.trim() ? t.id.trim() : '';
      const name = typeof t.name === 'string' && t.name.trim() ? t.name.trim() : '';
      if (!id || !name || id === '__pinned__') continue;
      if (!tabsById.has(id)) {
        tabsById.set(id, { id, name });
        tabsAdded += 1;
      }
    }
  }

  const existingClipIds = new Set(current.clips.map((c) => c.id));
  const nextClips: ClipItem[] = [...current.clips];
  let maxOrder = nextClips.reduce((acc, c) => Math.max(acc, c.order), -1);
  let clipsAdded = 0;

  for (const rawClip of record.clips) {
    if (!rawClip || typeof rawClip !== 'object') continue;
    const c = rawClip as Record<string, unknown>;
    const content = typeof c.content === 'string' ? c.content : '';
    if (!content.trim()) continue;

    const rawTabId =
      typeof c.tabId === 'string' && tabsById.has(c.tabId)
        ? c.tabId
        : DEFAULT_CLIPBOARD_TAB_ID;
    const rawMime =
      typeof c.mime === 'string' && VALID_MIMES.has(c.mime as ClipMimeType)
        ? (c.mime as ClipMimeType)
        : detectClipMime(content);
    const rawTags = Array.isArray(c.tags)
      ? c.tags
          .filter((tag): tag is string => typeof tag === 'string' && tag.trim().length > 0)
          .map((tag) => tag.trim().toLowerCase())
      : [];

    const candidateId =
      typeof c.id === 'string' && c.id.trim() && !existingClipIds.has(c.id.trim())
        ? c.id.trim()
        : `clip-imp-${now.getTime()}-${clipsAdded}-${Math.random().toString(36).slice(2, 6)}`;
    existingClipIds.add(candidateId);

    maxOrder += 1;
    nextClips.push({
      id: candidateId,
      tabId: rawTabId,
      title:
        typeof c.title === 'string' && c.title.trim()
          ? c.title.trim()
          : deriveClipTitle(content),
      content,
      mime: rawMime,
      tags: [...new Set(rawTags)],
      pinned: Boolean(c.pinned),
      note: typeof c.note === 'string' ? c.note : '',
      order: maxOrder,
      createdAt: typeof c.createdAt === 'string' ? c.createdAt : nowIso,
      updatedAt: nowIso,
      copiedCount: typeof c.copiedCount === 'number' && c.copiedCount >= 0 ? c.copiedCount : 0,
      source: 'import',
    });
    clipsAdded += 1;
  }

  const existingCommandIds = new Set(current.commands.map((cmd) => cmd.id));
  const nextCommands: CommandRule[] = [...current.commands];
  let commandsAdded = 0;

  if (Array.isArray(record.commands)) {
    for (const rawCmd of record.commands) {
      if (!rawCmd || typeof rawCmd !== 'object') continue;
      const cmd = rawCmd as Record<string, unknown>;
      const id = typeof cmd.id === 'string' && cmd.id.trim() ? cmd.id.trim() : '';
      const name = typeof cmd.name === 'string' && cmd.name.trim() ? cmd.name.trim() : '';
      if (!id || !name || existingCommandIds.has(id)) continue;
      if (cmd.kind !== 'regex_replace') continue;
      existingCommandIds.add(id);
      nextCommands.push({
        id,
        name,
        description: typeof cmd.description === 'string' ? cmd.description : 'Imported regex command',
        enabled: cmd.enabled !== false,
        automatic: Boolean(cmd.automatic),
        builtIn: false,
        kind: 'regex_replace',
        pattern: typeof cmd.pattern === 'string' ? cmd.pattern : '',
        flags: typeof cmd.flags === 'string' ? cmd.flags : 'g',
        replacement: typeof cmd.replacement === 'string' ? cmd.replacement : '',
      });
      commandsAdded += 1;
    }
  }

  return {
    nextState: {
      ...current,
      tabs: [...tabsById.values()],
      clips: nextClips,
      commands: nextCommands,
      updatedAt: nowIso,
    },
    tabsAdded,
    clipsAdded,
    commandsAdded,
  };
}
