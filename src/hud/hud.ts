import { listen, emit } from '@tauri-apps/api/event';
import { invoke } from '@tauri-apps/api/core';
import { GeminiService } from '../services/gemini';
import { Tone } from '../services/prompts';
import { TextTransformers } from '../services/transformers';
import { ConfigService, ShortcutsConfig } from '../services/config';
import { Icons } from '../utils/icons';

let sourceText = '';
let currentResult = '';
let currentAction = 'translate';
let currentTone: Tone = 'professional';
let isSpeaking = false;
let showSourcePreview = false;
let currentShortcuts: ShortcutsConfig;

const hudBrandBadge = document.getElementById('hudBrandBadge') as HTMLDivElement;
const hudContent = document.getElementById('hudContent') as HTMLDivElement;
const sourcePreview = document.getElementById('sourcePreview') as HTMLDivElement;
const sourceToggleBtn = document.getElementById('sourceToggleBtn') as HTMLButtonElement;
const explainBox = document.getElementById('explainBox') as HTMLDivElement;
const textStats = document.getElementById('textStats') as HTMLSpanElement;
const statusIndicator = document.getElementById('statusIndicator') as HTMLSpanElement;
const tonesRow = document.getElementById('tonesRow') as HTMLDivElement;
const tonesGroup = document.getElementById('tonesGroup') as HTMLDivElement;
const copyBtn = document.getElementById('copyBtn') as HTMLButtonElement;
const listenBtn = document.getElementById('listenBtn') as HTMLButtonElement;
const explainBtn = document.getElementById('explainBtn') as HTMLButtonElement;
const replaceBtn = document.getElementById('replaceBtn') as HTMLButtonElement;
const themeToggleBtn = document.getElementById('themeToggleBtn') as HTMLButtonElement;
const closeBtn = document.getElementById('closeBtn') as HTMLButtonElement;
const tabButtons = document.querySelectorAll<HTMLButtonElement>('.hud-tab-btn');
const tonePills = document.querySelectorAll<HTMLButtonElement>('.hud-tone-pill');

