// Configuration and Storage Manager using Tauri Plugin Store
import { LazyStore } from '@tauri-apps/plugin-store';
import { ContentType, TextTransformers } from './transformers';

export interface ModelLimitInfo {
  id: string;
  displayName: string;
  rpm: number;
  rpd: number;
  tpm: number;
  inputTokenLimit: number;
  outputTokenLimit: number;
  description?: string;
  isRecommended?: boolean;
}

export interface ShortcutsConfig {
  openHud: string;
  openHudAlt: string;
  openHub: string;
  quickPaste1: string;
  quickPaste2: string;
  quickPaste3: string;
  quickPaste4: string;
}

export const DEFAULT_SHORTCUTS: ShortcutsConfig = {
  openHud: 'Alt+T',
  openHudAlt: 'Alt+V',
  openHub: 'Alt+Shift+V',
  quickPaste1: 'Alt+1',
  quickPaste2: 'Alt+2',
  quickPaste3: 'Alt+3',
  quickPaste4: 'Alt+4',
};

export interface AppConfig {
  geminiApiKey: string;
  geminiModel: string;
  availableModels: ModelLimitInfo[];
  geminiTone: 'professional' | 'casual' | 'concise';
  theme: 'dark' | 'light' | 'system';
  autoReplace: boolean;
  presentationMode: boolean;
  quickPasteMode: 'recent' | 'favorites';
  shortcuts: ShortcutsConfig;
}

export interface LegacyPinnedItem {
  id: string;
  slot: number;
  title: string;
  text: string;
}

export interface HistoryItem {
  id: string;
  text: string;
  type: ContentType;
  timestamp: number;
  pinned?: boolean;
}

const DEFAULT_CONFIG: AppConfig = {
  geminiApiKey: '',
  geminiModel: '',
  availableModels: [],
  geminiTone: 'professional',
  theme: 'dark',
  autoReplace: false,
  presentationMode: false,
  quickPasteMode: 'recent',
  shortcuts: { ...DEFAULT_SHORTCUTS },
};

const store = new LazyStore('settings.json');

