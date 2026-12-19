import type {
  NimiLocalAppTextMessage,
  NimiLocalAppTextTurnEvent,
  NimiLocalAppTextTurnInput,
} from '@nimiplatform/sdk/app';
import {
  assertNoRawSecretsInText,
  deriveClipTitle,
  detectClipMime,
  redactText,
} from '@/core/redactor';
import type { ClipItem, ClipMimeType, RedactionResult } from '@/core/types';
import {
  isNimiConnectionRequiredResult,
  registerActiveNimiOperation,
  requireNimiRuntime,
  type NimiRequireRuntimeBlockedResult,
  type RequireRuntimeFn,
} from './runtime';

export const LOCAL_CLIP_ASSISTANT_SLOT_ID = 'local_clip_assistant';
export const ASSISTANT_MAX_TOKENS = 1200;

export interface RefinedClipDraft {
  readonly title: string;
  readonly content: string;
  readonly mime: ClipMimeType;
  readonly tags: readonly string[];
  readonly note: string;
}

export type ClipAssistantOutcome =
  | {
      readonly status: 'completed';
      readonly rawText: string;
      readonly draft: RefinedClipDraft;
      readonly redactionCount: number;
    }
  | { readonly status: 'cancelled'; readonly partialText: string }
  | {
      readonly status: 'connection-required';
      readonly blocked: NimiRequireRuntimeBlockedResult;
    }
  | {
      readonly status: 'failed';
      readonly message: string;
      readonly partialText: string;
    };

const ALLOWED_MIMES = new Set<ClipMimeType>([
  'text/plain',
  'code/ts',
  'text/markdown',
  'application/json',
  'redacted/secret',
]);

/**
 * Builds a compact, on-device-model-friendly prompt where ALL secrets and PII
 * in both the active clip and user instruction are deterministically redacted
 * and verified fail-closed before dispatch.
 */
export function buildClipAssistantMessages(options: {
  readonly prompt: string;
  readonly clip?: ClipItem | null;
}): {
  readonly messages: readonly NimiLocalAppTextMessage[];
  readonly clipRedaction: RedactionResult | null;
  readonly promptRedaction: RedactionResult;
  readonly totalRedactions: number;
  readonly previewPayload: string;
} {
  const promptRedaction = redactText(options.prompt.trim().slice(0, 1200));
  const clipRedaction = options.clip
    ? redactText(options.clip.content.slice(0, 3200))
    : null;
  const clipTitleRedacted = options.clip ? redactText(options.clip.title) : null;

  const totalRedactions =
    promptRedaction.findings.length +
    (clipRedaction?.findings.length ?? 0) +
    (clipTitleRedacted?.findings.length ?? 0);

  const systemText = [
    'You are the CopyQ On-Device Clipboard Assistant running strictly locally.',
    'Secrets and PII have been auto-redacted into [REDACTED_*] placeholders. Keep all placeholders intact; never invent credentials.',
    'Return ONLY a compact JSON object with keys: {"title":"short title","mime":"text/plain|code/ts|text/markdown|application/json","tags":["tag1","tag2"],"content":"refined snippet text","note":"1-line summary"}.',
    'Keep output concise, practical, and directly pasteable.',
  ].join('\n');

  const userParts: string[] = [];
  if (options.clip && clipRedaction && clipTitleRedacted) {
    userParts.push(
      `Selected Clip Title: ${clipTitleRedacted.redacted}`,
      `Format: ${options.clip.mime}`,
      'Redacted Clip Content:',
      clipRedaction.redacted,
      '',
    );
  }
  userParts.push(`Task: ${promptRedaction.redacted || 'Clean and format this snippet for reuse.'}`);

  const userText = userParts.join('\n');

  // Defense-in-depth fail-closed redaction verification
  assertNoRawSecretsInText(`${systemText}\n${userText}`);

  return {
    messages: [
      { role: 'system', text: systemText },
      { role: 'user', text: userText },
    ],
    clipRedaction,
    promptRedaction,
    totalRedactions,
    previewPayload: userText,
  };
}

