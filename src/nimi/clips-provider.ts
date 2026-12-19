import {
  getNimiShell,
  requireNimiRuntime,
  waitForNimiShell,
  type NimiAppScope,
  type NimiRequireRuntimeResult,
  type NimiShellElement,
} from '@nimiplatform/app-shell';
import type {
  NimiAppIntegrationProvider,
  NimiIntegrationProviderOperation,
} from '@nimiplatform/sdk/app';
import { assertNoRawSecretsInText, redactText } from '@/core/redactor';
import { filterClips } from '@/core/search';
import { loadVaultState } from '@/core/storage';
import { PINNED_TAB_ID, type CopyQVaultState } from '@/core/types';

export const COPYQ_INTEGRATION_ID = 'io.github.nimiplatform.copyq.clips.v1';
export const COPYQ_INTEGRATION_DISPLAY_NAME = 'CopyQ · Safe Clipboard History & Tabs';
export const CLIPS_SEARCH_SAFE_OP = 'clips.search_safe';
export const CLIPS_LIST_TABS_OP = 'clips.list_tabs';

export interface SafeClipMatch {
  readonly id: string;
  readonly tabId: string;
  readonly tabName: string;
  readonly title: string;
  readonly safeExcerpt: string;
  readonly mime: string;
  readonly tags: readonly string[];
  readonly pinned: boolean;
  readonly redactedCount: number;
  readonly updatedAt: string;
}

export interface ClipsSearchSafeOutput {
  readonly query: string;
  readonly regex: boolean;
  readonly totalMatches: number;
  readonly excludedSecretCount: number;
  readonly clips: readonly SafeClipMatch[];
}

export interface ClipsListTabsOutput {
  readonly totalClips: number;
  readonly pinnedCount: number;
  readonly tabs: readonly {
    readonly id: string;
    readonly name: string;
    readonly clipCount: number;
    readonly isSmartTab: boolean;
  }[];
}

const CLIPS_SEARCH_SAFE_INPUT_SCHEMA = JSON.stringify({
  type: 'object',
  additionalProperties: false,
  properties: {
    query: { type: 'string' },
    regex: { type: 'boolean' },
    tabId: { type: 'string' },
    limit: { type: 'integer', minimum: 1, maximum: 50 },
  },
});

const CLIPS_SEARCH_SAFE_OUTPUT_SCHEMA = JSON.stringify({
  type: 'object',
  additionalProperties: false,
  properties: {
    query: { type: 'string' },
    regex: { type: 'boolean' },
    totalMatches: { type: 'integer' },
    excludedSecretCount: { type: 'integer' },
    clips: {
      type: 'array',
      items: {
        type: 'object',
        additionalProperties: false,
        properties: {
          id: { type: 'string' },
          tabId: { type: 'string' },
          tabName: { type: 'string' },
          title: { type: 'string' },
          safeExcerpt: { type: 'string' },
          mime: { type: 'string' },
          tags: { type: 'array', items: { type: 'string' } },
          pinned: { type: 'boolean' },
          redactedCount: { type: 'integer' },
          updatedAt: { type: 'string' },
        },
        required: [
          'id',
          'tabId',
          'tabName',
          'title',
          'safeExcerpt',
          'mime',
          'tags',
          'pinned',
          'redactedCount',
          'updatedAt',
        ],
      },
    },
  },
  required: ['query', 'regex', 'totalMatches', 'excludedSecretCount', 'clips'],
});

const CLIPS_LIST_TABS_INPUT_SCHEMA = JSON.stringify({
  type: 'object',
  additionalProperties: false,
  properties: {},
});

const CLIPS_LIST_TABS_OUTPUT_SCHEMA = JSON.stringify({
  type: 'object',
  additionalProperties: false,
  properties: {
    totalClips: { type: 'integer' },
    pinnedCount: { type: 'integer' },
    tabs: {
      type: 'array',
      items: {
        type: 'object',
        additionalProperties: false,
        properties: {
          id: { type: 'string' },
          name: { type: 'string' },
          clipCount: { type: 'integer' },
          isSmartTab: { type: 'boolean' },
        },
        required: ['id', 'name', 'clipCount', 'isSmartTab'],
      },
    },
  },
  required: ['totalClips', 'pinnedCount', 'tabs'],
});

