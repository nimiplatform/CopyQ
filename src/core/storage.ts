import { createDefaultCommands } from './commands';
import { createDefaultTabs, createSeedVaultState } from './seed';
import type { CopyQVaultState } from './types';

export const COPYQ_STORAGE_KEY = 'copyq.nimi.vault.v1';

function getSafeStorage(): Storage | null {
  try {
    if (typeof window !== 'undefined' && window.localStorage) {
      return window.localStorage;
    }
  } catch {
    // Restricted storage environment
  }
  return null;
}

export function loadVaultState(): CopyQVaultState {
  const storage = getSafeStorage();
  if (!storage) {
    return createSeedVaultState();
  }

  try {
    const raw = storage.getItem(COPYQ_STORAGE_KEY);
    if (!raw) {
      const seeded = createSeedVaultState();
      storage.setItem(COPYQ_STORAGE_KEY, JSON.stringify(seeded));
      return seeded;
    }
    const parsed = JSON.parse(raw) as Partial<CopyQVaultState>;
    if (
      !parsed ||
      typeof parsed !== 'object' ||
      !Array.isArray(parsed.tabs) ||
      !Array.isArray(parsed.clips)
    ) {
      return createSeedVaultState();
    }

    return {
      version: 1,
      tabs: parsed.tabs.length > 0 ? parsed.tabs : createDefaultTabs(),
      clips: parsed.clips,
      commands:
        Array.isArray(parsed.commands) && parsed.commands.length > 0
          ? parsed.commands
          : createDefaultCommands(),
      autoRedactOnExport: parsed.autoRedactOnExport !== false,
      updatedAt:
        typeof parsed.updatedAt === 'string' ? parsed.updatedAt : new Date().toISOString(),
    };
  } catch {
    return createSeedVaultState();
  }
}

export function saveVaultState(state: CopyQVaultState): void {
  const storage = getSafeStorage();
  if (!storage) return;
  try {
    storage.setItem(COPYQ_STORAGE_KEY, JSON.stringify(state));
  } catch {
    // Ignore quota errors gracefully while keeping in-memory state intact
  }
}

export function resetVaultState(): CopyQVaultState {
  const seeded = createSeedVaultState();
  saveVaultState(seeded);
  return seeded;
}
