import { invoke } from '@tauri-apps/api/core';
import { listen, emit } from '@tauri-apps/api/event';
import { enable as enableAutostart, isEnabled as isAutostartEnabled, disable as disableAutostart } from '@tauri-apps/plugin-autostart';
import { openUrl } from '@tauri-apps/plugin-opener';
import {
  AppConfig,
  ConfigService,
  DEFAULT_SHORTCUTS,
  HistoryItem,
  ModelLimitInfo,
  ShortcutsConfig,
} from '../services/config';
import { GeminiService, isAllowedTextModel } from '../services/gemini';
import { Icons } from '../utils/icons';

type FilterType = 'all' | 'pinned' | 'text' | 'code' | 'links';

// DOM Elements
const brandIconSlot = document.getElementById('brandIconSlot') as HTMLSpanElement;
const aiStatusPill = document.getElementById('aiStatusPill') as HTMLButtonElement;
const tabBtnHistory = document.getElementById('tabBtnHistory') as HTMLButtonElement;
const tabBtnSettings = document.getElementById('tabBtnSettings') as HTMLButtonElement;
const navBtns = document.querySelectorAll<HTMLButtonElement>('.hub-nav-btn');
const tabHistory = document.getElementById('tabHistory') as HTMLElement;
const tabSettings = document.getElementById('tabSettings') as HTMLElement;
const presentationQuickBtn = document.getElementById('presentationQuickBtn') as HTMLButtonElement;
const themeToggleBtn = document.getElementById('themeToggleBtn') as HTMLButtonElement;

const presentationBanner = document.getElementById('presentationBanner') as HTMLDivElement;
const presentationBannerIcon = document.getElementById('presentationBannerIcon') as HTMLSpanElement;
const resumePresentationBtn = document.getElementById('resumePresentationBtn') as HTMLButtonElement;

const searchIconSlot = document.getElementById('searchIconSlot') as HTMLSpanElement;
const searchInput = document.getElementById('searchInput') as HTMLInputElement;
const searchClearBtn = document.getElementById('searchClearBtn') as HTMLButtonElement;
const filterChips = document.querySelectorAll<HTMLButtonElement>('.hub-chip');
const clearHistoryBtn = document.getElementById('clearHistoryBtn') as HTMLButtonElement;
const clearConfirmBar = document.getElementById('clearConfirmBar') as HTMLDivElement;
const confirmClearYes = document.getElementById('confirmClearYes') as HTMLButtonElement;
const confirmClearNo = document.getElementById('confirmClearNo') as HTMLButtonElement;
const quickPasteHint = document.getElementById('quickPasteHint') as HTMLDivElement;
const historyContainer = document.getElementById('historyContainer') as HTMLDivElement;

const openAiStudioBtn = document.getElementById('openAiStudioBtn') as HTMLButtonElement;
const apiKeyInput = document.getElementById('apiKeyInput') as HTMLInputElement;
const toggleApiKeyVisBtn = document.getElementById('toggleApiKeyVisBtn') as HTMLButtonElement;
const modelSelect = document.getElementById('modelSelect') as HTMLSelectElement;
const checkModelsBtn = document.getElementById('checkModelsBtn') as HTMLButtonElement;
const modelsStatus = document.getElementById('modelsStatus') as HTMLDivElement;
const modelLimitsCard = document.getElementById('modelLimitsCard') as HTMLDivElement;
const toneSelect = document.getElementById('toneSelect') as HTMLSelectElement;

const quickPasteModeSelect = document.getElementById('quickPasteModeSelect') as HTMLSelectElement;
const shortcutsList = document.getElementById('shortcutsList') as HTMLDivElement;
const shortcutsStatus = document.getElementById('shortcutsStatus') as HTMLDivElement;
const resetShortcutsBtn = document.getElementById('resetShortcutsBtn') as HTMLButtonElement;

const themeSelect = document.getElementById('themeSelect') as HTMLSelectElement;
const autoReplaceCheck = document.getElementById('autoReplaceCheck') as HTMLInputElement;
const presentationModeCheck = document.getElementById('presentationModeCheck') as HTMLInputElement;
const autostartCheck = document.getElementById('autostartCheck') as HTMLInputElement;
const saveSettingsBtn = document.getElementById('saveSettingsBtn') as HTMLButtonElement;
const toastContainer = document.getElementById('toastContainer') as HTMLDivElement;

// State
let currentConfig: AppConfig;
let fullHistory: HistoryItem[] = [];
let filteredHistory: HistoryItem[] = [];
let currentFilter: FilterType = 'all';
let selectedIndex = 0;
let expandedIds = new Set<string>();
let copiedItemId: string | null = null;
let copiedTimer: number | null = null;
let currentAvailableModels: ModelLimitInfo[] = [];
let recordingShortcutKey: keyof ShortcutsConfig | null = null;