export const COPYQ_INTEGRATION_OPERATIONS: readonly NimiIntegrationProviderOperation[] =
  Object.freeze([
    {
      name: CLIPS_SEARCH_SAFE_OP,
      displayName: 'Search redacted non-secret clipboard clips',
      description:
        'Searches local CopyQ tabs using substring or RegExp matching and returns strictly redacted, non-secret excerpts. Secret-bearing items (API keys, JWTs, passwords, private keys, or redacted/secret MIME) are excluded.',
      inputSchemaJson: CLIPS_SEARCH_SAFE_INPUT_SCHEMA,
      outputSchemaJson: CLIPS_SEARCH_SAFE_OUTPUT_SCHEMA,
      effect: 'read',
      supportsCancel: false,
      retryPolicy: 'none',
    },
    {
      name: CLIPS_LIST_TABS_OP,
      displayName: 'List clipboard tabs and counts',
      description:
        'Returns CopyQ clipboard tabs, per-tab item counts, and pinned summary without exposing clip contents.',
      inputSchemaJson: CLIPS_LIST_TABS_INPUT_SCHEMA,
      outputSchemaJson: CLIPS_LIST_TABS_OUTPUT_SCHEMA,
      effect: 'read',
      supportsCancel: false,
      retryPolicy: 'none',
    },
  ]);

export interface CopyQVaultStateReader {
  readonly readVaultState: () => CopyQVaultState;
}

/**
 * Searches clips and returns ONLY non-secret, PII-redacted excerpts.
 * Clips containing high-risk secrets or tagged `redacted/secret` are excluded.
 */
export function selectSafeClipSearch(
  state: CopyQVaultState,
  params: {
    readonly query?: string;
    readonly regex?: boolean;
    readonly tabId?: string;
    readonly limit?: number;
  } = {},
): ClipsSearchSafeOutput {
  const query = typeof params.query === 'string' ? params.query : '';
  const regexMode = Boolean(params.regex);
  const tabId = typeof params.tabId === 'string' && params.tabId.trim() ? params.tabId.trim() : 'all';
  const limit =
    typeof params.limit === 'number' && Number.isFinite(params.limit)
      ? Math.max(1, Math.min(50, Math.floor(params.limit)))
      : 20;

  const filtered = filterClips(state.clips, {
    tabId,
    query,
    regexMode,
  });

  if (filtered.regexError) {
    throw new Error('COPYQ_INVALID_REGEX');
  }

  const tabNameById = new Map(state.tabs.map((t) => [t.id, t.name]));
  const safeMatches: SafeClipMatch[] = [];
  let excludedSecretCount = 0;

  for (const clip of filtered.clips) {
    const contentScan = redactText(clip.content);
    const titleScan = redactText(clip.title);

    // Strictly exclude secret-bearing clips from cross-app search results
    if (
      clip.mime === 'redacted/secret' ||
      contentScan.hasHighRiskSecrets ||
      titleScan.hasHighRiskSecrets
    ) {
      excludedSecretCount += 1;
      continue;
    }

    const safeExcerpt =
      contentScan.redacted.length > 240
        ? `${contentScan.redacted.slice(0, 237)}…`
        : contentScan.redacted;
    const safeTitle = titleScan.redacted;

    // Fail-closed verification that zero raw secrets or PII remain
    assertNoRawSecretsInText(`${safeTitle}\n${safeExcerpt}`);

    safeMatches.push({
      id: clip.id,
      tabId: clip.tabId,
      tabName: tabNameById.get(clip.tabId) ?? clip.tabId,
      title: safeTitle,
      safeExcerpt,
      mime: clip.mime,
      tags: [...clip.tags],
      pinned: clip.pinned,
      redactedCount: contentScan.findings.length + titleScan.findings.length,
      updatedAt: clip.updatedAt,
    });
  }

  return {
    query,
    regex: regexMode,
    totalMatches: safeMatches.length,
    excludedSecretCount,
    clips: safeMatches.slice(0, limit),
  };
}

