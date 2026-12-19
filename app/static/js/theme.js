// 主题：浅色 / 暗色两套外观，都是中性灰阶。
// 必须是 head 内的同步经典脚本：CSP 禁止内联脚本，而且要在首帧前写好
// data-theme，否则浅色页面会先闪一下暗色。
(function () {
  var KEY = 'mw_theme';
  var THEMES = ['light', 'dark'];

  function read() {
    try {
      var value = localStorage.getItem(KEY);
    } catch (error) {
      value = null;
    }
    return THEMES.indexOf(value) >= 0 ? value : 'light';
  }

  function write(theme) {
    try {
      localStorage.setItem(KEY, theme);
    } catch (error) {
      // 隐私模式下写不进去也不影响使用
    }
  }

  function apply(theme) {
    var root = document.documentElement;
    root.setAttribute('data-theme', theme);
    var meta = document.querySelector('meta[name="theme-color"]');
    if (meta) meta.setAttribute('content', theme === 'dark' ? '#131417' : '#f2f2f3');
  }

  var current = read();
  apply(current);

  window.mwTheme = {
    get: function () {
      return current;
    },
    toggle: function () {
      current = current === 'dark' ? 'light' : 'dark';
      write(current);
      apply(current);
      document.dispatchEvent(new CustomEvent('mw:theme-changed', { detail: { theme: current } }));
      return current;
    },
  };
})();
