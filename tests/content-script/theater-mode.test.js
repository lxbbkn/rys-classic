const { describe, it, beforeEach } = require('node:test');
const assert = require('node:assert');
const { loadSourceFile, resetStorage, setStorageData } = require('../setup');

function loadWatchPage({ initialTheater = false, readyAfterClicks = 1 } = {}) {
  let theater = initialTheater;
  let clicks = 0;

  const flexy = {
    hasAttribute: name => name === 'theater' && theater,
  };
  const sizeButton = {
    click: () => {
      clicks += 1;
      if (clicks >= readyAfterClicks) {
        theater = !theater;
      }
    },
  };

  const attrs = {};
  const documentElement = {
    setAttribute: (k, v) => { attrs[k] = String(v); },
    getAttribute: k => (k in attrs ? attrs[k] : null),
    removeAttribute: k => { delete attrs[k]; },
    hasAttribute: k => k in attrs,
    toggleAttribute: () => {},
  };

  const stubs = {
    document: {
      documentElement,
      hidden: true,
      addEventListener: () => {},
      querySelector: selector => {
        if (selector === 'ytd-watch-flexy') return flexy;
        if (selector === '.ytp-size-button') return sizeButton;
        return null;
      },
      querySelectorAll: () => [],
    },
    location: { href: 'https://www.youtube.com/watch?v=first' },
    window: {},
  };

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
  });

  return {
    ctx,
    stubs,
    getClicks: () => clicks,
    isTheater: () => theater,
    exitTheater: () => { theater = false; },
  };
}

describe('enable_theater', () => {
  beforeEach(() => {
    resetStorage();
    setStorageData({
      global_enable: true,
      enable_theater: true,
    });
  });

  it('enables theater mode once per video and respects manual exit until navigation', () => {
    const page = loadWatchPage({ initialTheater: false });
    assert.strictEqual(page.getClicks(), 1);
    assert.strictEqual(page.isTheater(), true);

    // User manually exits theater mode; subsequent ticks must not re-enable it.
    page.exitTheater();
    page.ctx.runDynamicSettings();
    page.ctx.runDynamicSettings();
    assert.strictEqual(page.getClicks(), 1);
    assert.strictEqual(page.isTheater(), false);

    // Navigating to a new video resets the per-video guard.
    page.stubs.location.href = 'https://www.youtube.com/watch?v=second';
    page.ctx.runDynamicSettings();
    page.ctx.runDynamicSettings();
    assert.strictEqual(page.getClicks(), 2);
    assert.strictEqual(page.isTheater(), true);
  });

  it('retries clicking until YouTube actually applies the theater attribute', () => {
    // Simulate early page load where the first two clicks are ignored before player init.
    const page = loadWatchPage({ initialTheater: false, readyAfterClicks: 3 });
    assert.strictEqual(page.getClicks(), 1);
    assert.strictEqual(page.isTheater(), false);

    page.ctx.runDynamicSettings();
    assert.strictEqual(page.getClicks(), 2);
    assert.strictEqual(page.isTheater(), false);

    page.ctx.runDynamicSettings();
    assert.strictEqual(page.getClicks(), 3);
    assert.strictEqual(page.isTheater(), true);

    // Once active, a manual exit is respected.
    page.exitTheater();
    page.ctx.runDynamicSettings();
    assert.strictEqual(page.getClicks(), 3);
    assert.strictEqual(page.isTheater(), false);
  });
});
