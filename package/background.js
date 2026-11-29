importScripts('settings.js');

const targetStorage = chrome.storage.session ?? chrome.storage.local;
const actionStates = new Map();
const pendingClicks = new Set();
let target = null;
let settings = { ...DEFAULT_SETTINGS };
let transitions = Promise.resolve();
let settingsChanges = {};
let fileAccess;

const settingsReady = chrome.storage.local.get(DEFAULT_SETTINGS)
  .then(values => {
    settings = { ...values, ...settingsChanges };
    settingsChanges = null;
  })
  .catch(error => {
    settingsChanges = null;
    console.warn(error);
  });

const targetReady = targetStorage.get({ pipTarget: null })
  .then(values => { target = values.pipTarget; })
  .catch(console.warn);

function isScriptableUrl(value) {
  if (!value) return false;
  const url = new URL(value);
  if (url.protocol === 'file:') return true;
  if (url.protocol !== 'http:' && url.protocol !== 'https:') return false;
  return url.hostname !== 'chromewebstore.google.com' &&
    !(url.hostname === 'chrome.google.com' &&
      (url.pathname === '/webstore' || url.pathname.startsWith('/webstore/')));
}

function updateTabAction(tabId, url) {
  if (tabId == null) return;
  let enabled = isScriptableUrl(url);
  if (enabled && url.startsWith('file:')) {
    fileAccess ??= new Promise(resolve => chrome.extension.isAllowedFileSchemeAccess(resolve));
    enabled = fileAccess;
  }
  if (actionStates.get(tabId) === enabled) return;
  actionStates.set(tabId, enabled);
  Promise.resolve(enabled)
    .then(allowed => {
      if (actionStates.get(tabId) !== enabled) return;
      return allowed ? chrome.action.enable(tabId) : chrome.action.disable(tabId);
    })
    .catch(() => {
      if (actionStates.get(tabId) === enabled) actionStates.delete(tabId);
    });
}

async function syncTabActions() {
  for (const tab of await chrome.tabs.query({})) {
    updateTabAction(tab.id, tab.url);
  }
}

function runTransition(operation) {
  transitions = transitions.then(() => targetReady).then(operation).catch(console.warn);
}

async function setTarget(nextTarget) {
  target = nextTarget;
  await targetStorage.set({ pipTarget: nextTarget });
}

function sendToTarget(recipient, command, step) {
  const { tabId, frameId, documentId, documentKey } = recipient;
  const options = documentId ? { documentId } : { frameId };
  return new Promise(resolve => {
    chrome.tabs.sendMessage(tabId, { command, step, documentKey }, options, response => {
      resolve(chrome.runtime.lastError ? null : response);
    });
  });
}

function controlPipInPage(documentKey, command, list) {
  return globalThis.pipController?.control(documentKey, command, list);
}

function executePipCommand(recipient, command, list = null) {
  const { tabId, frameId, documentId, documentKey } = recipient;
  const injectionTarget = documentId ? { tabId, documentIds: [documentId] } : { tabId, frameIds: [frameId] };
  return chrome.scripting.executeScript({
    target: injectionTarget,
    func: controlPipInPage,
    args: [documentKey, command, list],
  }).then(([frame]) => frame?.result ?? null).catch(() => null);
}

function reopenTarget() {
  function reopen(recipient) {
    if (recipient && pendingClicks.size === 0) {
      executePipCommand(recipient, 'reopen');
    }
  }

  if (target) {
    reopen(target);
  } else {
    targetStorage.get({ pipTarget: null }, values => {
      if (!chrome.runtime.lastError) reopen(values.pipTarget);
    });
  }
}

function chooseFrame(tabId, frames) {
  let best;
  for (const frame of frames) {
    const candidate = frame.result;
    if (!candidate) continue;
    if (candidate.active) {
      best = frame;
      break;
    }
    if (!best || candidate.area > best.result.area) best = frame;
  }
  if (!best) return null;
  return {
    tabId,
    frameId: best.frameId,
    documentId: best.documentId ?? null,
    documentKey: best.result.documentKey,
  };
}

chrome.runtime.onInstalled.addListener(() => {
  chrome.storage.local.remove('targetTabId').catch(console.warn);
  syncTabActions().catch(console.warn);
});

chrome.runtime.onStartup.addListener(() => {
  if (!chrome.storage.session) runTransition(() => setTarget(null));
  syncTabActions().catch(console.warn);
});

chrome.storage.onChanged.addListener((changes, area) => {
  if (area !== 'local') return;
  for (const key of Object.keys(DEFAULT_SETTINGS)) {
    if (!changes[key]) continue;
    const value = changes[key].newValue ?? DEFAULT_SETTINGS[key];
    settings[key] = value;
    if (settingsChanges) settingsChanges[key] = value;
  }
});

chrome.action.onClicked.addListener(tab => {
  if (tab.id == null || !isScriptableUrl(tab.url)) return;
  const click = { tabId: tab.id, removed: false };
  pendingClicks.add(click);
  const probe = chrome.scripting.executeScript({
    target: { tabId: tab.id, allFrames: true },
    files: ['script.js'],
  }).catch(() => []);

  runTransition(async () => {
    try {
      const frames = await probe;
      const next = chooseFrame(tab.id, frames);
      if (!next || click.removed) return;
      await settingsReady;
      if (click.removed) return;
      const result = await executePipCommand(next, 'toggle', settings.list);
      if (result !== 'opened' || click.removed) return;

      const previous = target;
      await setTarget(next);
      if (previous && previous.documentKey !== next.documentKey) {
        await sendToTarget(previous, 'release');
      }
    } finally {
      pendingClicks.delete(click);
    }
  });
});

chrome.commands.onCommand.addListener(command => {
  if (command === 'reopen') {
    reopenTarget();
    return;
  }

  runTransition(async () => {
    if (!target) return;
    await settingsReady;
    let step = 0;
    if (command === 'forward' || command === 'backward') {
      step = normalizeSettingNumber(settings.time, DEFAULT_SETTINGS.time);
    } else if (command === 'volumeUp' || command === 'volumeDown') {
      step = normalizeSettingNumber(settings.volume, DEFAULT_SETTINGS.volume, 100) / 100;
    }
    if (command === 'backward' || command === 'volumeDown') step = -step;

    const result = await sendToTarget(target, command, step);
    if (result === null) await setTarget(null);
  });
});

chrome.tabs.onCreated.addListener(tab => updateTabAction(tab.id, tab.url));

chrome.tabs.onUpdated.addListener((tabId, changes, tab) => {
  if (changes.url !== undefined || changes.status === 'complete') {
    updateTabAction(tabId, tab.url);
  }
});

chrome.tabs.onRemoved.addListener(tabId => {
  actionStates.delete(tabId);
  for (const click of pendingClicks) {
    if (click.tabId === tabId) click.removed = true;
  }
  runTransition(async () => {
    if (target?.tabId === tabId) await setTarget(null);
  });
});
