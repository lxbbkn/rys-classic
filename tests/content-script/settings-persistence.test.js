const { describe, it, beforeEach } = require('node:test');
const assert = require('node:assert');
const { loadSourceFile, resetStorage, setStorageData, getStorageData } = require('../setup');

const enabledSettings = {
  remove_video_thumbnails: true,
  disable_play_on_hover: true,
  remove_header: true,
  remove_chat: true,
  remove_keyword_videos: true,
};

// Minimal DOM stubs for the content script. A watch-page URL keeps the
// homepage/redirect branches quiet, and document.hidden stops the dynamic
// settings polling loop after its first pass.
function domStubs() {
  const attrs = {};
  const documentElement = {
    setAttribute: (k, v) => { attrs[k] = String(v); },
    getAttribute: k => (k in attrs ? attrs[k] : null),
    removeAttribute: k => { delete attrs[k]; },
    hasAttribute: k => k in attrs,
    toggleAttribute: () => {},
  };
  return {
    document: {
      documentElement,
      hidden: true,
      addEventListener: () => {},
      querySelector: () => null,
      querySelectorAll: () => [],
    },
    location: { href: 'https://www.youtube.com/watch?v=repro' },
    window: {},
  };
}

// Load the real content script and return its effective DOM settings.
// Dependencies are loaded individually and their globals passed through,
// because the content script references them at top level (loadSourceFiles
// only exposes cross-file globals after all files have run).
function runContentScriptInit() {
  const stubs = domStubs();
  const utils = loadSourceFile('shared/utils.js', stubs);
  const shared = loadSourceFile('shared/main.js');

  const ctx = loadSourceFile('content-script/main.js', {
    ...stubs,
    qs: utils.qs,
    qsa: utils.qsa,
    resultsPageRegex: utils.resultsPageRegex,
    homepageRegex: utils.homepageRegex,
    shortsRegex: utils.shortsRegex,
    videoPageRegex: utils.videoPageRegex,
    channelRegex: utils.channelRegex,
    subsRegex: utils.subsRegex,
    checkSchedule: utils.checkSchedule,
    DEFAULT_SETTINGS: shared.DEFAULT_SETTINGS,
    migrateRevealSettings: shared.migrateRevealSettings,
    compileBlockedKeywords: shared.compileBlockedKeywords,
    titleHasBlockedKeyword: shared.titleHasBlockedKeyword,
  });
  return {
    ctx,
    effectiveSettings: stubs.document.documentElement,
  };
}

describe('Settings persistence across content-script initialization', () => {
  beforeEach(() => {
    resetStorage();
  });

  it('applies all saved switches without an account and leaves them in storage', () => {
    setStorageData(enabledSettings);
    const { effectiveSettings } = runContentScriptInit();
    for (const id of Object.keys(enabledSettings)) {
      assert.strictEqual(effectiveSettings.getAttribute(id), 'true', id);
      assert.strictEqual(getStorageData()[id], true, id);
    }
  });

  it('applies live changes to former premium switches', () => {
    const { ctx, effectiveSettings } = runContentScriptInit();
    const changes = Object.fromEntries(
      Object.keys(enabledSettings).map(id => [id, { oldValue: false, newValue: true }])
    );
    ctx.logStorageChange(changes, 'local');
    for (const id of Object.keys(enabledSettings)) {
      assert.strictEqual(effectiveSettings.getAttribute(id), 'true', id);
    }
  });

  it('keeps legacy account data and the password hash out of the YouTube DOM', () => {
    const privateData = {
      session_token: 'old-session',
      license_token: 'old-license',
      user_email: 'user@example.test',
      hashed_password: 'password-hash',
    };
    setStorageData({ ...enabledSettings, ...privateData });
    const { ctx, effectiveSettings } = runContentScriptInit();
    const changes = Object.fromEntries(
      Object.entries(privateData).map(([id, value]) => [id, { newValue: value }])
    );
    ctx.logStorageChange(changes, 'local');
    for (const id of Object.keys(privateData)) {
      assert.strictEqual(effectiveSettings.getAttribute(id), null, id);
    }
    assert.strictEqual(effectiveSettings.getAttribute('remove_chat'), 'true');
  });
});
