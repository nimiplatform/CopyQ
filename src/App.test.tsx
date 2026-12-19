import { render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { NimiLocalAppTextTurnEvent } from '@nimiplatform/sdk/app';
import { App } from './App';
import { createSeedVaultState } from './core/seed';
import { COPYQ_STORAGE_KEY } from './core/storage';
import type { NimiAppScope, NimiRequireRuntimeResult } from './nimi/runtime';

function makeStream(events: readonly NimiLocalAppTextTurnEvent[]) {
  return {
    cancel: vi.fn(async () => undefined),
    [Symbol.asyncIterator]() {
      let i = 0;
      return {
        async next() {
          if (i < events.length) return { value: events[i++], done: false };
          return { value: undefined as never, done: true };
        },
      };
    },
  };
}

describe('CopyQ App UI & Interactions', () => {
  beforeEach(() => {
    window.localStorage.clear();
  });

  it('boots offline with zero startup auth prompts, renders clip count, RegExp search, and merge flow', async () => {
    const user = userEvent.setup();
    const requireSpy = vi.fn();
    const initialVault = createSeedVaultState(new Date('2026-01-15T10:00:00.000Z'));

    render(<App initialVault={initialVault} requireRuntimeFn={requireSpy} />);

    // Zero startup auth calls & zero AI drawer mounted on boot
    expect(requireSpy).not.toHaveBeenCalled();
    expect(screen.queryByTestId('cq-ai-drawer')).not.toBeInTheDocument();

    // Live clip counter matches seed count
    expect(screen.getByTestId('cq-clip-count')).toHaveTextContent(String(initialVault.clips.length));
    expect(screen.getByTestId('cq-nav-clips')).toBeInTheDocument();
    expect(screen.getByTestId('cq-nav-commands')).toBeInTheDocument();

    // RegExp filter mode: valid regex + invalid regex inline error
    await user.click(screen.getByTestId('cq-regex-toggle'));
    const searchInput = screen.getByTestId('cq-search-input');
    await user.type(searchInput, 'UTM|JSON');
    expect(screen.getByTestId('cq-clip-row-clip-tracked-url')).toBeInTheDocument();
    expect(screen.getByTestId('cq-clip-row-clip-compact-json')).toBeInTheDocument();

    await user.clear(searchInput);
    await user.type(searchInput, '[[invalid');
    expect(screen.getByTestId('cq-regex-error')).toBeInTheDocument();

    await user.clear(searchInput);

    // Select 2 clips and merge them -> clip count increments by 1
    const checkboxes = screen.getAllByRole('checkbox', { name: /for merge/i });
    await user.click(checkboxes[0]);
    await user.click(checkboxes[1]);
    await user.click(screen.getByTestId('cq-merge-btn'));

    expect(screen.getByTestId('cq-clip-count')).toHaveTextContent(
      String(initialVault.clips.length + 1),
    );
    expect(window.localStorage.getItem(COPYQ_STORAGE_KEY)).toBeTruthy();
  });

  it('switches to Commands & Privacy view, previews live diff, and saves transformed clip', async () => {
    const user = userEvent.setup();
    const initialVault = createSeedVaultState(new Date('2026-01-15T10:00:00.000Z'));

    render(<App initialVault={initialVault} />);

    await user.click(screen.getByTestId('cq-nav-commands'));
    expect(screen.getByTestId('cq-diff-preview')).toBeInTheDocument();

    // Choose the synthetic secret clip and apply built-in Redact Secrets & PII as a new clip
    const clipSelect = screen.getByTestId('cq-cmd-clip-select');
    await user.selectOptions(clipSelect, 'clip-secret-sample');

    expect(screen.getByTestId('cq-diff-preview').textContent).toContain('[REDACTED_API_KEY]');
    await user.click(screen.getByTestId('cq-cmd-save-new-btn'));

    expect(screen.getByTestId('cq-clip-count')).toHaveTextContent(
      String(initialVault.clips.length + 1),
    );
  });

  it('opens on-demand Local Assistant drawer, shows error on failure, and saves refined clip to vault', async () => {
    const user = userEvent.setup();
    const initialVault = createSeedVaultState(new Date('2026-01-15T10:00:00.000Z'));

    let shouldFail = true;
    const mockRequireRuntime = vi.fn(async (): Promise<NimiRequireRuntimeResult> => {
      const scope = {
        signal: new AbortController().signal,
        client: {
          ai: {
            text: {
              streamTurn: vi.fn(async () => {
                if (shouldFail) {
                  return makeStream([
                    {
                      type: 'failed',
                      sequence: '1',
                      traceId: 'trace-err',
                      reasonCode: 'LOCAL_MODEL_BUSY',
                      actionHint: 'Retry shortly',
                    },
                  ]);
                }
                return makeStream([
                  {
                    type: 'delta',
                    sequence: '1',
                    traceId: 'trace-ok',
                    itemIndex: 0,
                    text: JSON.stringify({
                      title: 'Refined CopyQ CLI Template',
                      mime: 'text/markdown',
                      tags: ['copyq', 'template'],
                      content: '## CopyQ CLI\n- `copyq read 0`',
                      note: 'Cleaned locally on device.',
                    }),
                  },
                  {
                    type: 'completed',
                    sequence: '2',
                    traceId: 'trace-ok',
                    finishReason: 'stop',
                  },
                ]);
              }),
            },
          },
        },
      } as unknown as NimiAppScope;
      return { ok: true, scope };
    });

    render(<App initialVault={initialVault} requireRuntimeFn={mockRequireRuntime} />);

    // Open drawer on demand
    await user.click(screen.getByTestId('cq-open-ai-btn'));
    const drawer = screen.getByTestId('cq-ai-drawer');
    expect(drawer).toBeInTheDocument();
    expect(drawer.querySelector('nimi-model-pill')?.getAttribute('slot-id')).toBe(
      'local_clip_assistant',
    );

    // Populate via sample chip and trigger failure path first
    await user.click(screen.getByTestId('cq-ai-sample-btn'));
    expect((screen.getByTestId('cq-ai-input') as HTMLTextAreaElement).value.length).toBeGreaterThan(
      10,
    );

    await user.click(screen.getByTestId('cq-ai-generate-btn'));
    await waitFor(() => {
      expect(screen.getByTestId('cq-ai-error')).toHaveTextContent('LOCAL_MODEL_BUSY');
    });

    // Trigger success path and save refined clip back into vault
    shouldFail = false;
    await user.click(screen.getByTestId('cq-ai-generate-btn'));
    await waitFor(() => {
      expect(screen.getByTestId('cq-ai-save-btn')).toBeInTheDocument();
    });

    await user.click(screen.getByTestId('cq-ai-save-btn'));
    expect(screen.getByTestId('cq-clip-count')).toHaveTextContent(
      String(initialVault.clips.length + 1),
    );
  });
});