const SHORTCUT_FIELDS: Array<{
  key: keyof ShortcutsConfig;
  name: string;
  desc: string;
  optional: boolean;
}> = [
  { key: 'openHud', name: 'Abrir Asistente IA (HUD)', desc: 'Captura texto seleccionado y abre el panel flotante', optional: false },
  { key: 'openHudAlt', name: 'Atajo secundario del HUD', desc: 'Segundo atajo opcional para abrir el HUD', optional: true },
  { key: 'openHub', name: 'Abrir Historial y Ajustes', desc: 'Muestra u oculta esta ventana', optional: false },
  { key: 'quickPaste1', name: 'Pegado rápido #1', desc: 'Pega al instante el elemento #1', optional: true },
  { key: 'quickPaste2', name: 'Pegado rápido #2', desc: 'Pega al instante el elemento #2', optional: true },
  { key: 'quickPaste3', name: 'Pegado rápido #3', desc: 'Pega al instante el elemento #3', optional: true },
  { key: 'quickPaste4', name: 'Pegado rápido #4', desc: 'Pega al instante el elemento #4', optional: true },
];

async function init() {
  injectStaticIcons();

  await ConfigService.migrateLegacyPinsIfNeeded();
  currentConfig = await ConfigService.getConfig();
  fullHistory = await ConfigService.getHistory();

  const initialTheme = ConfigService.applyTheme(currentConfig.theme);
  updateThemeIcon(initialTheme);

  await populateSettingsUI();
  updateHeaderStatus();
  updatePresentationUI();
  renderQuickPasteHint();
  renderHistory();

  await setupEventListeners();

  // Refrescar marcas de tiempo relativas cada minuto
  setInterval(() => {
    if (tabHistory.classList.contains('active')) {
      renderHistory();
    }
  }, 60_000);
}

function injectStaticIcons() {
  brandIconSlot.innerHTML = Icons.bolt(14);
  tabBtnHistory.innerHTML = `${Icons.clipboard(13)}<span>Historial</span>`;
  tabBtnSettings.innerHTML = `${Icons.settings(13)}<span>Ajustes</span>`;
  searchIconSlot.innerHTML = Icons.search(14);
  searchClearBtn.innerHTML = Icons.x(13);
  presentationBannerIcon.innerHTML = Icons.shieldOff(15);
  toggleApiKeyVisBtn.innerHTML = Icons.eye(14);
  checkModelsBtn.innerHTML = `${Icons.search(13)}<span>Comprobar</span>`;
  resetShortcutsBtn.innerHTML = `${Icons.rotateCcw(12)}<span>Restaurar</span>`;
}

