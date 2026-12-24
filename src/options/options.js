(function () {
  'use strict';

  const DEFAULTS = globalThis.ZAB.DEFAULTS;
  const enabled = document.getElementById('enabled');
  const blockLabeled = document.getElementById('blockLabeled');
  const threshold = document.getElementById('threshold');
  const thresholdOut = document.getElementById('thresholdOut');
  const minLength = document.getElementById('minLength');
  const resetBtn = document.getElementById('reset');
  const saved = document.getElementById('saved');

  let savedTimer = null;

  function flash(text) {
    saved.textContent = text;
    if (savedTimer) clearTimeout(savedTimer);
    savedTimer = setTimeout(function () {
      saved.textContent = '';
    }, 1600);
  }

  function paintThreshold() {
    thresholdOut.textContent = Math.round(Number(threshold.value) * 100) + '%';
  }

  function persist() {
    const payload = {
      enabled: enabled.checked,
      blockLabeled: blockLabeled.checked,
      threshold: Number(threshold.value),
      minLength: clampInt(minLength.value, 20, 1000, DEFAULTS.minLength)
    };
    chrome.storage.sync.set(payload, function () {
      flash('已保存');
    });
  }

  function clampInt(value, lo, hi, fallback) {
    const n = parseInt(value, 10);
    if (!isFinite(n)) return fallback;
    return Math.max(lo, Math.min(hi, n));
  }

  function apply(values) {
    enabled.checked = values.enabled !== false;
    blockLabeled.checked = values.blockLabeled !== false;
    threshold.value = String(values.threshold);
    minLength.value = String(values.minLength);
    paintThreshold();
  }

  enabled.addEventListener('change', persist);
  blockLabeled.addEventListener('change', persist);

  threshold.addEventListener('input', paintThreshold);
  threshold.addEventListener('change', persist);

  minLength.addEventListener('change', function () {
    minLength.value = String(clampInt(minLength.value, 20, 1000, DEFAULTS.minLength));
    persist();
  });

  resetBtn.addEventListener('click', function () {
    apply(DEFAULTS);
    persist();
  });

  chrome.storage.sync.get(DEFAULTS, apply);
})();