export function selectTabsSummary(state: CopyQVaultState): ClipsListTabsOutput {
  const counts = new Map<string, number>();
  let pinnedCount = 0;
  for (const tab of state.tabs) {
    counts.set(tab.id, 0);
  }
  for (const clip of state.clips) {
    counts.set(clip.tabId, (counts.get(clip.tabId) ?? 0) + 1);
    if (clip.pinned) pinnedCount += 1;
  }

  return {
    totalClips: state.clips.length,
    pinnedCount,
    tabs: [
      ...state.tabs.map((tab) => ({
        id: tab.id,
        name: tab.name,
        clipCount: counts.get(tab.id) ?? 0,
        isSmartTab: false,
      })),
      {
        id: PINNED_TAB_ID,
        name: 'Pinned',
        clipCount: pinnedCount,
        isSmartTab: true,
      },
    ],
  };
}

export function dispatchCopyQIntegrationOperation(
  reader: CopyQVaultStateReader,
  operation: string,
  inputJson: string,
): ClipsSearchSafeOutput | ClipsListTabsOutput {
  let parsedInput: Record<string, unknown> = {};
  if (inputJson && inputJson.trim()) {
    let parsed: unknown;
    try {
      parsed = JSON.parse(inputJson);
    } catch {
      throw new Error('COPYQ_INVALID_INPUT');
    }
    if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
      throw new Error('COPYQ_INVALID_INPUT');
    }
    parsedInput = parsed as Record<string, unknown>;
  }

  if (operation === CLIPS_SEARCH_SAFE_OP) {
    return selectSafeClipSearch(reader.readVaultState(), {
      query: typeof parsedInput.query === 'string' ? parsedInput.query : undefined,
      regex: typeof parsedInput.regex === 'boolean' ? parsedInput.regex : undefined,
      tabId: typeof parsedInput.tabId === 'string' ? parsedInput.tabId : undefined,
      limit: typeof parsedInput.limit === 'number' ? parsedInput.limit : undefined,
    });
  }

  if (operation === CLIPS_LIST_TABS_OP) {
    return selectTabsSummary(reader.readVaultState());
  }

  throw new Error('COPYQ_UNSUPPORTED_OPERATION');
}

/**
 * Resolves the integration provider directly from `scope.client.integration`
 * without importing runtime code from `@nimiplatform/sdk`.
 */
export function resolveCopyQIntegrationProvider(
  scope: NimiAppScope,
): NimiAppIntegrationProvider | null {
  const candidate = (
    scope.client as { integration?: Partial<NimiAppIntegrationProvider> }
  ).integration;
  if (
    candidate &&
    typeof candidate.registerProvider === 'function' &&
    typeof candidate.unregisterProvider === 'function' &&
    typeof candidate.pollProvider === 'function' &&
    typeof candidate.completeProvider === 'function'
  ) {
    return candidate as NimiAppIntegrationProvider;
  }
  return null;
}

/**
 * On-demand runtime check helper for integration setup, intentionally omitting `action`.
 */
export async function requireCopyQIntegrationRuntime(
  options: {
    readonly silent?: boolean;
    readonly signal?: AbortSignal;
  } = {},
): Promise<NimiRequireRuntimeResult> {
  return requireNimiRuntime({
    feature: 'CopyQ Safe Clipboard Integration',
    ...(options.silent !== undefined ? { silent: options.silent } : {}),
    ...(options.signal ? { signal: options.signal } : {}),
  });
}