async function setupEventListeners() {
  // Navegación entre pestañas
  navBtns.forEach((btn) => {
    btn.addEventListener('click', () => {
      switchTab(btn.dataset.tab as 'history' | 'settings');
    });
  });

  aiStatusPill.addEventListener('click', () => {
    switchTab('settings');
  });

  // Tema rápido en barra superior
  themeToggleBtn.addEventListener('click', async () => {
    const currentResolved = document.documentElement.getAttribute('data-theme') || 'dark';
    const newTheme = currentResolved === 'dark' ? 'light' : 'dark';
    await ConfigService.updateConfig({ theme: newTheme });
    currentConfig.theme = newTheme;
    themeSelect.value = newTheme;
    ConfigService.applyTheme(newTheme);
    updateThemeIcon(newTheme);
    await emit('theme-changed', { theme: newTheme });
  });

  // Toggle rápido Modo Presentación
  presentationQuickBtn.addEventListener('click', () => togglePresentationMode());
  resumePresentationBtn.addEventListener('click', () => togglePresentationMode(false));

  // Buscador
  searchInput.addEventListener('input', () => {
    selectedIndex = 0;
    searchClearBtn.style.display = searchInput.value ? 'inline-flex' : 'none';
    renderHistory();
  });

  searchClearBtn.addEventListener('click', () => {
    searchInput.value = '';
    searchClearBtn.style.display = 'none';
    selectedIndex = 0;
    renderHistory();
    searchInput.focus();
  });

  // Chips de filtro
  filterChips.forEach((chip) => {
    chip.addEventListener('click', () => {
      currentFilter = (chip.dataset.filter as FilterType) || 'all';
      filterChips.forEach((c) => c.classList.toggle('active', c === chip));
      selectedIndex = 0;
      renderHistory();
    });
  });

  // Limpiar historial (confirmación inline sin alert/confirm nativos)
  clearHistoryBtn.addEventListener('click', () => {
    clearHistoryBtn.style.display = 'none';
    clearConfirmBar.style.display = 'inline-flex';
  });

  confirmClearNo.addEventListener('click', () => {
    clearConfirmBar.style.display = 'none';
    clearHistoryBtn.style.display = 'inline-block';
  });

  confirmClearYes.addEventListener('click', async () => {
    clearConfirmBar.style.display = 'none';
    clearHistoryBtn.style.display = 'inline-block';
    fullHistory = await ConfigService.clearHistory(true);
    selectedIndex = 0;
    renderHistory();
    showToast('Historial reciente limpiado (fijados conservados)', 'success');
  });

  // Ajustes de IA
  openAiStudioBtn.addEventListener('click', async () => {
    try {
      await openUrl('https://aistudio.google.com/apikey');
    } catch {
      window.open('https://aistudio.google.com/apikey', '_blank');
    }
  });

  toggleApiKeyVisBtn.addEventListener('click', () => {
    const isPassword = apiKeyInput.type === 'password';
    apiKeyInput.type = isPassword ? 'text' : 'password';
    toggleApiKeyVisBtn.innerHTML = isPassword ? Icons.eyeOff(14) : Icons.eye(14);
  });

  checkModelsBtn.addEventListener('click', checkModels);

  modelSelect.addEventListener('change', async () => {
    const modelId = modelSelect.value;
    renderModelLimits(modelId);
    if (modelId) {
      currentConfig.geminiModel = modelId;
      await ConfigService.updateConfig({ geminiModel: modelId });
      updateHeaderStatus();
      showToast('Modelo actualizado', 'success');
    }
  });

  toneSelect.addEventListener('change', async () => {
    const tone = toneSelect.value as AppConfig['geminiTone'];
    currentConfig.geminiTone = tone;
    await ConfigService.updateConfig({ geminiTone: tone });
    showToast('Tono predeterminado guardado', 'success');
  });

  quickPasteModeSelect.addEventListener('change', async () => {
    const mode = quickPasteModeSelect.value as 'recent' | 'favorites';
    currentConfig.quickPasteMode = mode;
    await ConfigService.updateConfig({ quickPasteMode: mode });
    renderQuickPasteHint();
    renderHistory();
    showToast('Modo de pegado rápido actualizado', 'success');
  });

  resetShortcutsBtn.addEventListener('click', async () => {
    await applyAndSaveShortcuts({ ...DEFAULT_SHORTCUTS });
  });

  themeSelect.addEventListener('change', async () => {
    const selected = themeSelect.value as AppConfig['theme'];
    currentConfig.theme = selected;
    await ConfigService.updateConfig({ theme: selected });
    const applied = ConfigService.applyTheme(selected);
    updateThemeIcon(applied);
    await emit('theme-changed', { theme: selected });
  });

  autoReplaceCheck.addEventListener('change', async () => {
    currentConfig.autoReplace = autoReplaceCheck.checked;
    await ConfigService.updateConfig({ autoReplace: autoReplaceCheck.checked });
    showToast(autoReplaceCheck.checked ? 'Auto-reemplazo activado' : 'Auto-reemplazo desactivado', 'success');
  });

  presentationModeCheck.addEventListener('change', async () => {
    await togglePresentationMode(presentationModeCheck.checked);
  });

  autostartCheck.addEventListener('change', async () => {
    try {
      if (autostartCheck.checked) {
        await enableAutostart();
        showToast('Inicio con Windows activado', 'success');
      } else {
        await disableAutostart();
        showToast('Inicio con Windows desactivado', 'success');
      }
    } catch (e) {
      console.warn('Autostart toggle failed:', e);
      showToast('No se pudo cambiar el inicio automático', 'error');
    }
  });

  saveSettingsBtn.addEventListener('click', saveAllSettings);

  // Eventos desde Tauri / otras ventanas
  await listen<{ theme: AppConfig['theme'] }>('theme-changed', (event) => {
    if (event.payload?.theme) {
      currentConfig.theme = event.payload.theme;
      themeSelect.value = event.payload.theme;
      const applied = ConfigService.applyTheme(event.payload.theme);
      updateThemeIcon(applied);
    }
  });

  await listen<{ enabled: boolean }>('presentation-mode-changed', async (event) => {
    currentConfig.presentationMode = Boolean(event.payload?.enabled);
    presentationModeCheck.checked = currentConfig.presentationMode;
    updatePresentationUI();
  });

  await listen<{ text: string }>('clipboard-changed', async (event) => {
    if (event.payload?.text && !currentConfig.presentationMode) {
      fullHistory = await ConfigService.addHistoryItem(event.payload.text);
      if (selectedIndex > 0) selectedIndex++;
      renderHistory();
    }
  });

  await listen('hub-shown', () => {
    renderHistory();
    if (tabHistory.classList.contains('active')) {
      searchInput.focus();
      searchInput.select();
    }
  });

  // Manejo global de teclado (Grabador de atajos + Navegación en Historial)
  window.addEventListener('keydown', handleGlobalKeydown, true);
}

async function handleGlobalKeydown(e: KeyboardEvent) {
  // 1. Si estamos grabando un atajo en Ajustes
  if (recordingShortcutKey) {
    e.preventDefault();
    e.stopPropagation();

    if (e.key === 'Escape') {
      cancelShortcutRecording();
      return;
    }

    const combo = eventToShortcutString(e);
    if (!combo) return; // Esperar hasta que pulse una tecla no modificadora con al menos un modificador

    const targetKey = recordingShortcutKey;
    cancelShortcutRecording();

    const nextShortcuts: ShortcutsConfig = {
      ...currentConfig.shortcuts,
      [targetKey]: combo,
    };
    await applyAndSaveShortcuts(nextShortcuts);
    return;
  }

  // 2. Solo navegar historial si estamos en la pestaña Historial
  if (!tabHistory.classList.contains('active')) return;

  if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'f') {
    e.preventDefault();
    searchInput.focus();
    searchInput.select();
    return;
  }

  if (e.key === 'ArrowDown') {
    if (filteredHistory.length === 0) return;
    e.preventDefault();
    selectedIndex = (selectedIndex + 1) % filteredHistory.length;
    updateSelectionHighlight();
    return;
  }

  if (e.key === 'ArrowUp') {
    if (filteredHistory.length === 0) return;
    e.preventDefault();
    selectedIndex = (selectedIndex - 1 + filteredHistory.length) % filteredHistory.length;
    updateSelectionHighlight();
    return;
  }

  if (e.key === 'Enter' && document.activeElement?.tagName !== 'BUTTON') {
    const item = filteredHistory[selectedIndex];
    if (!item) return;
    e.preventDefault();
    if (e.ctrlKey || e.shiftKey) {
      await pasteItemToPreviousApp(item.text);
    } else {
      await copyHistoryItem(item);
    }
    return;
  }

  if (e.key === 'Escape') {
    e.preventDefault();
    if (clearConfirmBar.style.display !== 'none') {
      clearConfirmBar.style.display = 'none';
      clearHistoryBtn.style.display = 'inline-block';
      return;
    }
    if (searchInput.value) {
      searchInput.value = '';
      searchClearBtn.style.display = 'none';
      selectedIndex = 0;
      renderHistory();
      return;
    }
    await invoke('hide_hub');
  }
}