async function init() {
  injectIcons();

  const config = await ConfigService.getConfig();
  currentTone = config.geminiTone;
  currentShortcuts = config.shortcuts;
  updateTonePillUI();

  const resolved = ConfigService.applyTheme(config.theme);
  updateThemeIcon(resolved);

  renderEmptyManualState();

  themeToggleBtn.addEventListener('click', async () => {
    const currentResolved = document.documentElement.getAttribute('data-theme') || 'dark';
    const newTheme = currentResolved === 'dark' ? 'light' : 'dark';
    await ConfigService.updateConfig({ theme: newTheme });
    ConfigService.applyTheme(newTheme);
    updateThemeIcon(newTheme);
    await emit('theme-changed', { theme: newTheme });
  });

  await listen<{ text: string }>('trigger-hud', (event) => {
    handleNewText(event.payload?.text || '');
  });

  await listen<{ theme: 'dark' | 'light' | 'system' }>('theme-changed', (event) => {
    if (event.payload?.theme) {
      const applied = ConfigService.applyTheme(event.payload.theme);
      updateThemeIcon(applied);
    }
  });

  await listen<ShortcutsConfig>('shortcuts-changed', (event) => {
    if (event.payload) {
      currentShortcuts = event.payload;
      if (!sourceText.trim()) {
        renderEmptyManualState();
      }
    }
  });

  sourceToggleBtn.addEventListener('click', () => {
    showSourcePreview = !showSourcePreview;
    updateSourcePreview();
  });

  tabButtons.forEach((btn) => {
    btn.addEventListener('click', () => {
      const action = btn.dataset.action;
      if (action && action !== currentAction) {
        selectAction(action);
      }
    });
  });

  tonePills.forEach((pill) => {
    pill.addEventListener('click', () => {
      const tone = pill.dataset.tone as Tone;
      if (tone && tone !== currentTone) {
        currentTone = tone;
        updateTonePillUI();
        if (currentAction === 'translate' && sourceText.trim()) {
          executeCurrentAction();
        }
      }
    });
  });

  copyBtn.addEventListener('click', copyResult);

  listenBtn.addEventListener('click', toggleTTS);

  explainBtn.addEventListener('click', async () => {
    if (!sourceText.trim()) return;
    explainBox.style.display = 'block';
    explainBox.innerHTML = `<div class="hud-explain-header"><span>${Icons.lightbulb(12)} Analizando contexto...</span></div>`;
    try {
      const explanation = await GeminiService.explain(sourceText);
      explainBox.innerHTML = `
        <div class="hud-explain-header">
          <span>${Icons.lightbulb(12)} Contexto y matices</span>
          <button type="button" class="hud-explain-close" id="closeExplainBtn" title="Ocultar explicación">${Icons.x(12)}</button>
        </div>
        <div>${escapeHtml(explanation)}</div>
      `;
      document.getElementById('closeExplainBtn')?.addEventListener('click', () => {
        explainBox.style.display = 'none';
      });
    } catch (e: any) {
      explainBox.innerHTML = `
        <div class="hud-explain-header">
          <span>Error</span>
          <button type="button" class="hud-explain-close" id="closeExplainBtn">${Icons.x(12)}</button>
        </div>
        <div style="color:var(--accent-red);">${escapeHtml(e?.message || 'Error al explicar.')}</div>
      `;
      document.getElementById('closeExplainBtn')?.addEventListener('click', () => {
        explainBox.style.display = 'none';
      });
    }
  });

  replaceBtn.addEventListener('click', replaceInActiveApp);

  closeBtn.addEventListener('click', async (e) => {
    e.preventDefault();
    e.stopPropagation();
    stopTTS();
    await invoke('hide_hud');
  });

  window.addEventListener('blur', () => {
    stopTTS();
    invoke('hide_hud');
  });

  window.addEventListener('keydown', async (e) => {
    if (e.key === 'Escape') {
      stopTTS();
      await invoke('hide_hud');
      return;
    }

    const isTextarea = document.activeElement?.tagName === 'TEXTAREA';

    if ((e.ctrlKey || e.metaKey) && e.key === 'Enter') {
      e.preventDefault();
      if (isTextarea && !currentResult) {
        const textarea = document.getElementById('hudManualInput') as HTMLTextAreaElement | null;
        if (textarea?.value.trim()) {
          handleNewText(textarea.value.trim());
        }
      } else if (currentResult) {
        await replaceInActiveApp();
      }
      return;
    }

    if ((e.ctrlKey || e.metaKey) && e.shiftKey && e.key.toLowerCase() === 'c') {
      e.preventDefault();
      await copyResult();
      return;
    }

    if (!isTextarea && !e.ctrlKey && !e.altKey && !e.metaKey) {
      const actions = ['translate', 'makeNative', 'smartReply', 'code', 'summarize', 'proofread'];
      const num = parseInt(e.key, 10);
      if (num >= 1 && num <= actions.length) {
        selectAction(actions[num - 1]);
      }
    }
  });
}

function injectIcons() {
  hudBrandBadge.innerHTML = `${Icons.bolt(12)}<span>AI</span>`;
  closeBtn.innerHTML = Icons.x(15);

  const tabMeta: Record<string, { icon: string; label: string }> = {
    translate: { icon: Icons.globe(12), label: 'Traducir' },
    makeNative: { icon: Icons.sparkles(12), label: 'Nativo' },
    smartReply: { icon: Icons.message(12), label: 'Respuestas' },
    code: { icon: Icons.bug(12), label: 'Código' },
    summarize: { icon: Icons.alignLeft(12), label: 'TL;DR' },
    proofread: { icon: Icons.checkCheck(12), label: 'Corrector' },
  };

  tabButtons.forEach((btn) => {
    const action = btn.dataset.action || '';
    const meta = tabMeta[action];
    if (meta) {
      btn.innerHTML = `${meta.icon}<span>${meta.label}</span>`;
    }
  });

  copyBtn.innerHTML = `${Icons.copy(12)}<span>Copiar</span>`;
  listenBtn.innerHTML = `${Icons.volume(12)}<span>Escuchar</span>`;
  explainBtn.innerHTML = `${Icons.lightbulb(12)}<span>Explicar</span>`;
  replaceBtn.innerHTML = `${Icons.replace(12)}<span>Reemplazar</span>`;
}

function selectAction(action: string) {
  currentAction = action;
  tabButtons.forEach((b) => b.classList.toggle('active', b.dataset.action === action));
  updateSubheaderVisibility();
  if (sourceText.trim()) {
    executeCurrentAction();
  }
}

function updateSubheaderVisibility() {
  const showTones = currentAction === 'translate';
  const hasSource = sourceText.trim().length > 0;
  tonesGroup.style.display = showTones ? 'flex' : 'none';
  tonesRow.style.display = showTones || hasSource ? 'flex' : 'none';
}

