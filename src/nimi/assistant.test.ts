import { describe, expect, it, vi } from 'vitest';
import type { NimiLocalAppTextTurnEvent, NimiLocalAppTextTurnInput } from '@nimiplatform/sdk/app';
import { createSeedVaultState } from '@/core/seed';
import {
  ASSISTANT_MAX_TOKENS,
  buildClipAssistantMessages,
  LOCAL_CLIP_ASSISTANT_SLOT_ID,
  parseAssistantSnippetResponse,
  runLocalClipAssistant,
} from './assistant';
import {
  attachPassiveNimiLifecycle,
  NIMI_CONNECTION_REQUIRED_REASON_CODE,
  registerActiveNimiOperation,
  type NimiAppScope,
  type NimiRequireRuntimeResult,
  type NimiShellElement,
} from './runtime';

function makeMockStream(events: readonly NimiLocalAppTextTurnEvent[]) {
  const cancel = vi.fn(async () => undefined);
  const iterable: AsyncIterable<NimiLocalAppTextTurnEvent> & { cancel: () => Promise<void> } = {
    cancel,
    [Symbol.asyncIterator]() {
      let idx = 0;
      return {
        async next() {
          if (idx < events.length) {
            return { value: events[idx++], done: false };
          }
          return { value: undefined as never, done: true };
        },
      };
    },
  };
  return iterable;
}