function switchTab(tab: 'history' | 'settings') {
  cancelShortcutRecording();
  navBtns.forEach((b) => {
    const active = b.dataset.tab === tab;
    b.classList.toggle('active', active);
    b.setAttribute('aria-selected', String(active));
  });
  tabHistory.classList.toggle('active', tab === 'history');
  tabSettings.classList.toggle('active', tab === 'settings');
  if (tab === 'history') {
    searchInput.focus();
  }
}

async function togglePresentationMode(forceState?: boolean) {
  const next = typeof forceState === 'boolean' ? forceState : !currentConfig.presentationMode;
  currentConfig.presentationMode = next;
  presentationModeCheck.checked = next;
  await ConfigService.updateConfig({ presentationMode: next });
  await invoke('sync_tray_state');
  updatePresentationUI();
  showToast(
    next ? 'Modo Presentación activado (ventanas pausadas)' : 'Modo Presentación desactivado',
    'success'
  );
}

function updatePresentationUI() {
  const active = currentConfig.presentationMode;
  presentationBanner.style.display = active ? 'flex' : 'none';
  presentationQuickBtn.classList.toggle('active-warn', active);
  presentationQuickBtn.innerHTML = active ? Icons.shieldOff(14) : Icons.eyeMonitor(14);
  presentationQuickBtn.title = active
    ? 'Modo Presentación ACTIVO (clic para reanudar)'
    : 'Activar Modo Presentación (pausar ventanas e historial)';
}

function updateHeaderStatus() {
  if (!currentConfig.geminiApiKey) {
    aiStatusPill.classList.add('warn');
    aiStatusPill.innerHTML = `<span class="hub-status-dot"></span><span>Configurar API Key</span>`;
    return;
  }
  if (!currentConfig.geminiModel) {
    aiStatusPill.classList.add('warn');
    aiStatusPill.innerHTML = `<span class="hub-status-dot"></span><span>Elegir modelo</span>`;
    return;
  }
  aiStatusPill.classList.remove('warn');
  const shortModel = currentConfig.geminiModel.replace('models/', '').replace('gemini-', 'Gemini ');
  aiStatusPill.innerHTML = `<span class="hub-status-dot"></span><span>${escapeHtml(shortModel)}</span>`;
}

function renderQuickPasteHint() {
  const s = currentConfig.shortcuts;
  const activeKeys = [s.quickPaste1, s.quickPaste2, s.quickPaste3, s.quickPaste4]
    .map((k) => k.trim())
    .filter(Boolean);
  const modeLabel =
    currentConfig.quickPasteMode === 'favorites' ? 'primeros 4 fijados' : '4 últimos del historial';

  if (activeKeys.length > 0) {
    quickPasteHint.innerHTML = `
      <span>Pegado rápido (${modeLabel}): <strong>${escapeHtml(activeKeys.join(' · '))}</strong></span>
      <span>Clic copia · Doble clic pega</span>
    `;
  } else {
    quickPasteHint.innerHTML = `
      <span>Asistente: <strong>${escapeHtml(s.openHud)}</strong></span>
      <span>Clic copia · Doble clic pega</span>
    `;
  }
}

function getFilteredItems(): HistoryItem[] {
  const query = searchInput.value.trim().toLowerCase();
  return fullHistory.filter((item) => {
    if (currentFilter === 'pinned' && !item.pinned) return false;
    if (currentFilter === 'text' && item.type !== 'text') return false;
    if (currentFilter === 'code' && item.type !== 'code') return false;
    if (currentFilter === 'links' && item.type !== 'url' && item.type !== 'email') return false;
    if (query && !item.text.toLowerCase().includes(query)) return false;
    return true;
  });
}