export const ConfigService = {
  async getConfig(): Promise<AppConfig> {
    const geminiApiKey = (await store.get<string>('geminiApiKey')) ?? DEFAULT_CONFIG.geminiApiKey;
    const geminiModel = (await store.get<string>('geminiModel')) ?? DEFAULT_CONFIG.geminiModel;
    const availableModels = (await store.get<ModelLimitInfo[]>('availableModels')) ?? DEFAULT_CONFIG.availableModels;
    const geminiTone = (await store.get<'professional' | 'casual' | 'concise'>('geminiTone')) ?? DEFAULT_CONFIG.geminiTone;
    const theme = (await store.get<'dark' | 'light' | 'system'>('theme')) ?? DEFAULT_CONFIG.theme;
    const autoReplace = (await store.get<boolean>('autoReplace')) ?? DEFAULT_CONFIG.autoReplace;
    const presentationMode = (await store.get<boolean>('presentationMode')) ?? DEFAULT_CONFIG.presentationMode;
    const quickPasteMode = (await store.get<'recent' | 'favorites'>('quickPasteMode')) ?? DEFAULT_CONFIG.quickPasteMode;
    const rawShortcuts = await store.get<Partial<ShortcutsConfig>>('shortcuts');
    const shortcuts: ShortcutsConfig = {
      ...DEFAULT_SHORTCUTS,
      ...(rawShortcuts || {}),
    };

    return {
      geminiApiKey,
      geminiModel,
      availableModels,
      geminiTone,
      theme,
      autoReplace,
      presentationMode,
      quickPasteMode,
      shortcuts,
    };
  },

  applyTheme(theme: 'dark' | 'light' | 'system'): 'dark' | 'light' {
    let resolved: 'dark' | 'light' = 'dark';
    if (theme === 'system') {
      resolved = window.matchMedia('(prefers-color-scheme: dark)').matches ? 'dark' : 'light';
    } else {
      resolved = theme;
    }
    document.documentElement.setAttribute('data-theme', resolved);
    document.body.setAttribute('data-theme', resolved);
    return resolved;
  },

  async updateConfig(partial: Partial<AppConfig>): Promise<void> {
    for (const [key, value] of Object.entries(partial)) {
      await store.set(key, value);
    }
    await store.save();
  },

  async migrateLegacyPinsIfNeeded(): Promise<void> {
    const migrated = await store.get<boolean>('pinnedMigrated');
    if (migrated) return;

    const legacyPins = (await store.get<LegacyPinnedItem[]>('pinnedItems')) ?? [];
    if (legacyPins.length > 0) {
      const history = await this.getHistory();
      const existingTexts = new Set(history.map((h) => h.text));
      const additions: HistoryItem[] = [];

      for (const pin of legacyPins) {
        const trimmed = (pin.text || '').trim();
        if (!trimmed) continue;
        if (existingTexts.has(trimmed)) {
          const existing = history.find((h) => h.text === trimmed);
          if (existing) existing.pinned = true;
        } else {
          existingTexts.add(trimmed);
          additions.push({
            id: Date.now().toString(36) + Math.random().toString(36).substring(2, 6),
            text: trimmed,
            type: TextTransformers.detectContentType(trimmed),
            timestamp: Date.now(),
            pinned: true,
          });
        }
      }

      const merged = [...history, ...additions];
      await store.set('history', merged);
    }

    await store.set('pinnedMigrated', true);
    await store.save();
  },

  async getHistory(): Promise<HistoryItem[]> {
    const history = (await store.get<HistoryItem[]>('history')) ?? [];
    return history;
  },

  async addHistoryItem(text: string): Promise<HistoryItem[]> {
    const trimmed = text.trim();
    if (!trimmed) return await this.getHistory();

    const currentHistory = await this.getHistory();

    if (currentHistory.length > 0 && currentHistory[0].text === trimmed) {
      return currentHistory;
    }

    const existing = currentHistory.find((item) => item.text === trimmed);
    const newItem: HistoryItem = {
      id: existing?.id || Date.now().toString(36) + Math.random().toString(36).substring(2, 6),
      text: trimmed,
      type: existing?.type || TextTransformers.detectContentType(trimmed),
      timestamp: Date.now(),
      pinned: existing?.pinned || false,
    };

    const rest = currentHistory.filter((item) => item.text !== trimmed);
    const combined = [newItem, ...rest];

    // Conservar todos los elementos fijados y hasta 20 elementos recientes sin fijar
    let unpinnedCount = 0;
    const pruned = combined.filter((item) => {
      if (item.pinned) return true;
      if (unpinnedCount < 20) {
        unpinnedCount++;
        return true;
      }
      return false;
    });

    await store.set('history', pruned);
    await store.save();
    return pruned;
  },

  async togglePinHistoryItem(id: string): Promise<HistoryItem[]> {
    const history = await this.getHistory();
    const updated = history.map((item) =>
      item.id === id ? { ...item, pinned: !item.pinned } : item
    );
    await store.set('history', updated);
    await store.save();
    return updated;
  },

  async removeHistoryItem(id: string): Promise<HistoryItem[]> {
    const history = await this.getHistory();
    const updated = history.filter((item) => item.id !== id);
    await store.set('history', updated);
    await store.save();
    return updated;
  },

  async clearHistory(keepPinned = true): Promise<HistoryItem[]> {
    const history = await this.getHistory();
    const updated = keepPinned ? history.filter((item) => item.pinned) : [];
    await store.set('history', updated);
    await store.save();
    return updated;
  },

  getQuickPasteMap(
    history: HistoryItem[],
    mode: 'recent' | 'favorites',
    shortcuts: ShortcutsConfig
  ): Map<string, string> {
    const map = new Map<string, string>();
    const slotShortcuts = [
      shortcuts.quickPaste1,
      shortcuts.quickPaste2,
      shortcuts.quickPaste3,
      shortcuts.quickPaste4,
    ];

    const pool = mode === 'favorites' ? history.filter((item) => item.pinned) : history;
    for (let i = 0; i < 4; i++) {
      const item = pool[i];
      const label = slotShortcuts[i]?.trim();
      if (item && label) {
        map.set(item.id, label);
      }
    }
    return map;
  },
};