function handleNewText(text: string) {
  sourceText = text;
  currentResult = '';
  explainBox.style.display = 'none';
  showSourcePreview = false;
  updateStats(text);
  updateSourcePreview();
  updateSubheaderVisibility();
  executeCurrentAction();
}

function updateSourcePreview() {
  const hasSource = sourceText.trim().length > 0;
  sourceToggleBtn.style.display = hasSource ? 'inline-flex' : 'none';
  sourceToggleBtn.innerHTML = showSourcePreview
    ? `${Icons.chevronUp(11)}<span>Ocultar original</span>`
    : `${Icons.chevronDown(11)}<span>Ver original</span>`;

  if (hasSource && showSourcePreview) {
    sourcePreview.style.display = 'block';
    sourcePreview.textContent = sourceText;
  } else {
    sourcePreview.style.display = 'none';
  }
}

function renderEmptyManualState() {
  currentResult = '';
  sourceToggleBtn.style.display = 'none';
  sourcePreview.style.display = 'none';
  explainBox.style.display = 'none';
  updateSubheaderVisibility();
  statusIndicator.textContent = 'Listo para escribir';

  const hudKey = currentShortcuts?.openHud || 'Alt+T';
  const hubKey = currentShortcuts?.openHub || 'Alt+Shift+V';

  hudContent.innerHTML = `
    <div class="hud-manual-box">
      <textarea
        id="hudManualInput"
        class="hud-manual-textarea"
        placeholder="Escribe o pega texto aquí para procesarlo, o selecciona texto en cualquier app y pulsa ${escapeHtml(hudKey)}..."
      ></textarea>
      <div class="hud-manual-footer">
        <span>Historial: <strong>${escapeHtml(hubKey)}</strong> · Procesar: <strong>Ctrl+Enter</strong></span>
        <button type="button" class="hud-manual-submit" id="hudManualSubmitBtn">${Icons.send(11)}<span>Procesar</span></button>
      </div>
    </div>
  `;

  const textarea = document.getElementById('hudManualInput') as HTMLTextAreaElement;
  const submitBtn = document.getElementById('hudManualSubmitBtn') as HTMLButtonElement;

  textarea.addEventListener('input', () => {
    updateStats(textarea.value);
  });

  submitBtn.addEventListener('click', () => {
    const val = textarea.value.trim();
    if (val) {
      handleNewText(val);
    }
  });

  window.setTimeout(() => textarea.focus(), 30);
}

async function executeCurrentAction() {
  if (!sourceText || !sourceText.trim()) {
    renderEmptyManualState();
    return;
  }

  stopTTS();
  setLoading('Consultando a Gemini...');

  try {
    let result = '';
    switch (currentAction) {
      case 'translate':
        result = await GeminiService.translate(sourceText, currentTone);
        hudContent.textContent = result;
        break;
      case 'makeNative':
        result = await GeminiService.makeNative(sourceText);
        hudContent.textContent = result;
        break;
      case 'smartReply':
        result = await GeminiService.smartReply(sourceText);
        renderSmartReply(result);
        break;
      case 'code':
        result = await GeminiService.explainCodeError(sourceText);
        hudContent.textContent = result;
        break;
      case 'summarize':
        result = await GeminiService.summarize(sourceText);
        hudContent.textContent = result;
        break;
      case 'proofread':
        result = await GeminiService.proofread(sourceText);
        hudContent.textContent = result;
        break;
    }

    if (currentAction !== 'smartReply') {
      currentResult = result;
    }
    statusIndicator.textContent = 'Listo';

    const config = await ConfigService.getConfig();
    if (config.autoReplace && currentAction === 'translate' && currentResult) {
      await invoke('replace_text_in_active_app', { text: currentResult });
    }
  } catch (err: any) {
    showError(err?.message || 'Error al procesar la solicitud.');
  }
}