function renderHistory() {
  filteredHistory = getFilteredItems();
  if (selectedIndex >= filteredHistory.length) {
    selectedIndex = Math.max(0, filteredHistory.length - 1);
  }

  historyContainer.innerHTML = '';

  if (filteredHistory.length === 0) {
    const query = searchInput.value.trim();
    let emptyMsg = 'El portapapeles está vacío. Copia cualquier texto para verlo aquí.';
    if (query) {
      emptyMsg = 'No hay coincidencias para esa búsqueda.';
    } else if (currentFilter === 'pinned') {
      emptyMsg = 'No tienes elementos fijados. Pulsa el icono de chincheta en cualquier copia.';
    } else if (currentFilter !== 'all') {
      emptyMsg = 'No hay elementos en esta categoría.';
    }

    historyContainer.innerHTML = `
      <div class="hub-empty-state">
        ${Icons.clipboard(26)}
        <span>${emptyMsg}</span>
      </div>
    `;
    return;
  }

  const quickMap = ConfigService.getQuickPasteMap(
    fullHistory,
    currentConfig.quickPasteMode,
    currentConfig.shortcuts
  );

  const typeMeta = {
    url: { icon: Icons.link(12), label: 'Enlace' },
    email: { icon: Icons.mail(12), label: 'Email' },
    code: { icon: Icons.code(12), label: 'Código' },
    text: { icon: Icons.fileText(12), label: 'Texto' },
  };

  filteredHistory.forEach((item, idx) => {
    const card = document.createElement('div');
    const isSelected = idx === selectedIndex;
    const isCopied = copiedItemId === item.id;
    const isExpanded = expandedIds.has(item.id);
    const isLong = item.text.length > 220 || item.text.split('\n').length > 3;
    const quickShortcut = quickMap.get(item.id);
    const meta = typeMeta[item.type] || typeMeta.text;

    card.className = `hub-item-card${isSelected ? ' selected' : ''}${isCopied ? ' copied' : ''}`;
    card.dataset.index = String(idx);

    card.innerHTML = `
      <div class="hub-item-header">
        <div class="hub-item-meta-left">
          <span class="hub-item-badge">${meta.icon}<span>${meta.label}</span></span>
          ${quickShortcut ? `<span class="hub-shortcut-tag" title="Pegado rápido global">${escapeHtml(quickShortcut)}</span>` : ''}
          ${item.pinned ? `<span class="hub-pinned-tag">${Icons.pin(11, true)} Fijado</span>` : ''}
          ${isCopied ? `<span class="hub-copied-tag">${Icons.check(11)} Copiado</span>` : ''}
        </div>
        <div class="hub-item-meta-right">
          <span class="hub-item-time">${formatTimeAgo(item.timestamp)}</span>
          <div class="hub-card-tools${item.pinned ? ' has-pinned' : ''}">
            <button type="button" class="hub-tool-btn primary-tool btn-paste" title="Pegar en la ventana anterior">${Icons.paste(13)}</button>
            <button type="button" class="hub-tool-btn btn-ai" title="Abrir en Asistente IA">${Icons.sparkles(13)}</button>
            ${item.type === 'url' ? `<button type="button" class="hub-tool-btn btn-open-url" title="Abrir enlace en el navegador">${Icons.externalLink(13)}</button>` : ''}
            <button type="button" class="hub-tool-btn btn-pin${item.pinned ? ' pinned' : ''}" title="${item.pinned ? 'Quitar de fijados' : 'Fijar para conservar'}">${Icons.pin(13, Boolean(item.pinned))}</button>
            <button type="button" class="hub-tool-btn danger btn-delete" title="Eliminar del historial">${Icons.trash(13)}</button>
          </div>
        </div>
      </div>
      <div class="hub-item-body${item.type === 'code' ? ' code' : ''}${isExpanded ? ' expanded' : ''}">${escapeHtml(item.text)}</div>
      ${isLong ? `<button type="button" class="hub-expand-btn">${isExpanded ? 'Mostrar menos' : 'Ver completo'}</button>` : ''}
    `;

    // Clic en tarjeta -> seleccionar y copiar
    card.addEventListener('click', async (e) => {
      const target = e.target as HTMLElement;
      if (target.closest('button')) return;
      selectedIndex = idx;
      updateSelectionHighlight();
      await copyHistoryItem(item);
    });

    // Doble clic -> pegar directamente en la aplicación anterior
    card.addEventListener('dblclick', async (e) => {
      const target = e.target as HTMLElement;
      if (target.closest('button')) return;
      await pasteItemToPreviousApp(item.text);
    });

    card.querySelector('.btn-paste')?.addEventListener('click', async (e) => {
      e.stopPropagation();
      await pasteItemToPreviousApp(item.text);
    });

    card.querySelector('.btn-ai')?.addEventListener('click', async (e) => {
      e.stopPropagation();
      await invoke('open_hud_with_text', { text: item.text });
    });

    card.querySelector('.btn-open-url')?.addEventListener('click', async (e) => {
      e.stopPropagation();
      try {
        await openUrl(item.text);
      } catch {
        window.open(item.text, '_blank');
      }
    });

    card.querySelector('.btn-pin')?.addEventListener('click', async (e) => {
      e.stopPropagation();
      fullHistory = await ConfigService.togglePinHistoryItem(item.id);
      renderHistory();
      showToast(item.pinned ? 'Quitado de fijados' : 'Elemento fijado', 'success');
    });

    card.querySelector('.btn-delete')?.addEventListener('click', async (e) => {
      e.stopPropagation();
      fullHistory = await ConfigService.removeHistoryItem(item.id);
      renderHistory();
    });

    card.querySelector('.hub-expand-btn')?.addEventListener('click', (e) => {
      e.stopPropagation();
      if (expandedIds.has(item.id)) {
        expandedIds.delete(item.id);
      } else {
        expandedIds.add(item.id);
      }
      renderHistory();
    });

    historyContainer.appendChild(card);
  });
}

