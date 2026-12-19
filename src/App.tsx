import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  ClipboardList,
  Monitor,
  Moon,
  Plus,
  Sparkles,
  Sun,
  Terminal,
} from 'lucide-react';
import { ClipAssistantDrawer } from '@/components/ClipAssistantDrawer';
import { ClipsWorkspace } from '@/components/ClipsWorkspace';
import { CommandsWorkspace } from '@/components/CommandsWorkspace';
import { CopyQLogo } from '@/components/CopyQLogo';
import { QuickAddModal } from '@/components/QuickAddModal';
import { deriveClipTitle, detectClipMime } from '@/core/redactor';
import { loadVaultState, saveVaultState } from '@/core/storage';
import {
  DEFAULT_CLIPBOARD_TAB_ID,
  PINNED_TAB_ID,
  type ClipItem,
  type ClipMimeType,
  type CommandRule,
  type CopyQVaultState,
} from '@/core/types';
import type { RefinedClipDraft } from '@/nimi/assistant';
import { attachCopyQClipsIntegrationProvider } from '@/nimi/clips-provider';
import { attachPassiveNimiLifecycle, type RequireRuntimeFn } from '@/nimi/runtime';

type ActiveView = 'clips' | 'commands';
type ThemeMode = 'auto' | 'light' | 'dark';

export interface AppProps {
  readonly initialVault?: CopyQVaultState;
  readonly requireRuntimeFn?: RequireRuntimeFn;
}

