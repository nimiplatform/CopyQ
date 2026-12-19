import { describe, expect, it, vi } from 'vitest';
import type { NimiAppIntegrationProvider } from '@nimiplatform/sdk/app';
import { createSeedVaultState } from '@/core/seed';
import {
  CLIPS_LIST_TABS_OP,
  CLIPS_SEARCH_SAFE_OP,
  COPYQ_INTEGRATION_ID,
  COPYQ_INTEGRATION_OPERATIONS,
  dispatchCopyQIntegrationOperation,
  selectSafeClipSearch,
  selectTabsSummary,
  serveCopyQClipsIntegrationScope,
} from './clips-provider';

describe('CopyQ Safe Integration Provider (io.github.nimiplatform.copyq.clips.v1)', () => {
  const vault = createSeedVaultState(new Date('2026-01-15T10:00:00.000Z'));

  it('declares read-only operations with retryPolicy none and supportsCancel false', () => {
    expect(COPYQ_INTEGRATION_OPERATIONS).toHaveLength(2);
    for (const op of COPYQ_INTEGRATION_OPERATIONS) {
      expect(op.effect).toBe('read');
      expect(op.retryPolicy).toBe('none');
      expect(op.supportsCancel).toBe(false);
    }
    expect(COPYQ_INTEGRATION_OPERATIONS.map((o) => o.name)).toEqual([
      CLIPS_SEARCH_SAFE_OP,
      CLIPS_LIST_TABS_OP,
    ]);
  });

  it('excludes secret-bearing clips and redacts medium PII in clips.search_safe', () => {
    const vaultWithEmailClip = {
      ...vault,
      clips: [
        ...vault.clips,
        {
          id: 'clip-contact-note',
          tabId: 'clipboard',
          title: 'Support Contact',
          content: 'Reach docs team at help.desk@example.test for guidance.',
          mime: 'text/plain' as const,
          tags: ['docs'],
          pinned: false,
          note: '',
          order: 99,
          createdAt: '2026-01-15T10:00:00.000Z',
          updatedAt: '2026-01-15T10:00:00.000Z',
          copiedCount: 0,
          source: 'manual' as const,
        },
      ],
    };

    const allSafe = selectSafeClipSearch(vaultWithEmailClip, {});
    expect(allSafe.excludedSecretCount).toBe(1);
    expect(allSafe.clips.some((c) => c.id === 'clip-secret-sample')).toBe(false);

    const contactRes = selectSafeClipSearch(vaultWithEmailClip, { query: 'help.desk' });
    expect(contactRes.totalMatches).toBe(1);
    expect(contactRes.clips[0].safeExcerpt).not.toContain('help.desk@example.test');
    expect(contactRes.clips[0].safeExcerpt).toContain('[REDACTED_EMAIL]');
    expect(contactRes.clips[0].redactedCount).toBe(1);
  });

  it('lists tabs and counts via clips.list_tabs without exposing clip bodies', () => {
    const summary = selectTabsSummary(vault);
    expect(summary.totalClips).toBe(vault.clips.length);
    expect(summary.pinnedCount).toBeGreaterThanOrEqual(3);
    expect(summary.tabs.map((t) => t.name)).toEqual([
      '&clipboard',
      'Code Snippets',
      'Templates',
      'Pinned',
    ]);
  });

  it('dispatches valid operations and fails closed on invalid JSON, regex, or unknown ops', () => {
    const reader = { readVaultState: () => vault };
    const tabsOut = dispatchCopyQIntegrationOperation(reader, CLIPS_LIST_TABS_OP, '{}');
    expect('totalClips' in tabsOut).toBe(true);

    expect(() =>
      dispatchCopyQIntegrationOperation(reader, CLIPS_SEARCH_SAFE_OP, '{invalid'),
    ).toThrow('COPYQ_INVALID_INPUT');
    expect(() =>
      dispatchCopyQIntegrationOperation(
        reader,
        CLIPS_SEARCH_SAFE_OP,
        JSON.stringify({ query: '[broken', regex: true }),
      ),
    ).toThrow('COPYQ_INVALID_REGEX');
    expect(() =>
      dispatchCopyQIntegrationOperation(reader, 'clips.delete_all', '{}'),
    ).toThrow('COPYQ_UNSUPPORTED_OPERATION');
  });

  it('registers, serves polled integration calls, and unregisters cleanly on abort', async () => {
    const controller = new AbortController();
    const completedCalls: Array<{ callId: string; resultJson: string; errorCode: string }> = [];
    let pollCount = 0;

    const mockProvider: NimiAppIntegrationProvider = {
      registerProvider: vi.fn(async (input) => {
        expect(input.integrationId).toBe(COPYQ_INTEGRATION_ID);
        return {
          targetRef: 'target-copyq-1',
          integrationId: input.integrationId,
          displayName: input.displayName,
          state: 'registered',
        };
      }),
      unregisterProvider: vi.fn(async () => ({ unregistered: true })),
      pollProvider: vi.fn(async () => {
        pollCount += 1;
        if (pollCount === 1) {
          return {
            calls: [
              {
                callId: 'call-1',
                targetRef: 'target-copyq-1',
                operation: CLIPS_LIST_TABS_OP,
                inputJson: '{}',
                callerAppId: 'io.nimi.caller',
                traceId: 'trace-1',
              },
              {
                callId: 'call-2',
                targetRef: 'target-copyq-1',
                operation: CLIPS_SEARCH_SAFE_OP,
                inputJson: JSON.stringify({ query: 'debounce' }),
                callerAppId: 'io.nimi.caller',
                traceId: 'trace-2',
              },
            ],
          };
        }
        controller.abort();
        return { calls: [] };
      }),
      completeProvider: vi.fn(async (input) => {
        completedCalls.push(input);
        return { completed: true };
      }),
    } as unknown as NimiAppIntegrationProvider;

    await serveCopyQClipsIntegrationScope(
      mockProvider,
      { readVaultState: () => vault },
      controller.signal,
    );

    expect(mockProvider.registerProvider).toHaveBeenCalledTimes(1);
    expect(completedCalls).toHaveLength(2);
    expect(completedCalls[0].errorCode).toBe('');
    expect(JSON.parse(completedCalls[0].resultJson).totalClips).toBe(vault.clips.length);
    expect(completedCalls[1].errorCode).toBe('');
    expect(JSON.parse(completedCalls[1].resultJson).totalMatches).toBe(1);
    expect(mockProvider.unregisterProvider).toHaveBeenCalledWith({
      targetRef: 'target-copyq-1',
    });
  });
});