function updateSelectionHighlight() {
  const cards = historyContainer.querySelectorAll<HTMLDivElement>('.hub-item-card');
  cards.forEach((c, idx) => {
    const active = idx === selectedIndex;
    c.classList.toggle('selected', active);
    if (active) {
      c.scrollIntoView({ block: 'nearest' });
    }
  });
}

async function copyHistoryItem(item: HistoryItem) {
  await invoke('copy_to_clipboard', { text: item.text, suppressHistory: true });
  copiedItemId = item.id;
  if (copiedTimer) window.clearTimeout(copiedTimer);
  renderHistory();
  showToast('Copiado al portapapeles', 'success');
  copiedTimer = window.setTimeout(() => {
    copiedItemId = null;
    renderHistory();
  }, 1500);
}

async function pasteItemToPreviousApp(text: string) {
  try {
    await invoke('paste_from_hub', { text });
  } catch {
    await invoke('copy_to_clipboard', { text, suppressHistory: true });
    showToast('Copiado al portapapeles', 'success');
  }
}

// Settings & Shortcuts
async function populateSettingsUI() {
  apiKeyInput.value = currentConfig.geminiApiKey;
  themeSelect.value = currentConfig.theme;
  toneSelect.value = currentConfig.geminiTone;
  quickPasteModeSelect.value = currentConfig.quickPasteMode;
  autoReplaceCheck.checked = currentConfig.autoReplace;
  presentationModeCheck.checked = currentConfig.presentationMode;

  const rawModels = currentConfig.availableModels || [];
  currentAvailableModels = rawModels.filter((m) => isAllowedTextModel(m));
  if (currentAvailableModels.length !== rawModels.length) {
    await ConfigService.updateConfig({ availableModels: currentAvailableModels });
  }

  if (currentAvailableModels.length > 0) {
    renderModelOptions(currentAvailableModels, currentConfig.geminiModel);
  } else {
    modelSelect.innerHTML = '<option value="" disabled selected>Pulsa "Comprobar" para cargar los modelos...</option>';
    modelLimitsCard.style.display = 'none';
  }

  try {
    autostartCheck.checked = await isAutostartEnabled();
  } catch (e) {
    console.warn('Autostart check failed:', e);
  }

  renderShortcutsEditor();
}

function renderShortcutsEditor() {
  shortcutsList.innerHTML = '';

  SHORTCUT_FIELDS.forEach((field) => {
    const value = currentConfig.shortcuts[field.key] || '';
    const isRecording = recordingShortcutKey === field.key;

    const row = document.createElement('div');
    row.className = 'hub-shortcut-row';

    row.innerHTML = `
      <div class="hub-shortcut-info">
        <span class="hub-shortcut-name">${field.name}</span>
        <span class="hub-shortcut-desc">${field.desc}</span>
      </div>
      <div class="hub-shortcut-controls">
        <button type="button" class="hub-key-recorder${isRecording ? ' recording' : ''}${!value && !isRecording ? ' empty' : ''}">
          ${isRecording ? 'Pulsa teclas...' : value ? escapeHtml(value) : 'Sin asignar'}
        </button>
        ${field.optional && value ? `<button type="button" class="hub-key-clear-btn" title="Desactivar este atajo">${Icons.x(12)}</button>` : ''}
      </div>
    `;

    const recorderBtn = row.querySelector('.hub-key-recorder') as HTMLButtonElement;
    recorderBtn.addEventListener('click', () => {
      if (recordingShortcutKey === field.key) {
        cancelShortcutRecording();
      } else {
        recordingShortcutKey = field.key;
        renderShortcutsEditor();
      }
    });

    row.querySelector('.hub-key-clear-btn')?.addEventListener('click', async () => {
      cancelShortcutRecording();
      const nextShortcuts: ShortcutsConfig = {
        ...currentConfig.shortcuts,
        [field.key]: '',
      };
      await applyAndSaveShortcuts(nextShortcuts);
    });

    shortcutsList.appendChild(row);
  });
}

function cancelShortcutRecording() {
  if (recordingShortcutKey !== null) {
    recordingShortcutKey = null;
    renderShortcutsEditor();
  }
}

function eventToShortcutString(e: KeyboardEvent): string | null {
  const modifierKeys = new Set(['Control', 'Shift', 'Alt', 'Meta', 'OS', 'AltGraph']);
  if (modifierKeys.has(e.key)) return null;

  const mods: string[] = [];
  if (e.ctrlKey) mods.push('Ctrl');
  if (e.altKey) mods.push('Alt');
  if (e.shiftKey) mods.push('Shift');
  if (e.metaKey) mods.push('Win');

  if (mods.length === 0) {
    showShortcutStatus('Incluye al menos un modificador (Ctrl, Alt o Shift).', true);
    return null;
  }

  const keyName = mapCodeToKeyName(e.code, e.key);
  if (!keyName) {
    showShortcutStatus(`Tecla no compatible: ${e.code || e.key}`, true);
    return null;
  }

  return [...mods, keyName].join('+');
}