describe('On-Device Local Clipboard Assistant', () => {
  const vault = createSeedVaultState();
  const secretClip = vault.clips.find((c) => c.id === 'clip-secret-sample')!;

  it('strictly redacts secrets & PII from clip and prompt before building AI messages', () => {
    const fakeSecretInPrompt = 'Please clean API key sk-' + 'promptsecret1234567890ab for me';
    const built = buildClipAssistantMessages({
      prompt: fakeSecretInPrompt,
      clip: secretClip,
    });

    const combined = built.messages.map((m) => m.text).join('\n');
    expect(built.totalRedactions).toBeGreaterThanOrEqual(5);
    expect(combined).not.toContain('sk-copyqdemo1234567890abcd');
    expect(combined).not.toContain('demo_local_pass_8841');
    expect(combined).not.toContain('dev-demo@example.test');
    expect(combined).not.toContain('promptsecret1234567890ab');
    expect(combined).toContain('[REDACTED_API_KEY]');
    expect(combined).toContain('[REDACTED_EMAIL]');
  });

  it('resiliently parses JSON, fenced JSON, fenced code, and plain text outputs', () => {
    const fencedJson = [
      'Sure! Here is your refined snippet:',
      '```json',
      JSON.stringify({
        title: 'Clean Staging Env Template',
        mime: 'text/plain',
        tags: ['env', 'template'],
        content: 'SERVICE_URL=http://127.0.0.1:$PORT\nAPI_KEY=[REDACTED_API_KEY]',
        note: 'Removed raw secrets and parameterized port.',
      }),
      '```',
    ].join('\n');

    const parsedJson = parseAssistantSnippetResponse(fencedJson);
    expect(parsedJson).not.toBeNull();
    expect(parsedJson!.title).toBe('Clean Staging Env Template');
    expect(parsedJson!.tags).toContain('local-ai');
    expect(parsedJson!.content).toContain('[REDACTED_API_KEY]');

    const fencedTs = '```ts\nexport interface ClipMeta { id: string }\n```';
    const parsedTs = parseAssistantSnippetResponse(fencedTs);
    expect(parsedTs?.mime).toBe('code/ts');
    expect(parsedTs?.content).toBe('export interface ClipMeta { id: string }');

    const plainMd = '# Quick Release Checklist\n- [ ] Run vitest\n- [ ] Pack bundle';
    const parsedMd = parseAssistantSnippetResponse(plainMd);
    expect(parsedMd?.title).toBe('Quick Release Checklist');
    expect(parsedMd?.mime).toBe('text/markdown');

    expect(parseAssistantSnippetResponse('   ')).toBeNull();
  });

  it('gates with requireNimiRuntime (local_only slot), streams output, and never fakes success', async () => {
    let capturedInput: NimiLocalAppTextTurnInput | null = null;
    const requireFn = vi.fn(async (opts): Promise<NimiRequireRuntimeResult> => {
      expect(opts?.slotId).toBe(LOCAL_CLIP_ASSISTANT_SLOT_ID);
      expect(opts && 'action' in opts).toBe(false);

      const controller = new AbortController();
      const scope = {
        signal: controller.signal,
        client: {
          ai: {
            text: {
              streamTurn: vi.fn(async (input: NimiLocalAppTextTurnInput) => {
                capturedInput = input;
                return makeMockStream([
                  {
                    type: 'delta',
                    sequence: '1',
                    traceId: 't1',
                    itemIndex: 0,
                    text: '{"title":"Sanitized Env","mime":"text/plain","tags":["env"],"content":"API_KEY=[REDACTED_API_KEY]","note":"Safe"}',
                  },
                  {
                    type: 'completed',
                    sequence: '2',
                    traceId: 't1',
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

    const outcome = await runLocalClipAssistant({
      prompt: 'Turn into a safe template',
      clip: secretClip,
      requireRuntimeFn: requireFn,
    });

    expect(outcome.status).toBe('completed');
    if (outcome.status === 'completed') {
      expect(outcome.draft.title).toBe('Sanitized Env');
      expect(outcome.redactionCount).toBeGreaterThanOrEqual(4);
    }
    expect(capturedInput!.routePolicy).toBe('local-only');
    expect(capturedInput!.maxTokens).toBe(ASSISTANT_MAX_TOKENS);
    expect(capturedInput!.selection?.slotId).toBe(LOCAL_CLIP_ASSISTANT_SLOT_ID);
  });

  it('returns connection-required when runtime is disconnected and failed on stream failure', async () => {
    const blockedRes = await runLocalClipAssistant({
      prompt: 'Summarize',
      requireRuntimeFn: async () => ({
        ok: false,
        reasonCode: NIMI_CONNECTION_REQUIRED_REASON_CODE,
        reason: 'disconnected',
        prompted: true,
        slotId: LOCAL_CLIP_ASSISTANT_SLOT_ID,
      }),
    });
    expect(blockedRes.status).toBe('connection-required');

    const failedRes = await runLocalClipAssistant({
      prompt: 'Summarize',
      requireRuntimeFn: async () =>
        ({
          ok: true,
          scope: {
            signal: new AbortController().signal,
            client: {
              ai: {
                text: {
                  streamTurn: async () =>
                    makeMockStream([
                      {
                        type: 'failed',
                        sequence: '1',
                        traceId: 't2',
                        reasonCode: 'LOCAL_MODEL_NOT_LOADED',
                        actionHint: 'Load a local text model',
                      },
                    ]),
                },
              },
            },
          },
        }) as unknown as NimiRequireRuntimeResult,
    });
    expect(failedRes.status).toBe('failed');
    if (failedRes.status === 'failed') {
      expect(failedRes.message).toContain('LOCAL_MODEL_NOT_LOADED');
    }
  });

  it('aborts in-flight work while retaining local state on transient scope disconnect', () => {
    const target = new EventTarget() as unknown as NimiShellElement;
    const cancelSpy = vi.fn();
    const onTransientDisconnect = vi.fn();
    const onAccountSessionCleared = vi.fn();

    const unregister = registerActiveNimiOperation(cancelSpy);
    const detach = attachPassiveNimiLifecycle({
      shell: target,
      onTransientDisconnect,
      onAccountSessionCleared,
    });

    target.dispatchEvent(
      new CustomEvent('nimi:scope-change', {
        detail: { scope: null, retained: true, reason: 'disconnected' },
      }),
    );

    expect(cancelSpy).toHaveBeenCalledTimes(1);
    expect(onTransientDisconnect).toHaveBeenCalledTimes(1);
    expect(onAccountSessionCleared).not.toHaveBeenCalled();

    unregister();
    detach();
  });
});