function renderSmartReply(rawOutput: string) {
  const rawOptions = rawOutput.split(/Option \d+:/i).map((s) => s.trim()).filter(Boolean);
  if (rawOptions.length === 0) {
    hudContent.textContent = rawOutput;
    currentResult = rawOutput;
    return;
  }

  hudContent.innerHTML = '';
  const labels = [
    'Opción 1 · Positiva / Agradecer',
    'Opción 2 · Solicitar detalles',
    'Opción 3 · Alternativa / Declinar',
  ];

  const cleanedOptions = rawOptions.map((opt) =>
    opt
      .replace(/^[\s\r\n\-\*\•\d\.\)]+/g, '')
      .replace(/^["'«“]|["'»”]$/g, '')
      .replace(/\s+/g, ' ')
      .trim()
  );

  cleanedOptions.forEach((optText, index) => {
    const card = document.createElement('div');
    card.className = `hud-reply-card ${index === 0 ? 'selected' : ''}`;
    card.innerHTML = `
      <div class="hud-reply-label">${labels[index] || `Opción ${index + 1}`}</div>
      <div class="hud-reply-text">${escapeHtml(optText)}</div>
    `;

    card.addEventListener('click', () => {
      document.querySelectorAll('.hud-reply-card').forEach((c) => c.classList.remove('selected'));
      card.classList.add('selected');
      currentResult = optText;
      statusIndicator.textContent = `Opción ${index + 1} seleccionada`;
    });

    card.addEventListener('dblclick', async () => {
      currentResult = optText;
      await replaceInActiveApp();
    });

    hudContent.appendChild(card);
  });

  currentResult = cleanedOptions[0] || '';
}

async function copyResult() {
  if (!currentResult) return;
  try {
    await invoke('copy_to_clipboard', { text: currentResult, suppressHistory: false });
    showFeedback(copyBtn, `${Icons.check(12)}<span>Copiado</span>`, `${Icons.copy(12)}<span>Copiar</span>`);
  } catch {
    await navigator.clipboard.writeText(currentResult);
    showFeedback(copyBtn, `${Icons.check(12)}<span>Copiado</span>`, `${Icons.copy(12)}<span>Copiar</span>`);
  }
}

async function replaceInActiveApp() {
  if (!currentResult) return;
  statusIndicator.textContent = 'Reemplazando...';
  try {
    await invoke('replace_text_in_active_app', { text: currentResult });
  } catch (e: any) {
    showError(e?.message || 'Error al auto-reemplazar.');
  }
}

function setLoading(msg: string) {
  hudContent.innerHTML = `<div class="hud-loading pulsing">${escapeHtml(msg)}</div>`;
  statusIndicator.textContent = 'Procesando...';
}

function showError(msg: string) {
  hudContent.innerHTML = `<div class="hud-error">${escapeHtml(msg)}</div>`;
  statusIndicator.textContent = 'Error';
}

function updateStats(text: string) {
  const stats = TextTransformers.getStats(text);
  textStats.textContent = `${stats.words} palabras · ${stats.chars} caracteres`;
}

function updateTonePillUI() {
  tonePills.forEach((p) => {
    p.classList.toggle('active', p.dataset.tone === currentTone);
  });
}

function showFeedback(btn: HTMLButtonElement, tempHtml: string, restoreHtml: string) {
  btn.innerHTML = tempHtml;
  window.setTimeout(() => {
    btn.innerHTML = restoreHtml;
  }, 1400);
}

function toggleTTS() {
  if (isSpeaking) {
    stopTTS();
    return;
  }

  const textToRead = currentResult || sourceText;
  if (!textToRead) return;

  const isSpanish =
    /[áéíóúñ¿¡]/i.test(textToRead) || /\b(el|la|los|las|de|que|por|para|con)\b/i.test(textToRead);
  const utterance = new SpeechSynthesisUtterance(textToRead);
  utterance.lang = isSpanish ? 'es-ES' : 'en-US';

  utterance.onstart = () => {
    isSpeaking = true;
    listenBtn.classList.add('speaking');
    listenBtn.innerHTML = `${Icons.stop(12)}<span>Parar</span>`;
  };

  utterance.onend = utterance.onerror = () => {
    stopTTS();
  };

  window.speechSynthesis.speak(utterance);
}

function stopTTS() {
  if (window.speechSynthesis.speaking) {
    window.speechSynthesis.cancel();
  }
  isSpeaking = false;
  listenBtn.classList.remove('speaking');
  listenBtn.innerHTML = `${Icons.volume(12)}<span>Escuchar</span>`;
}

function updateThemeIcon(theme: 'dark' | 'light') {
  themeToggleBtn.innerHTML = theme === 'dark' ? Icons.moon(14) : Icons.sun(14);
  themeToggleBtn.title = theme === 'dark' ? 'Cambiar a modo claro' : 'Cambiar a modo oscuro';
}

function escapeHtml(str: string): string {
  const div = document.createElement('div');
  div.textContent = str;
  return div.innerHTML;
}

init();