function mapCodeToKeyName(code: string, fallbackKey: string): string | null {
  if (code.startsWith('Key') && code.length === 4) return code.slice(3).toUpperCase();
  if (code.startsWith('Digit') && code.length === 6) return code.slice(5);
  if (/^F([1-9]|1[0-2])$/.test(code)) return code;
  if (code.startsWith('Numpad') && /^Numpad[0-9]$/.test(code)) return code;

  const map: Record<string, string> = {
    Space: 'Space',
    Enter: 'Enter',
    Tab: 'Tab',
    Backspace: 'Backspace',
    Delete: 'Delete',
    Insert: 'Insert',
    Home: 'Home',
    End: 'End',
    PageUp: 'PageUp',
    PageDown: 'PageDown',
    ArrowUp: 'Up',
    ArrowDown: 'Down',
    ArrowLeft: 'Left',
    ArrowRight: 'Right',
    Minus: '-',
    Equal: '=',
    BracketLeft: '[',
    BracketRight: ']',
    Semicolon: ';',
    Quote: "'",
    Comma: ',',
    Period: '.',
    Slash: '/',
    Backslash: '\\',
    Backquote: '`',
  };
  if (map[code]) return map[code];
  if (fallbackKey.length === 1 && /^[a-zA-Z0-9]$/.test(fallbackKey)) {
    return fallbackKey.toUpperCase();
  }
  return null;
}

async function applyAndSaveShortcuts(nextShortcuts: ShortcutsConfig) {
  try {
    await invoke('update_shortcuts', { shortcuts: nextShortcuts });
    currentConfig.shortcuts = nextShortcuts;
    await ConfigService.updateConfig({ shortcuts: nextShortcuts });
    await emit('shortcuts-changed', nextShortcuts);
    renderShortcutsEditor();
    renderQuickPasteHint();
    renderHistory();
    showShortcutStatus('Atajos actualizados correctamente.', false);
    showToast('Atajos guardados', 'success');
  } catch (err: any) {
    renderShortcutsEditor();
    const msg = typeof err === 'string' ? err : err?.message || 'No se pudo registrar el atajo.';
    showShortcutStatus(msg, true);
    showToast(msg, 'error');
  }
}

function showShortcutStatus(msg: string, isError: boolean) {
  shortcutsStatus.style.display = 'block';
  shortcutsStatus.style.color = isError ? 'var(--accent-red)' : 'var(--accent-green)';
  shortcutsStatus.textContent = msg;
  if (!isError) {
    window.setTimeout(() => {
      shortcutsStatus.style.display = 'none';
    }, 2500);
  }
}

async function saveAllSettings() {
  const apiKey = apiKeyInput.value.trim();
  const selectedModel = modelSelect.value;

  if (apiKey && !selectedModel) {
    modelsStatus.style.display = 'block';
    modelsStatus.style.color = 'var(--accent-red)';
    modelsStatus.textContent = 'Pulsa "Comprobar" y elige un modelo de Gemini antes de guardar.';
    return;
  }

  await ConfigService.updateConfig({
    geminiApiKey: apiKey,
    geminiModel: selectedModel || '',
    availableModels: currentAvailableModels,
    theme: themeSelect.value as AppConfig['theme'],
    geminiTone: toneSelect.value as AppConfig['geminiTone'],
    autoReplace: autoReplaceCheck.checked,
    presentationMode: presentationModeCheck.checked,
    quickPasteMode: quickPasteModeSelect.value as 'recent' | 'favorites',
  });

  currentConfig = await ConfigService.getConfig();
  updateHeaderStatus();
  updatePresentationUI();
  showToast('Ajustes guardados', 'success');
}

async function checkModels() {
  const apiKey = apiKeyInput.value.trim();
  if (!apiKey) {
    modelsStatus.style.display = 'block';
    modelsStatus.style.color = 'var(--accent-red)';
    modelsStatus.textContent = 'Introduce tu Gemini API Key antes de comprobar.';
    return;
  }

  checkModelsBtn.disabled = true;
  checkModelsBtn.textContent = 'Consultando...';
  modelsStatus.style.display = 'block';
  modelsStatus.style.color = 'var(--text-muted)';
  modelsStatus.textContent = 'Conectando con Google AI Studio...';

  try {
    const models = await GeminiService.getAvailableModels(apiKey);
    if (models.length > 0) {
      currentAvailableModels = models;
      const previousModel = modelSelect.value || currentConfig.geminiModel;
      renderModelOptions(models, previousModel);

      currentConfig.geminiApiKey = apiKey;
      currentConfig.geminiModel = modelSelect.value;
      currentConfig.availableModels = models;

      await ConfigService.updateConfig({
        geminiApiKey: apiKey,
        geminiModel: modelSelect.value,
        availableModels: models,
      });

      updateHeaderStatus();
      modelsStatus.style.color = 'var(--accent-green)';
      modelsStatus.textContent = `${models.length} modelos de texto disponibles.`;
    } else {
      modelsStatus.style.color = 'var(--accent-red)';
      modelsStatus.textContent = 'No se encontraron modelos de texto compatibles.';
    }
  } catch (err: any) {
    modelsStatus.style.color = 'var(--accent-red)';
    modelsStatus.textContent = err?.message || 'Error al comprobar los modelos.';
  } finally {
    checkModelsBtn.disabled = false;
    checkModelsBtn.innerHTML = `${Icons.search(13)}<span>Comprobar</span>`;
  }
}