export const App: React.FC<AppProps> = ({ initialVault, requireRuntimeFn }) => {
  const [vault, setVault] = useState<CopyQVaultState>(() => initialVault ?? loadVaultState());
  const [activeView, setActiveView] = useState<ActiveView>('clips');
  const [activeTabId, setActiveTabId] = useState<string>(
    () => (initialVault ?? loadVaultState()).tabs[0]?.id ?? DEFAULT_CLIPBOARD_TAB_ID,
  );
  const [selectedClipId, setSelectedClipId] = useState<string | null>(
    () => (initialVault ?? loadVaultState()).clips[0]?.id ?? null,
  );
  const [quickAddOpen, setQuickAddOpen] = useState(false);
  const [aiDrawerOpen, setAiDrawerOpen] = useState(false);
  const [themeMode, setThemeMode] = useState<ThemeMode>('auto');

  const vaultRef = useRef<CopyQVaultState>(vault);
  vaultRef.current = vault;

  // Persist local vault changes immediately to localStorage
  useEffect(() => {
    saveVaultState(vault);
  }, [vault]);

  // Apply explicit theme override or follow system prefers-color-scheme (`surface_tone: auto`)
  useEffect(() => {
    if (typeof document === 'undefined') return;
    const root = document.documentElement;
    if (themeMode === 'auto') {
      root.removeAttribute('data-theme');
    } else {
      root.setAttribute('data-theme', themeMode);
    }
  }, [themeMode]);

  // Passively attach Nimi v2 lifecycle & integration provider (ZERO startup auth gates)
  useEffect(() => {
    const detachLifecycle = attachPassiveNimiLifecycle();
    const detachProvider = attachCopyQClipsIntegrationProvider({
      reader: { readVaultState: () => vaultRef.current },
    });
    return () => {
      detachLifecycle();
      detachProvider();
    };
  }, []);

  const selectedClip = useMemo(
    () => vault.clips.find((c) => c.id === selectedClipId) ?? vault.clips[0] ?? null,
    [vault.clips, selectedClipId],
  );

  const activeTabName = useMemo(() => {
    if (activeTabId === PINNED_TAB_ID) return 'Pinned';
    return vault.tabs.find((t) => t.id === activeTabId)?.name ?? '&clipboard';
  }, [vault.tabs, activeTabId]);

  const mutateVault = (updater: (prev: CopyQVaultState) => CopyQVaultState) => {
    setVault((prev) => ({
      ...updater(prev),
      updatedAt: new Date().toISOString(),
    }));
  };

  const handleAddTab = (name: string) => {
    const slug = name
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, '-')
      .replace(/^-|-$/g, '');
    const id = `tab-${slug || 'custom'}-${Date.now().toString(36).slice(-4)}`;
    mutateVault((prev) => ({
      ...prev,
      tabs: [...prev.tabs, { id, name }],
    }));
    setActiveTabId(id);
  };

  const handleAddClip = (payload: {
    readonly tabId: string;
    readonly title: string;
    readonly content: string;
    readonly mime: ClipMimeType;
    readonly tags: readonly string[];
    readonly pinned: boolean;
    readonly note: string;
  }) => {
    const nowIso = new Date().toISOString();
    const id = `clip-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`;
    mutateVault((prev) => {
      const minOrder = prev.clips.reduce((acc, c) => Math.min(acc, c.order), 0);
      const nextClip: ClipItem = {
        id,
        tabId: payload.tabId,
        title: payload.title,
        content: payload.content,
        mime: payload.mime,
        tags: [...payload.tags],
        pinned: payload.pinned,
        note: payload.note,
        order: minOrder - 1,
        createdAt: nowIso,
        updatedAt: nowIso,
        copiedCount: 0,
        source: 'manual',
      };
      return {
        ...prev,
        clips: [nextClip, ...prev.clips],
      };
    });
    setSelectedClipId(id);
  };

  const handleUpdateClip = (
    clipId: string,
    patch: Partial<
      Pick<ClipItem, 'title' | 'content' | 'mime' | 'tabId' | 'tags' | 'pinned' | 'note'>
    >,
  ) => {
    const nowIso = new Date().toISOString();
    mutateVault((prev) => ({
      ...prev,
      clips: prev.clips.map((clip) =>
        clip.id === clipId ? { ...clip, ...patch, updatedAt: nowIso } : clip,
      ),
    }));
  };

  const handleDeleteClip = (clipId: string) => {
    mutateVault((prev) => {
      const remaining = prev.clips.filter((c) => c.id !== clipId);
      if (selectedClipId === clipId) {
        setSelectedClipId(remaining[0]?.id ?? null);
      }
      return {
        ...prev,
        clips: remaining,
      };
    });
  };

  const handleRecordCopy = (clipId: string) => {
    mutateVault((prev) => ({
      ...prev,
      clips: prev.clips.map((clip) =>
        clip.id === clipId ? { ...clip, copiedCount: clip.copiedCount + 1 } : clip,
      ),
    }));
  };

  const handleReorderClip = (clipId: string, direction: 'up' | 'down') => {
    mutateVault((prev) => {
      const target = prev.clips.find((c) => c.id === clipId);
      if (!target) return prev;
      const peers = prev.clips
        .filter((c) =>
          activeTabId === PINNED_TAB_ID ? c.pinned : c.tabId === target.tabId,
        )
        .sort((a, b) => a.order - b.order);

      const index = peers.findIndex((c) => c.id === clipId);
      const swapIndex = direction === 'up' ? index - 1 : index + 1;
      if (index < 0 || swapIndex < 0 || swapIndex >= peers.length) {
        return prev;
      }

      const neighbor = peers[swapIndex];
      const orderA = target.order;
      const orderB = neighbor.order === orderA ? (direction === 'up' ? orderA - 1 : orderA + 1) : neighbor.order;

      return {
        ...prev,
        clips: prev.clips.map((c) => {
          if (c.id === target.id) return { ...c, order: orderB };
          if (c.id === neighbor.id) return { ...c, order: orderA };
          return c;
        }),
      };
    });
  };

  const handleMergeClips = (clipIds: readonly string[]) => {
    const selected = vault.clips
      .filter((c) => clipIds.includes(c.id))
      .sort((a, b) => a.order - b.order);
    if (selected.length < 2) return;

    const mergedContent = selected.map((c) => c.content).join('\n\n---\n\n');
    const mergedTags = [...new Set([...selected.flatMap((c) => c.tags), 'merged'])];
    const targetTabId =
      activeTabId === PINNED_TAB_ID
        ? selected[0].tabId
        : vault.tabs.some((t) => t.id === activeTabId)
          ? activeTabId
          : DEFAULT_CLIPBOARD_TAB_ID;
    const nowIso = new Date().toISOString();
    const id = `clip-merged-${Date.now()}-${Math.random().toString(36).slice(2, 5)}`;

    mutateVault((prev) => {
      const minOrder = prev.clips.reduce((acc, c) => Math.min(acc, c.order), 0);
      const mergedClip: ClipItem = {
        id,
        tabId: targetTabId,
        title: `Merged (${selected.length} clips): ${deriveClipTitle(selected[0].title, 'Combined')}`.slice(
          0,
          72,
        ),
        content: mergedContent,
        mime: detectClipMime(mergedContent),
        tags: mergedTags,
        pinned: activeTabId === PINNED_TAB_ID,
        note: `Combined from ${selected.length} clips.`,
        order: minOrder - 1,
        createdAt: nowIso,
        updatedAt: nowIso,
        copiedCount: 0,
        source: 'manual',
      };
      return {
        ...prev,
        clips: [mergedClip, ...prev.clips],
      };
    });
    setSelectedClipId(id);
  };

  const handleToggleCommandEnabled = (commandId: string) => {
    mutateVault((prev) => ({
      ...prev,
      commands: prev.commands.map((cmd) =>
        cmd.id === commandId ? { ...cmd, enabled: !cmd.enabled } : cmd,
      ),
    }));
  };

  const handleToggleCommandAutomatic = (commandId: string) => {
    mutateVault((prev) => ({
      ...prev,
      commands: prev.commands.map((cmd) =>
        cmd.id === commandId ? { ...cmd, automatic: !cmd.automatic } : cmd,
      ),
    }));
  };

  const handleAddCustomCommand = (rule: Omit<CommandRule, 'id' | 'builtIn'>) => {
    const id = `cmd-custom-${Date.now()}-${Math.random().toString(36).slice(2, 5)}`;
    mutateVault((prev) => ({
      ...prev,
      commands: [...prev.commands, { ...rule, id, builtIn: false }],
    }));
  };

  const handleDeleteCommand = (commandId: string) => {
    mutateVault((prev) => ({
      ...prev,
      commands: prev.commands.filter((cmd) => cmd.id !== commandId || cmd.builtIn),
    }));
  };

  const handleSaveTransformAsNewClip = (
    sourceClip: ClipItem,
    ruleName: string,
    nextContent: string,
    suggestedMime?: ClipMimeType,
  ) => {
    const nowIso = new Date().toISOString();
    const id = `clip-cmd-${Date.now()}-${Math.random().toString(36).slice(2, 5)}`;
    mutateVault((prev) => {
      const minOrder = prev.clips.reduce((acc, c) => Math.min(acc, c.order), 0);
      const nextClip: ClipItem = {
        id,
        tabId: sourceClip.tabId,
        title: `${sourceClip.title} (${ruleName})`.slice(0, 76),
        content: nextContent,
        mime: suggestedMime ?? detectClipMime(nextContent),
        tags: [...new Set([...sourceClip.tags, 'transformed'])],
        pinned: false,
        note: `Created via CopyQ command "${ruleName}".`,
        order: minOrder - 1,
        createdAt: nowIso,
        updatedAt: nowIso,
        copiedCount: 0,
        source: 'command',
      };
      return {
        ...prev,
        clips: [nextClip, ...prev.clips],
      };
    });
    setSelectedClipId(id);
  };

  const handleSaveRefinedClip = (draft: RefinedClipDraft) => {
    const nowIso = new Date().toISOString();
    const id = `clip-ai-${Date.now()}-${Math.random().toString(36).slice(2, 5)}`;
    const targetTabId =
      activeTabId === PINNED_TAB_ID
        ? vault.tabs[0]?.id ?? DEFAULT_CLIPBOARD_TAB_ID
        : vault.tabs.some((t) => t.id === activeTabId)
          ? activeTabId
          : DEFAULT_CLIPBOARD_TAB_ID;

    mutateVault((prev) => {
      const minOrder = prev.clips.reduce((acc, c) => Math.min(acc, c.order), 0);
      const newClip: ClipItem = {
        id,
        tabId: targetTabId,
        title: draft.title,
        content: draft.content,
        mime: draft.mime,
        tags: [...draft.tags],
        pinned: activeTabId === PINNED_TAB_ID,
        note: draft.note,
        order: minOrder - 1,
        createdAt: nowIso,
        updatedAt: nowIso,
        copiedCount: 0,
        source: 'ai-local',
      };
      return {
        ...prev,
        clips: [newClip, ...prev.clips],
      };
    });
    setSelectedClipId(id);
  };

  const cycleTheme = () => {
    setThemeMode((prev) => (prev === 'auto' ? 'light' : prev === 'light' ? 'dark' : 'auto'));
  };

  return (
    <div className="flex h-full flex-col overflow-hidden">
      {/* Top Toolbar */}
      <header
        className="flex h-13 shrink-0 items-center justify-between gap-3 border-b px-4"
        style={{
          borderColor: 'var(--cq-border)',
          backgroundColor: 'var(--cq-surface)',
        }}
      >
        {/* Brand + Live Clip Counter */}
        <div className="flex items-center gap-2.5">
          <CopyQLogo className="h-7 w-7 shrink-0" />
          <div className="flex items-center gap-2">
            <span className="text-sm font-bold tracking-tight">CopyQ</span>
            <span
              className="cq-mono inline-flex items-center gap-1 rounded-full border px-2 py-0.5 text-[11px] font-semibold"
              style={{
                borderColor: 'var(--cq-border)',
                backgroundColor: 'var(--cq-surface-muted)',
                color: 'var(--cq-text-muted)',
              }}
              title="Total clips in local vault"
            >
              <span data-testid="cq-clip-count">{vault.clips.length}</span>
              <span className="font-normal opacity-75">clips</span>
            </span>
          </div>
        </div>

        {/* Primary Workspace Navigation */}
        <nav
          className="flex items-center gap-1 rounded-lg border p-0.5"
          style={{
            borderColor: 'var(--cq-border)',
            backgroundColor: 'var(--cq-surface-muted)',
          }}
          aria-label="Primary Views"
        >
          <button
            type="button"
            onClick={() => setActiveView('clips')}
            data-testid="cq-nav-clips"
            className="inline-flex items-center gap-1.5 rounded-md px-3 py-1.5 text-xs font-semibold transition"
            style={{
              backgroundColor: activeView === 'clips' ? 'var(--cq-surface)' : 'transparent',
              color: activeView === 'clips' ? 'var(--cq-accent)' : 'var(--cq-text-muted)',
              boxShadow: activeView === 'clips' ? '0 1px 2px rgba(0,0,0,0.06)' : 'none',
            }}
          >
            <ClipboardList className="h-3.5 w-3.5" />
            <span>Clipboard</span>
          </button>

          <button
            type="button"
            onClick={() => setActiveView('commands')}
            data-testid="cq-nav-commands"
            className="inline-flex items-center gap-1.5 rounded-md px-3 py-1.5 text-xs font-semibold transition"
            style={{
              backgroundColor: activeView === 'commands' ? 'var(--cq-surface)' : 'transparent',
              color: activeView === 'commands' ? 'var(--cq-accent)' : 'var(--cq-text-muted)',
              boxShadow: activeView === 'commands' ? '0 1px 2px rgba(0,0,0,0.06)' : 'none',
            }}
          >
            <Terminal className="h-3.5 w-3.5" />
            <span>Commands &amp; Privacy</span>
          </button>
        </nav>

        {/* Right Toolbar Actions */}
        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={() => setQuickAddOpen(true)}
            className="inline-flex items-center gap-1 rounded-lg border px-2.5 py-1.5 text-xs font-medium transition hover:opacity-85"
            style={{
              borderColor: 'var(--cq-border-strong)',
              backgroundColor: 'var(--cq-surface-muted)',
            }}
          >
            <Plus className="h-3.5 w-3.5" />
            <span className="hidden sm:inline">New Clip</span>
          </button>

          <button
            type="button"
            onClick={cycleTheme}
            title={`Theme: ${themeMode} (click to cycle)`}
            aria-label={`Switch theme (current: ${themeMode})`}
            className="rounded-lg border p-1.5 transition hover:opacity-80"
            style={{
              borderColor: 'var(--cq-border-strong)',
              backgroundColor: 'var(--cq-surface-muted)',
              color: 'var(--cq-text-muted)',
            }}
          >
            {themeMode === 'dark' ? (
              <Moon className="h-3.5 w-3.5" />
            ) : themeMode === 'light' ? (
              <Sun className="h-3.5 w-3.5" />
            ) : (
              <Monitor className="h-3.5 w-3.5" />
            )}
          </button>

          <button
            type="button"
            onClick={() => setAiDrawerOpen(true)}
            data-testid="cq-open-ai-btn"
            className="inline-flex items-center gap-1.5 rounded-lg border px-3 py-1.5 text-xs font-semibold transition hover:opacity-90"
            style={{
              borderColor: 'var(--cq-accent-border)',
              backgroundColor: 'var(--cq-accent-soft)',
              color: 'var(--cq-accent)',
            }}
          >
            <Sparkles className="h-3.5 w-3.5" />
            <span>Local Assistant</span>
          </button>
        </div>
      </header>

      {/* Main Content Area */}
      {activeView === 'clips' ? (
        <ClipsWorkspace
          tabs={vault.tabs}
          clips={vault.clips}
          commands={vault.commands}
          activeTabId={activeTabId}
          selectedClipId={selectedClip?.id ?? null}
          onSelectTab={setActiveTabId}
          onAddTab={handleAddTab}
          onSelectClip={setSelectedClipId}
          onUpdateClip={handleUpdateClip}
          onDeleteClip={handleDeleteClip}
          onRecordCopy={handleRecordCopy}
          onReorderClip={handleReorderClip}
          onMergeClips={handleMergeClips}
          onOpenQuickAdd={() => setQuickAddOpen(true)}
          onOpenAssistantForClip={(clipId) => {
            setSelectedClipId(clipId);
            setAiDrawerOpen(true);
          }}
        />
      ) : (
        <CommandsWorkspace
          vault={vault}
          selectedClipId={selectedClip?.id ?? null}
          onToggleCommandEnabled={handleToggleCommandEnabled}
          onToggleCommandAutomatic={handleToggleCommandAutomatic}
          onAddCustomCommand={handleAddCustomCommand}
          onDeleteCommand={handleDeleteCommand}
          onApplyTransformToClip={(clipId, nextContent, suggestedMime) =>
            handleUpdateClip(clipId, {
              content: nextContent,
              ...(suggestedMime ? { mime: suggestedMime } : {}),
            })
          }
          onSaveTransformAsNewClip={handleSaveTransformAsNewClip}
          onToggleAutoRedactOnExport={(enabled) =>
            mutateVault((prev) => ({ ...prev, autoRedactOnExport: enabled }))
          }
          onImportVaultState={(nextState) => setVault(nextState)}
        />
      )}

      {/* Quick Add Modal */}
      <QuickAddModal
        open={quickAddOpen}
        tabs={vault.tabs}
        activeTabId={activeTabId}
        commands={vault.commands}
        onClose={() => setQuickAddOpen(false)}
        onAddClip={handleAddClip}
      />

      {/* On-Demand Local-Only Clipboard Assistant Drawer */}
      <ClipAssistantDrawer
        open={aiDrawerOpen}
        selectedClip={selectedClip}
        activeTabName={activeTabName}
        onClose={() => setAiDrawerOpen(false)}
        onSaveRefinedClip={handleSaveRefinedClip}
        requireRuntimeFn={requireRuntimeFn}
      />
    </div>
  );
};
