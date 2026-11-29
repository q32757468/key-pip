const timeInput = document.querySelector('#time');
const volumeInput = document.querySelector('#volume');
const listInput = document.querySelector('#list');
const saveButton = document.querySelector('#ok');
const saveStatus = document.querySelector('#save-status');
const saveError = document.querySelector('#save-error');

const commandSelect = document.querySelector('#edge-command');
const shortcutInput = document.querySelector('#edge-shortcut');
const clearShortcutButton = document.querySelector('#clear-shortcut');
const shortcutHint = document.querySelector('#shortcut-hint');
const generatedCommandBox = document.querySelector('#generated-command');
const openExtensionsButton = document.querySelector('#open-extensions');
const copyCommandButton = document.querySelector('#copy-command');
const copyStatus = document.querySelector('#copy-status');

const isMac = /Mac|iPhone|iPad|iPod/i.test(
  navigator.userAgentData?.platform || navigator.platform || navigator.userAgent
);

const COMMAND_FALLBACKS = [
  { name: '_execute_action', i18nKey: 'executeAction' },
  { name: 'backward', i18nKey: 'backward' },
  { name: 'forward', i18nKey: 'forward' },
  { name: 'play', i18nKey: 'playPause' },
  { name: 'volumeUp', i18nKey: 'volumeUp' },
  { name: 'volumeDown', i18nKey: 'volumeDown' },
  { name: 'reopen', i18nKey: 'reopen' },
  { name: 'exit', i18nKey: 'exit' },
];

const MODIFIER_KEYS = new Set([
  'Control', 'Alt', 'Shift', 'Meta', 'AltGraph', 'OS', 'Fn', 'FnLock', 'Super', 'Hyper',
]);

const MODIFIER_CODES = new Set([
  'ControlLeft', 'ControlRight', 'AltLeft', 'AltRight',
  'ShiftLeft', 'ShiftRight', 'MetaLeft', 'MetaRight', 'OSLeft', 'OSRight',
]);

const CODE_TO_KEY = {
  ArrowLeft: 'Left',
  ArrowRight: 'Right',
  ArrowUp: 'Up',
  ArrowDown: 'Down',
  Space: 'Space',
  Comma: 'Comma',
  Period: 'Period',
  Insert: 'Insert',
  Delete: 'Delete',
  Home: 'Home',
  End: 'End',
  PageUp: 'PageUp',
  PageDown: 'PageDown',
  Tab: 'Tab',
  Enter: 'Enter',
  NumpadEnter: 'Enter',
  Backspace: 'Backspace',
  Escape: 'Escape',
  Minus: 'Minus',
  Equal: 'Equal',
  BracketLeft: 'BracketLeft',
  BracketRight: 'BracketRight',
  Backslash: 'Backslash',
  Semicolon: 'Semicolon',
  Quote: 'Quote',
  Backquote: 'Backquote',
  Slash: 'Slash',
  MediaPlayPause: 'MediaPlayPause',
  MediaStop: 'MediaStop',
  MediaTrackNext: 'MediaNextTrack',
  MediaTrackPrevious: 'MediaPrevTrack',
  NumpadAdd: 'Plus',
  NumpadSubtract: 'Minus',
  NumpadMultiply: 'Multiply',
  NumpadDivide: 'Divide',
  NumpadDecimal: 'Period',
};

let capturedShortcut = '';
let saveStatusTimer = null;
let copyStatusTimer = null;

function t(key, fallback = '') {
  return chrome.i18n?.getMessage(key) || fallback;
}

function applyTranslations() {
  for (const element of document.querySelectorAll('[data-i18n]')) {
    const message = t(element.dataset.i18n);
    if (message) element.textContent = message;
  }
  for (const element of document.querySelectorAll('[data-i18n-placeholder]')) {
    const message = t(element.dataset.i18nPlaceholder);
    if (message) element.placeholder = message;
  }
}

function showStorageError(error) {
  console.warn(error);
  saveStatus.hidden = true;
  saveError.textContent = t('storage_error', 'Settings storage is unavailable.');
  saveError.hidden = false;
}

function showSavedFeedback() {
  clearTimeout(saveStatusTimer);
  saveError.hidden = true;
  saveStatus.textContent = t('saved', 'Saved');
  saveStatus.hidden = false;
  saveStatusTimer = setTimeout(() => {
    saveStatus.hidden = true;
  }, 2000);
}

