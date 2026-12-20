// 主题：默认暗色，用户可选暗色 / 亮色 / 自动（跟随系统）。
// head 内同步经典脚本：CSP 禁止内联脚本，且必须在首帧前写好 data-theme。
(function () {
  var KEY = 'mw_theme';
  var MODES = ['dark', 'light', 'auto'];
  var media = window.matchMedia ? window.matchMedia('(prefers-color-scheme: dark)') : null;

  function read() {
    var value = null;
    try {
      value = localStorage.getItem(KEY);
    } catch (error) {
      // 隐私模式下读不到，按默认暗色
    }
    return MODES.indexOf(value) >= 0 ? value : 'dark';
  }

  function write(mode) {
    try {
      localStorage.setItem(KEY, mode);
    } catch (error) {
      // 写不进去不影响本次使用
    }
  }

  function resolve(mode) {
    if (mode === 'auto') return media && media.matches ? 'dark' : 'light';
    return mode === 'light' ? 'light' : 'dark';
  }

  function apply(mode) {
    var root = document.documentElement;
    root.setAttribute('data-theme', resolve(mode));
    root.setAttribute('data-theme-mode', mode);
    var meta = document.querySelector('meta[name="theme-color"]');
    if (meta) meta.setAttribute('content', resolve(mode) === 'dark' ? '#1e1e1e' : '#ffffff');
  }

  var current = read();
  apply(current);

  if (media) {
    var onChange = function () {
      if (current === 'auto') apply(current);
    };
    if (media.addEventListener) media.addEventListener('change', onChange);
    else if (media.addListener) media.addListener(onChange);
  }

  window.mwTheme = {
    get: function () {
      return current;
    },
    resolved: function () {
      return resolve(current);
    },
    set: function (mode) {
      if (MODES.indexOf(mode) < 0) return current;
      current = mode;
      write(current);
      apply(current);
      document.dispatchEvent(new CustomEvent('mw:theme-changed', { detail: { mode: current } }));
      return current;
    },
    cycle: function () {
      return window.mwTheme.set(MODES[(MODES.indexOf(current) + 1) % MODES.length]);
    },
  };
})();
