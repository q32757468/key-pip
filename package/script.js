globalThis.pipController ??= (() => {
  const documentKey = Array.from(crypto.getRandomValues(new Uint32Array(4))).join('-');
  const mediaEvents = ['loadedmetadata', 'loadeddata', 'playing', 'ended'];
  const candidates = new Set();
  let listEnabled = false;
  let video = null;
  let probedVideo = null;
  let watching = false;
  let switching = false;
  let videoWasConnected = false;
  let scanForReplacement = false;
  let playlistTimer = null;

  function isPlayable(element) {
    return element?.isConnected && element.readyState > HTMLMediaElement.HAVE_NOTHING &&
      element.videoWidth > 0 && !element.disablePictureInPicture;
  }

  function visibleArea(element) {
    const rect = element.getBoundingClientRect();
    const width = Math.max(0, Math.min(rect.right, innerWidth) - Math.max(rect.left, 0));
    const height = Math.max(0, Math.min(rect.bottom, innerHeight) - Math.max(rect.top, 0));
    return width * height;
  }

  function selectVideo(elements, excluded) {
    let best = null;
    for (const element of elements) {
      if (element === excluded || !isPlayable(element)) continue;
      const area = visibleArea(element);
      if (!best || area > best.area) best = { element, area };
    }
    return best;
  }

  function stopWatching() {
    if (!watching) return;
    watching = false;
    observer.disconnect();
    for (const event of mediaEvents) document.removeEventListener(event, onMediaEvent, true);
    clearTimeout(playlistTimer);
    playlistTimer = null;
    candidates.clear();
    scanForReplacement = false;
  }

  function updateWatching() {
    if (!listEnabled || document.pictureInPictureElement !== video || !video) {
      stopWatching();
    } else if (!watching) {
      watching = true;
      observer.observe(document, { subtree: true, childList: true });
      for (const event of mediaEvents) document.addEventListener(event, onMediaEvent, true);
    }
  }

  function onLeave(event) {
    if (event.currentTarget === video && !switching) stopWatching();
  }

  function track(element) {
    if (video !== element) {
      video?.removeEventListener('leavepictureinpicture', onLeave);
      video = element;
      video.addEventListener('leavepictureinpicture', onLeave);
    }
    videoWasConnected = element.isConnected;
    updateWatching();
  }

  function schedulePlaylistCheck() {
    if (playlistTimer !== null || switching) return;
    playlistTimer = setTimeout(followPlaylist, 32);
  }

  function onMediaEvent({ target: element, type }) {
    if (!(element instanceof HTMLVideoElement)) return;
    if (element === video) {
      if (type !== 'ended') return;
      scanForReplacement = true;
    } else if (isPlayable(element)) {
      candidates.add(element);
    } else {
      return;
    }
    schedulePlaylistCheck();
  }

  const observer = new MutationObserver(records => {
    if (document.pictureInPictureElement !== video) {
      stopWatching();
      return;
    }
    for (const record of records) {
      for (const node of record.addedNodes) {
        if (node instanceof HTMLVideoElement && isPlayable(node)) candidates.add(node);
        for (const element of node.firstElementChild ? node.querySelectorAll('video') : []) {
          if (isPlayable(element)) candidates.add(element);
        }
      }
    }
    if (videoWasConnected && !video.isConnected) scanForReplacement = true;
    videoWasConnected = video.isConnected;
    if (candidates.size || scanForReplacement) schedulePlaylistCheck();
  });

  async function followPlaylist() {
    playlistTimer = null;
    if (!watching || switching || document.pictureInPictureElement !== video) return;

    let best = selectVideo(candidates, video);
    if (!best?.area && scanForReplacement) {
      best = selectVideo(document.querySelectorAll('video'), video);
    }
    candidates.clear();
    scanForReplacement = false;
    if (!best?.area) return;
    const currentArea = video.isConnected ? visibleArea(video) : 0;
    if (best.area < currentArea && isPlayable(video) && !video.ended) return;

    switching = true;
    try {
      await open(best.element);
    } finally {
      switching = false;
      updateWatching();
      if (watching && (candidates.size || scanForReplacement)) schedulePlaylistCheck();
    }
  }

  async function open(element) {
    try {
      await element.requestPictureInPicture();
      if (document.pictureInPictureElement !== element) return false;
      track(element);
      return true;
    } catch {
      return false;
    }
  }

  async function control(key, command, list) {
    if (key !== documentKey) return null;
    const active = document.pictureInPictureElement;
    if (command === 'toggle' && active) {
      await document.exitPictureInPicture();
      return 'closed';
    }
    if (command === 'reopen' && active === video && active) return 'opened';

    const preferred = command === 'reopen' ? video : probedVideo?.deref();
    const element = isPlayable(preferred) ? preferred : selectVideo(document.querySelectorAll('video'))?.element;
    if (!element) return 'failed';
    if (list !== null) listEnabled = list;
    return await open(element) ? 'opened' : 'failed';
  }

  async function handleCommand(command, step) {
    const active = document.pictureInPictureElement;
    if (command === 'release') {
      stopWatching();
      const previous = video;
      previous?.removeEventListener('leavepictureinpicture', onLeave);
      video = null;
      previous?.pause();
      if (active && active === previous) await document.exitPictureInPicture();
      return;
    }
    if (!video || active !== video) return;

    switch (command) {
      case 'forward':
      case 'backward':
        video.currentTime = Math.max(0, video.currentTime + step);
        break;
      case 'volumeUp':
      case 'volumeDown':
        video.volume = Math.min(1, Math.max(0, video.volume + step));
        break;
      case 'play':
        if (video.paused) video.play().catch(() => {});
        else video.pause();
        break;
      case 'exit':
        await document.exitPictureInPicture();
        break;
    }
  }

  chrome.runtime.onMessage.addListener((message, sender, reply) => {
    if (message.documentKey !== documentKey) {
      reply(null);
      return;
    }
    handleCommand(message.command, message.step).then(() => reply(true), () => reply(false));
    return true;
  });

  chrome.storage.onChanged.addListener((changes, area) => {
    if (area !== 'local' || !changes.list || !video) return;
    listEnabled = changes.list.newValue ?? true;
    updateWatching();
  });

  return {
    control,
    probe() {
      if (!document.pictureInPictureEnabled) return null;
      const active = document.pictureInPictureElement;
      if (active) return { documentKey, active: true };
      const best = selectVideo(document.querySelectorAll('video'));
      probedVideo = best ? new WeakRef(best.element) : null;
      return best ? { documentKey, area: best.area } : null;
    },
  };
})();

globalThis.pipController.probe();