function setShortcutHint(message = '', tone = '') {
  shortcutHint.textContent = message;
  shortcutHint.className = tone ? `hint ${tone}` : 'hint';
}

function getModifiers(event) {
  const modifiers = [];
  if (event.ctrlKey) modifiers.push(isMac ? 'MacCtrl' : 'Ctrl');
  if (event.altKey) modifiers.push('Alt');
  if (event.shiftKey) modifiers.push('Shift');
  if (event.metaKey) modifiers.push('Command');
  return modifiers;
}

function resolveMainKey(event) {
  if (MODIFIER_KEYS.has(event.key) || MODIFIER_CODES.has(event.code)) return null;
  if (CODE_TO_KEY[event.code]) return CODE_TO_KEY[event.code];
  if (/^[a-zA-Z]$/.test(event.key)) return event.key.toUpperCase();
  if (/^Key([A-Z])$/.test(event.code)) return event.code.slice(3);
  if (/^[0-9]$/.test(event.key)) return event.key;
  if (/^(?:Digit|Numpad)([0-9])$/.test(event.code)) return event.code.replace(/^(?:Digit|Numpad)/, '');
  if (/^F([1-9]|1[0-9]|2[0-4])$/i.test(event.key)) return event.key.toUpperCase();
  if (/^F([1-9]|1[0-9]|2[0-4])$/i.test(event.code)) return event.code.toUpperCase();
  if (event.key === ' ') return 'Space';
  if (event.key === ',') return 'Comma';
  if (event.key === '.') return 'Period';
  if (event.key && !['Unidentified', 'Process', 'Dead'].includes(event.key)) {
    return event.key.length === 1 ? event.key.toUpperCase() : event.key;
  }
  return event.code || null;
}

function buildUpdateCommand(extensionId, commandName, keybinding) {
  return [
    'chrome.developerPrivate.updateExtensionCommand({',
    `  extensionId: ${JSON.stringify(extensionId)},`,
    `  commandName: ${JSON.stringify(commandName)},`,
    `  keybinding: ${JSON.stringify(keybinding)}`,
    '})',
  ].join('\n');
}

function updateGeneratedCommand() {
  const commandName = commandSelect.value;
  if (!commandName || !capturedShortcut) {
    generatedCommandBox.textContent = t(
      'generated_command_placeholder',
      '// Select a command and capture a shortcut above to generate the command'
    );
    generatedCommandBox.classList.add('is-empty');
    copyCommandButton.disabled = true;
    return;
  }

  const extensionId = chrome.runtime?.id || '<EXTENSION_ID>';
  generatedCommandBox.textContent = buildUpdateCommand(extensionId, commandName, capturedShortcut);
  generatedCommandBox.classList.remove('is-empty');
  copyCommandButton.disabled = false;
}

async function copyText(text) {
  if (navigator.clipboard?.writeText) {
    try {
      await navigator.clipboard.writeText(text);
      return true;
    } catch {
      // Fallback below handles embedded options dialogs that restrict Clipboard API.
    }
  }

  const textarea = document.createElement('textarea');
  textarea.value = text;
  textarea.setAttribute('readonly', '');
  textarea.style.position = 'fixed';
  textarea.style.opacity = '0';
  document.body.append(textarea);
  textarea.select();
  const copied = document.execCommand('copy');
  textarea.remove();
  return copied;
}

function showCopyFeedback(message, isError = false) {
  clearTimeout(copyStatusTimer);
  copyStatus.textContent = message;
  copyStatus.classList.toggle('is-error', isError);
  copyStatus.hidden = false;
  copyStatusTimer = setTimeout(() => {
    copyStatus.hidden = true;
  }, 3000);
}

function renderCommandOptions(items, selectedName = '') {
  commandSelect.replaceChildren();
  for (const item of items) {
    const option = document.createElement('option');
    option.value = item.name;
    option.textContent = `${item.label} (${item.name})`;
    commandSelect.append(option);
  }
  if (selectedName && items.some(item => item.name === selectedName)) {
    commandSelect.value = selectedName;
  }
}