export async function serveCopyQClipsIntegrationScope(
  provider: NimiAppIntegrationProvider,
  reader: CopyQVaultStateReader,
  signal: AbortSignal,
): Promise<void> {
  const target = await provider.registerProvider({
    integrationId: COPYQ_INTEGRATION_ID,
    displayName: COPYQ_INTEGRATION_DISPLAY_NAME,
    skill:
      'Search redacted non-secret CopyQ clipboard history clips and list clipboard tabs without exposing raw credentials or PII.',
    operations: [...COPYQ_INTEGRATION_OPERATIONS],
  });

  try {
    while (!signal.aborted) {
      let batch;
      try {
        batch = await provider.pollProvider({ waitMs: 25_000 });
      } catch {
        if (signal.aborted) break;
        await new Promise((resolve) => setTimeout(resolve, 1500));
        continue;
      }

      for (const call of batch.calls) {
        if (signal.aborted) return;
        let resultJson = '';
        let errorCode = '';
        try {
          if (call.targetRef !== target.targetRef) {
            throw new Error('COPYQ_TARGET_MISMATCH');
          }
          const payload = dispatchCopyQIntegrationOperation(
            reader,
            call.operation,
            call.inputJson,
          );
          resultJson = JSON.stringify(payload);
        } catch (cause) {
          resultJson = '';
          errorCode =
            cause instanceof Error && /^COPYQ_[A-Z_]+$/u.test(cause.message)
              ? cause.message
              : 'COPYQ_OPERATION_FAILED';
        }

        if (!signal.aborted) {
          await provider
            .completeProvider({
              callId: call.callId,
              resultJson,
              errorCode,
            })
            .catch(() => undefined);
        }
      }
    }
  } finally {
    await provider
      .unregisterProvider({ targetRef: target.targetRef })
      .catch(() => undefined);
  }
}

/**
 * Passively attaches to `<nimi-shell>` and registers `io.github.nimiplatform.copyq.clips.v1`
 * whenever a connected Runtime scope provides `scope.client.integration`.
 */
export function attachCopyQClipsIntegrationProvider(
  options: {
    readonly shell?: NimiShellElement | null;
    readonly reader?: CopyQVaultStateReader;
  } = {},
): () => void {
  const reader: CopyQVaultStateReader = options.reader ?? {
    readVaultState: () => loadVaultState(),
  };

  let disposed = false;
  let activeController: AbortController | null = null;
  let activeScopeRef: NimiAppScope | null = null;
  let boundShell: NimiShellElement | null = null;

  const stopCurrent = (): void => {
    activeController?.abort();
    activeController = null;
    activeScopeRef = null;
  };

  const startForScope = (scope: NimiAppScope | null | undefined): void => {
    if (disposed) return;
    if (!scope || scope.signal.aborted) {
      stopCurrent();
      return;
    }
    if (activeScopeRef === scope) return;
    stopCurrent();

    const provider = resolveCopyQIntegrationProvider(scope);
    if (!provider) return;

    const controller = new AbortController();
    activeController = controller;
    activeScopeRef = scope;

    const onScopeAbort = () => controller.abort();
    scope.signal.addEventListener('abort', onScopeAbort, { once: true });

    void serveCopyQClipsIntegrationScope(provider, reader, controller.signal)
      .catch(() => {
        // Provider unavailable or integration.provide not active on this session.
      })
      .finally(() => {
        scope.signal.removeEventListener('abort', onScopeAbort);
        if (activeController === controller) {
          activeController = null;
          activeScopeRef = null;
        }
      });
  };

  const onScopeChange = (event: Event): void => {
    const detail = (event as CustomEvent<{ scope?: NimiAppScope | null }>).detail;
    startForScope(detail?.scope ?? null);
  };

  const onDisconnected = (): void => {
    stopCurrent();
  };

  const onRevoked = (): void => {
    stopCurrent();
  };

  const bind = (shell: NimiShellElement): void => {
    if (disposed || boundShell === shell) return;
    boundShell = shell;
    shell.addEventListener('nimi:scope-change', onScopeChange);
    shell.addEventListener('nimi:disconnected', onDisconnected);
    shell.addEventListener('nimi:revoked', onRevoked);
    startForScope(shell.scope);
  };

  const immediate = options.shell ?? getNimiShell();
  if (immediate) {
    bind(immediate);
  } else if (typeof document !== 'undefined') {
    void waitForNimiShell({ timeoutMs: 15_000 })
      .then((shell) => bind(shell))
      .catch(() => undefined);
  }

  return () => {
    disposed = true;
    stopCurrent();
    if (boundShell) {
      boundShell.removeEventListener('nimi:scope-change', onScopeChange);
      boundShell.removeEventListener('nimi:disconnected', onDisconnected);
      boundShell.removeEventListener('nimi:revoked', onRevoked);
      boundShell = null;
    }
  };
}
