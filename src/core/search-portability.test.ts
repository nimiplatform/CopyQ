import { describe, expect, it } from 'vitest';
import {
  exportVaultToCpqJson,
  exportVaultToMarkdown,
  importCpqJsonIntoVault,
} from './portability';
import { createSeedVaultState } from './seed';
import { filterClips } from './search';
import { PINNED_TAB_ID } from './types';

describe('CopyQ Search & RegExp Filter', () => {
  const vault = createSeedVaultState(new Date('2026-01-15T10:00:00.000Z'));

  it('filters by tab, Pinned smart tab, substring, MIME, and tag', () => {
    const clipboardOnly = filterClips(vault.clips, { tabId: 'clipboard' });
    expect(clipboardOnly.clips.length).toBe(5);

    const pinnedOnly = filterClips(vault.clips, { tabId: PINNED_TAB_ID });
    expect(pinnedOnly.clips.length).toBeGreaterThanOrEqual(3);
    expect(pinnedOnly.clips.every((c) => c.pinned)).toBe(true);

    const jsonOnly = filterClips(vault.clips, { mimeFilter: 'application/json' });
    expect(jsonOnly.clips.every((c) => c.mime === 'application/json')).toBe(true);

    const tsTag = filterClips(vault.clips, { tagFilter: 'typescript' });
    expect(tsTag.clips.length).toBe(2);
  });

  it('supports RegExp filtering and surfaces syntax errors safely', () => {
    const regexMatch = filterClips(vault.clips, {
      query: 'debounce|Healthcheck',
      regexMode: true,
    });
    expect(regexMatch.regexError).toBeNull();
    expect(regexMatch.clips.length).toBe(2);

    const invalidRegex = filterClips(vault.clips, {
      query: '(unclosed[group',
      regexMode: true,
    });
    expect(invalidRegex.clips).toEqual([]);
    expect(invalidRegex.regexError).toBeTruthy();
  });
});

describe('CopyQ .cpq.json & Markdown Portability', () => {
  const vault = createSeedVaultState(new Date('2026-01-15T10:00:00.000Z'));

  it('auto-redacts secrets & PII when exporting .cpq.json and Markdown', () => {
    const jsonText = exportVaultToCpqJson(vault, { redactSecrets: true });
    expect(jsonText).toContain('"format": "copyq-nimi-vault"');
    expect(jsonText).toContain('"redacted": true');
    expect(jsonText).not.toContain('sk-copyqdemo1234567890abcd');
    expect(jsonText).not.toContain('demo_local_pass_8841');
    expect(jsonText).not.toContain('dev-demo@example.test');
    expect(jsonText).toContain('[REDACTED_API_KEY]');
    expect(jsonText).toContain('[REDACTED_EMAIL]');

    const mdText = exportVaultToMarkdown(vault, { redactSecrets: true });
    expect(mdText).toContain('# CopyQ Snippet Vault Export');
    expect(mdText).toContain('## &clipboard');
    expect(mdText).not.toContain('sk-copyqdemo1234567890abcd');
    expect(mdText).toContain('[REDACTED_API_KEY]');
  });

  it('imports .cpq.json bundles cleanly and fails closed on invalid input', () => {
    const bundle = JSON.stringify({
      format: 'copyq-nimi-vault',
      version: 1,
      tabs: [{ id: 'ops', name: 'Ops Runbooks' }],
      clips: [
        {
          id: 'clip-imported-1',
          tabId: 'ops',
          title: 'Restart Local Daemon',
          content: 'systemctl --user restart copyq',
          mime: 'text/plain',
          tags: ['ops', 'linux'],
          pinned: true,
        },
      ],
      commands: [
        {
          id: 'cmd-imp-regex',
          name: 'Strip Prefix',
          description: 'Remove TODO:',
          enabled: true,
          automatic: false,
          builtIn: false,
          kind: 'regex_replace',
          pattern: '^TODO:\\s*',
          flags: 'gm',
          replacement: '',
        },
      ],
    });

    const imported = importCpqJsonIntoVault(bundle, vault);
    expect(imported.tabsAdded).toBe(1);
    expect(imported.clipsAdded).toBe(1);
    expect(imported.commandsAdded).toBe(1);
    expect(imported.nextState.clips.length).toBe(vault.clips.length + 1);
    expect(imported.nextState.tabs.some((t) => t.id === 'ops')).toBe(true);

    expect(() => importCpqJsonIntoVault('{not-json', vault)).toThrow(/Invalid JSON/);
    expect(() => importCpqJsonIntoVault('{"foo":"bar"}', vault)).toThrow(/missing `clips` array/);
  });
});
