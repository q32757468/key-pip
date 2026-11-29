const timeInput = document.querySelector('#time');
const volumeInput = document.querySelector('#volume');
const listInput = document.querySelector('#list');
const saveButton = document.querySelector('#ok');
const saveError = document.querySelector('#save-error');

function showStorageError(error) {
  console.warn(error);
  saveError.textContent = chrome.i18n.getMessage('storage_error');
  saveError.hidden = false;
}

chrome.storage.local.get(DEFAULT_SETTINGS).then(values => {
  timeInput.value = normalizeSettingNumber(values.time, DEFAULT_SETTINGS.time);
  volumeInput.value = normalizeSettingNumber(values.volume, DEFAULT_SETTINGS.volume, 100);
  listInput.checked = values.list;
  saveButton.disabled = false;
}).catch(showStorageError);

saveButton.addEventListener('click', async () => {
  const time = normalizeSettingNumber(timeInput.value, DEFAULT_SETTINGS.time);
  const volume = normalizeSettingNumber(volumeInput.value, DEFAULT_SETTINGS.volume, 100);
  timeInput.value = time;
  volumeInput.value = volume;
  saveError.hidden = true;
  saveButton.disabled = true;
  saveButton.textContent = chrome.i18n.getMessage('saving');

  try {
    await chrome.storage.local.set({ time, volume, list: listInput.checked });
  } catch (error) {
    showStorageError(error);
  } finally {
    saveButton.textContent = chrome.i18n.getMessage('ok');
    saveButton.disabled = false;
  }
});

document.querySelector('#shortcut').addEventListener('click', () => {
  chrome.tabs.create({ url: 'chrome://extensions/shortcuts' });
});

for (const element of document.querySelectorAll('[data-i18n]')) {
  element.textContent = chrome.i18n.getMessage(element.dataset.i18n);
}