function buildCommandItems(registered = []) {
  const byName = new Map(registered.map(command => [command.name, command]));
  const items = [];

  for (const fallback of COMMAND_FALLBACKS) {
    const command = byName.get(fallback.name);
    byName.delete(fallback.name);
    items.push({
      name: fallback.name,
      label: command?.description || t(fallback.i18nKey, fallback.name),
    });
  }

  for (const command of byName.values()) {
    items.push({
      name: command.name,
      label: command.description || command.name,
    });
  }

  return items;
}

async function loadCommands() {
  renderCommandOptions(buildCommandItems());
  if (!chrome.commands?.getAll) return;

  try {
    const registered = await chrome.commands.getAll();
    renderCommandOptions(buildCommandItems(registered), commandSelect.value);
  } catch (error) {
    console.warn(error);
  }
}

applyTranslations();
loadCommands().then(updateGeneratedCommand);

chrome.storage.local.get(DEFAULT_SETTINGS).then(values => {
  timeInput.value = normalizeSettingNumber(values.time, DEFAULT_SETTINGS.time);
  volumeInput.value = normalizeSettingNumber(values.volume, DEFAULT_SETTINGS.volume, 100);
  listInput.checked = Boolean(values.list ?? DEFAULT_SETTINGS.list);
  saveButton.disabled = false;
}).catch(showStorageError);

saveButton.addEventListener('click', async () => {
  const time = normalizeSettingNumber(timeInput.value, DEFAULT_SETTINGS.time);
  const volume = normalizeSettingNumber(volumeInput.value, DEFAULT_SETTINGS.volume, 100);
  timeInput.value = time;
  volumeInput.value = volume;
  saveError.hidden = true;
  saveStatus.hidden = true;
  saveButton.disabled = true;
  saveButton.textContent = t('saving', 'saving...');

  try {
    await chrome.storage.local.set({ time, volume, list: listInput.checked });
    showSavedFeedback();
  } catch (error) {
    showStorageError(error);
  } finally {
    saveButton.textContent = t('ok', 'ok');
    saveButton.disabled = false;
  }
});

document.querySelector('#shortcut').addEventListener('click', () => {
  chrome.tabs.create({ url: 'chrome://extensions/shortcuts' });
});

openExtensionsButton.addEventListener('click', () => {
  chrome.tabs.create({ url: 'chrome://extensions' });
});

commandSelect.addEventListener('change', () => {
  copyStatus.hidden = true;
  updateGeneratedCommand();
});

shortcutInput.addEventListener('keydown', event => {
  const modifiers = getModifiers(event);
  if (event.key === 'Tab' && modifiers.length === 0) return;

  event.preventDefault();
  event.stopPropagation();
  if (event.repeat) return;

  const mainKey = resolveMainKey(event);
  if (mainKey === null) {
    if (modifiers.length > 0) {
      shortcutInput.value = `${modifiers.join('+')}+...`;
      setShortcutHint();
    }
    return;
  }

  if (modifiers.length === 0) {
    shortcutInput.value = capturedShortcut;
    setShortcutHint(
      t('shortcut_need_modifier', 'Must include a modifier key (Ctrl / Alt / Shift / Command) + any key'),
      'is-error'
    );
    return;
  }

  capturedShortcut = `${modifiers.join('+')}+${mainKey}`;
  shortcutInput.value = capturedShortcut;
  copyStatus.hidden = true;
  setShortcutHint(
    t('shortcut_ready_hint', 'Shortcut captured. Copy the command below and run it manually.'),
    'is-success'
  );
  updateGeneratedCommand();
});

function restoreShortcutDisplay() {
  if (shortcutInput.value !== capturedShortcut) {
    shortcutInput.value = capturedShortcut;
  }
}

shortcutInput.addEventListener('keyup', restoreShortcutDisplay);
shortcutInput.addEventListener('blur', restoreShortcutDisplay);

clearShortcutButton.addEventListener('click', () => {
  capturedShortcut = '';
  shortcutInput.value = '';
  copyStatus.hidden = true;
  setShortcutHint();
  updateGeneratedCommand();
  shortcutInput.focus();
});

copyCommandButton.addEventListener('click', async () => {
  if (!capturedShortcut) return;
  const copied = await copyText(generatedCommandBox.textContent);
  if (copied) {
    showCopyFeedback(t('copied', 'Copied!'));
  } else {
    showCopyFeedback(t('copy_failed', 'Copy failed.'), true);
  }
});