function normalizeTags(raw: unknown): string[] {
  if (!Array.isArray(raw)) return ['local-ai'];
  const cleaned = raw
    .filter((item): item is string => typeof item === 'string' && item.trim().length > 0)
    .map((item) => item.trim().toLowerCase().replace(/^#/, '').slice(0, 24));
  const merged = [...new Set([...cleaned, 'local-ai'])];
  return merged.slice(0, 6);
}

function tryExtractJsonObject(raw: string): Record<string, unknown> | null {
  const trimmed = raw.trim();
  if (!trimmed) return null;

  const candidates: string[] = [trimmed];

  // Extract from fenced ```json ... ``` or ``` ... ``` block
  const fenceMatch = trimmed.match(/```(?:json)?\s*\r?\n([\s\S]*?)```/i);
  if (fenceMatch && fenceMatch[1]) {
    candidates.unshift(fenceMatch[1].trim());
  }

  // Extract outermost {...} object if wrapped with conversational text
  const firstBrace = trimmed.indexOf('{');
  const lastBrace = trimmed.lastIndexOf('}');
  if (firstBrace >= 0 && lastBrace > firstBrace) {
    candidates.push(trimmed.slice(firstBrace, lastBrace + 1));
  }

  for (const candidate of candidates) {
    try {
      const parsed = JSON.parse(candidate);
      if (parsed && typeof parsed === 'object' && !Array.isArray(parsed)) {
        return parsed as Record<string, unknown>;
      }
    } catch {
      // Try next extraction heuristic
    }
  }
  return null;
}

/**
 * Resiliently parses JSON or plain/Markdown responses from small on-device models
 * into a structured, vault-saveable `RefinedClipDraft`. Returns `null` for empty text.
 */
export function parseAssistantSnippetResponse(
  rawText: string,
  fallbackTitle = 'Refined Snippet',
): RefinedClipDraft | null {
  const trimmed = rawText.trim();
  if (!trimmed) return null;

  const jsonObj = tryExtractJsonObject(trimmed);
  if (jsonObj && typeof jsonObj.content === 'string' && jsonObj.content.trim()) {
    const content = jsonObj.content.trim();
    const rawMime = typeof jsonObj.mime === 'string' ? (jsonObj.mime.trim() as ClipMimeType) : undefined;
    const mime =
      rawMime && ALLOWED_MIMES.has(rawMime) ? rawMime : detectClipMime(content);
    const title =
      typeof jsonObj.title === 'string' && jsonObj.title.trim()
        ? jsonObj.title.trim().slice(0, 80)
        : deriveClipTitle(content, fallbackTitle);
    const note =
      typeof jsonObj.note === 'string' && jsonObj.note.trim()
        ? jsonObj.note.trim().slice(0, 180)
        : 'Generated locally by On-Device Clipboard Assistant.';

    return {
      title,
      content,
      mime,
      tags: normalizeTags(jsonObj.tags),
      note,
    };
  }

  // Fallback for plain text / Markdown output from small local models
  const singleFence = trimmed.match(/^```([a-zA-Z0-9_-]*)\r?\n([\s\S]*?)```$/);
  if (singleFence) {
    const lang = (singleFence[1] ?? '').toLowerCase();
    const inner = (singleFence[2] ?? '').trim();
    if (!inner) return null;
    let mime: ClipMimeType = detectClipMime(inner);
    if (lang === 'ts' || lang === 'tsx' || lang === 'typescript' || lang === 'js') {
      mime = 'code/ts';
    } else if (lang === 'json') {
      mime = 'application/json';
    } else if (lang === 'md' || lang === 'markdown') {
      mime = 'text/markdown';
    }
    return {
      title: deriveClipTitle(inner, fallbackTitle),
      content: inner,
      mime,
      tags: ['local-ai', 'refined'],
      note: 'Generated locally by On-Device Clipboard Assistant.',
    };
  }

  const headingMatch = trimmed.match(/^#{1,3}\s+(.+)$/m);
  const title = headingMatch?.[1]?.trim()
    ? headingMatch[1].trim().slice(0, 80)
    : deriveClipTitle(trimmed, fallbackTitle);

  return {
    title,
    content: trimmed,
    mime: detectClipMime(trimmed),
    tags: ['local-ai', 'refined'],
    note: 'Generated locally by On-Device Clipboard Assistant.',
  };
}

/**
 * Invokes the strictly local-only `local_clip_assistant` AI slot on demand.
 */
export async function runLocalClipAssistant(options: {
  readonly prompt: string;
  readonly clip?: ClipItem | null;
  readonly signal?: AbortSignal;
  readonly onDelta?: (delta: string, accumulated: string) => void;
  readonly requireRuntimeFn?: RequireRuntimeFn;
}): Promise<ClipAssistantOutcome> {
  const cleanPrompt = options.prompt.trim();
  if (!cleanPrompt) {
    return {
      status: 'failed',
      message: 'Enter a prompt or pick a sample chip before generating.',
      partialText: '',
    };
  }

  let built: ReturnType<typeof buildClipAssistantMessages>;
  try {
    built = buildClipAssistantMessages({
      prompt: cleanPrompt,
      clip: options.clip,
    });
  } catch (error) {
    return {
      status: 'failed',
      message: error instanceof Error ? error.message : String(error),
      partialText: '',
    };
  }

  const requireFn = options.requireRuntimeFn ?? requireNimiRuntime;
  const runtime = await requireFn({
    feature: 'On-Device Clipboard Assistant',
    slotId: LOCAL_CLIP_ASSISTANT_SLOT_ID,
    ...(options.signal ? { signal: options.signal } : {}),
  });

  if (isNimiConnectionRequiredResult(runtime) || !runtime.ok) {
    return { status: 'connection-required', blocked: runtime };
  }

  const { scope } = runtime;
  if (scope.signal.aborted || options.signal?.aborted) {
    return { status: 'cancelled', partialText: '' };
  }

  let cancelled = false;
  let cancelStreamFn: (() => Promise<void>) | null = null;
  const triggerCancel = () => {
    if (cancelled) return;
    cancelled = true;
    void cancelStreamFn?.().catch(() => undefined);
  };

  const unregister = registerActiveNimiOperation(triggerCancel);
  options.signal?.addEventListener('abort', triggerCancel, { once: true });
  scope.signal.addEventListener('abort', triggerCancel, { once: true });

  let accumulated = '';
  try {
    const turnInput: NimiLocalAppTextTurnInput = {
      selection: { slotId: LOCAL_CLIP_ASSISTANT_SLOT_ID },
      routePolicy: 'local-only',
      messages: [...built.messages],
      maxTokens: ASSISTANT_MAX_TOKENS,
      temperature: 0.3,
    };

    const stream = await scope.client.ai.text.streamTurn(turnInput);
    cancelStreamFn = () => stream.cancel();

    if (cancelled || scope.signal.aborted || options.signal?.aborted) {
      await stream.cancel().catch(() => undefined);
      return { status: 'cancelled', partialText: accumulated };
    }

    for await (const event of stream as AsyncIterable<NimiLocalAppTextTurnEvent>) {
      if (cancelled || scope.signal.aborted || options.signal?.aborted) {
        await stream.cancel().catch(() => undefined);
        return { status: 'cancelled', partialText: accumulated };
      }

      if (event.type === 'delta' && event.text) {
        accumulated += event.text;
        options.onDelta?.(event.text, accumulated);
      } else if (event.type === 'failed') {
        const hint = event.actionHint ? ` (${event.actionHint})` : '';
        return {
          status: 'failed',
          message: `${event.reasonCode || 'Local AI generation failed'}${hint}`,
          partialText: accumulated,
        };
      } else if (event.type === 'completed') {
        const draft = parseAssistantSnippetResponse(
          accumulated,
          options.clip ? `${options.clip.title} (Refined)` : 'Refined Snippet',
        );
        if (!draft) {
          return {
            status: 'failed',
            message: 'On-device model returned an empty response. Please try again.',
            partialText: '',
          };
        }
        return {
          status: 'completed',
          rawText: accumulated.trim(),
          draft,
          redactionCount: built.totalRedactions,
        };
      }
    }

    if (cancelled) {
      return { status: 'cancelled', partialText: accumulated };
    }
    const draft = parseAssistantSnippetResponse(
      accumulated,
      options.clip ? `${options.clip.title} (Refined)` : 'Refined Snippet',
    );
    if (!draft) {
      return {
        status: 'failed',
        message: 'On-device model finished without returning snippet content.',
        partialText: '',
      };
    }
    return {
      status: 'completed',
      rawText: accumulated.trim(),
      draft,
      redactionCount: built.totalRedactions,
    };
  } catch (error) {
    if (cancelled || scope.signal.aborted || options.signal?.aborted) {
      return { status: 'cancelled', partialText: accumulated };
    }
    return {
      status: 'failed',
      message: error instanceof Error ? error.message : String(error),
      partialText: accumulated,
    };
  } finally {
    unregister();
    options.signal?.removeEventListener('abort', triggerCancel);
    scope.signal.removeEventListener('abort', triggerCancel);
  }
}