function renderModelOptions(models: ModelLimitInfo[], selectedModelId?: string) {
  modelSelect.innerHTML = '';
  let foundSelected = false;

  models.forEach((m) => {
    const opt = document.createElement('option');
    opt.value = m.id;
    const star = m.isRecommended ? ' ★ (Recomendado)' : '';
    opt.textContent = `${m.displayName || m.id}${star} [${m.rpm} RPM / ${m.rpd} RPD]`;
    if (selectedModelId && m.id === selectedModelId) {
      opt.selected = true;
      foundSelected = true;
    }
    modelSelect.appendChild(opt);
  });

  if (!foundSelected && models.length > 0) {
    modelSelect.selectedIndex = 0;
  }

  renderModelLimits(modelSelect.value);
}

function renderModelLimits(modelId: string) {
  const model = currentAvailableModels.find((m) => m.id === modelId);
  if (!model) {
    modelLimitsCard.style.display = 'none';
    return;
  }

  modelLimitsCard.style.display = 'flex';
  const isPro = model.id.toLowerCase().includes('pro');
  const isFlash = model.id.toLowerCase().includes('flash');

  const inTokensStr =
    model.inputTokenLimit >= 1000000
      ? `${(model.inputTokenLimit / 1000000).toFixed(1)}M`
      : `${Math.round(model.inputTokenLimit / 1000)}k`;
  const outTokensStr = `${Math.round(model.outputTokenLimit / 1000)}k`;

  let note = '';
  if (isPro) {
    note =
      '<strong>Modelo Pro:</strong> En el nivel gratuito tiene <strong>2 RPM</strong> y <strong>50 peticiones/día</strong>. Para uso continuo se recomienda Flash.';
  } else if (isFlash) {
    note =
      '<strong>Modelo Flash (Recomendado):</strong> Respuesta muy rápida para atajos en tiempo real (<strong>15 RPM</strong> y hasta <strong>1.500 peticiones/día</strong> gratuitas).';
  } else {
    note = `Modelo con <strong>${model.rpm} RPM</strong> y <strong>${model.rpd} peticiones/día</strong>.`;
  }

  modelLimitsCard.innerHTML = `
    <div class="hub-limits-header">
      <span class="hub-limits-title">${Icons.bolt(13)} ${escapeHtml(model.displayName || model.id)}</span>
      <span class="hub-limits-tier-badge">Free Tier</span>
    </div>
    <div class="hub-limits-grid">
      <div class="hub-limit-stat">
        <div class="hub-limit-stat-val">${model.rpm} <span style="font-size:10px; font-weight:normal;">RPM</span></div>
        <div class="hub-limit-stat-lbl">Peticiones / Min</div>
      </div>
      <div class="hub-limit-stat">
        <div class="hub-limit-stat-val">${model.rpd.toLocaleString()} <span style="font-size:10px; font-weight:normal;">RPD</span></div>
        <div class="hub-limit-stat-lbl">Peticiones / Día</div>
      </div>
      <div class="hub-limit-stat">
        <div class="hub-limit-stat-val">${inTokensStr} <span style="font-size:10px; font-weight:normal;">tokens</span></div>
        <div class="hub-limit-stat-lbl">Contexto</div>
      </div>
    </div>
    <div class="hub-limits-details">
      <div>${note}</div>
      <div style="margin-top:4px; font-size:10.5px; opacity:0.85;">
        Salida máx: ${outTokensStr} tokens · TPM: ${(model.tpm / 1000).toLocaleString()}k/min
      </div>
    </div>
  `;
}

function showToast(message: string, type: 'success' | 'error' | 'info' = 'info') {
  const toast = document.createElement('div');
  toast.className = `toast ${type}`;
  const icon = type === 'success' ? Icons.check(13) : type === 'error' ? Icons.x(13) : '';
  toast.innerHTML = `${icon}<span>${escapeHtml(message)}</span>`;
  toastContainer.appendChild(toast);

  window.setTimeout(() => {
    toast.style.opacity = '0';
    toast.style.transition = 'opacity 0.16s ease';
    window.setTimeout(() => toast.remove(), 180);
  }, 2000);
}

function formatTimeAgo(timestamp: number): string {
  const diffSec = Math.floor((Date.now() - timestamp) / 1000);
  if (diffSec < 45) return 'Ahora';
  const diffMin = Math.floor(diffSec / 60);
  if (diffMin < 60) return `Hace ${diffMin} min`;
  const diffHours = Math.floor(diffMin / 60);
  if (diffHours < 24) return `Hace ${diffHours} h`;
  const diffDays = Math.floor(diffHours / 24);
  if (diffDays === 1) return 'Ayer';
  if (diffDays < 7) return `Hace ${diffDays} días`;
  return new Date(timestamp).toLocaleDateString('es-ES', { day: 'numeric', month: 'short' });
}

function escapeHtml(str: string): string {
  const div = document.createElement('div');
  div.textContent = str;
  return div.innerHTML;
}

function updateThemeIcon(theme: 'dark' | 'light') {
  themeToggleBtn.innerHTML = theme === 'dark' ? Icons.moon(14) : Icons.sun(14);
  themeToggleBtn.title = theme === 'dark' ? 'Cambiar a modo claro' : 'Cambiar a modo oscuro';
}

init();
