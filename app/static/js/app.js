// 应用外壳：启动、导航、顶栏、路由。
// 视图只负责渲染内容，所有通用外壳都在这里统一维护。

import { api } from './api.js';
import { endSession, listAccounts, switchAccount } from './session.js';
import { applyBootstrap, clearSession, isAdmin, isLoggedIn, on, state } from './store.js';
import { roleLabel } from './format.js';
import { avatarHtml, emptyState } from './components.js';
import { esc } from './dom.js';
import { icon } from './icons.js';
import { handleError, showMenu, toast } from './ui.js';
import { initPlayer, player } from './player.js';
import { fullscreen } from './fullscreen.js';
import { clearMediaCache, watchMedia } from './media.js';

const viewEl = document.getElementById('view');
const topbarEl = document.getElementById('topbar');
const navEl = document.getElementById('nav');
const footEl = document.getElementById('sidebar-foot');
const topbarRight = document.getElementById('topbar-right');
const searchForm = document.getElementById('global-search');
const searchInput = document.getElementById('global-search-input');

let routes = [];

function loadRoutes() {
  // 视图按需加载：某个页面模块有问题时，只影响它自己，不拖垮整个应用。
  routes = [
    { re: /^\/$/, view: () => import('./views/home.js').then((m) => m.homeView) },
    { re: /^\/search$/, view: () => import('./views/search.js').then((m) => m.searchView) },
    { re: /^\/albums$/, view: () => import('./views/library.js').then((m) => m.libraryView), params: { tab: 'albums' } },
    { re: /^\/album\/(\d+)$/, keys: ['id'], view: () => import('./views/album.js').then((m) => m.albumView) },
    { re: /^\/artists$/, view: () => import('./views/library.js').then((m) => m.libraryView), params: { tab: 'artists' } },
    { re: /^\/artist\/(\d+)$/, keys: ['id'], view: () => import('./views/artist.js').then((m) => m.artistView) },
    { re: /^\/tracks$/, view: () => import('./views/library.js').then((m) => m.libraryView), params: { tab: 'tracks' } },
    { re: /^\/favorites$/, view: () => import('./views/favorites.js').then((m) => m.favoritesView) },
    { re: /^\/favorites\/(\d+)$/, keys: ['listId'], view: () => import('./views/favorites.js').then((m) => m.favoritesView) },
    { re: /^\/history$/, view: () => import('./views/history.js').then((m) => m.historyView) },
    { re: /^\/me$/, view: () => import('./views/account.js').then((m) => m.accountView) },
    { re: /^\/user\/([^/]+)$/, keys: ['uuid'], view: () => import('./views/account.js').then((m) => m.accountView) },
    { re: /^\/login$/, view: () => import('./views/auth.js').then((m) => m.authView), params: { mode: 'login' } },
    { re: /^\/register$/, view: () => import('./views/auth.js').then((m) => m.authView), params: { mode: 'register' } },
    { re: /^\/manage$/, view: () => import('./views/manage.js').then((m) => m.manageView) },
    { re: /^\/manage\/album\/(\d+)$/, keys: ['id'], view: () => import('./views/manage.js').then((m) => m.manageView) },
    { re: /^\/admin$/, view: () => import('./views/admin.js').then((m) => m.adminView) },
  ];
}

function parseHash() {
  const raw = location.hash.replace(/^#/, '') || '/';
  const [pathPart, queryPart = ''] = raw.split('?');
  let path = pathPart || '/';
  if (path.length > 1) path = path.replace(/\/+$/, '');
  const query = Object.fromEntries(new URLSearchParams(queryPart));
  return { path, query };
}

export function navigate(path) {
  if (location.hash === '#' + path) {
    route();
    return;
  }
  location.hash = '#' + path;
}

/* ------------------------------ 外壳渲染 ------------------------------ */

function navGroups() {
  const groups = [
    {
      label: '发现',
      items: [
        ['/', '首页', 'home'],
        ['/search', '搜索', 'search'],
        ['/tracks', '曲库', 'disc'],
      ],
    },
    {
      label: '我的',
      items: [
        ['/favorites', '收藏', 'star'],
        ['/history', '历史', 'clock'],
      ],
    },
    {
      label: '工作台',
      items: [
        // 内容管理仅管理员可用（2.13.0 起内容无所有者）
        ...(isAdmin() ? [['/manage', '作品管理', 'upload']] : []),
        ['/me', '账号', 'user'],
      ],
    },
  ];
  if (isAdmin()) {
    groups.push({ label: '系统', items: [['/admin', '控制台', 'shield']] });
  }
  return groups;
}

function isActive(href, path) {
  if (href === '/') return path === '/';
  // 专辑 / 歌曲 / 艺人合并为「曲库」一个入口，二级页签由曲库页自己切换。
  if (href === '/tracks') {
    return ['/tracks', '/albums', '/artists'].includes(path) ||
      path.startsWith('/album/') || path.startsWith('/artist/');
  }
  if (href === '/manage') return path.startsWith('/manage');
  if (href === '/me') return path === '/me' || path.startsWith('/user/');
  return path === href || path.startsWith(href + '/');
}

function renderNav() {
  const path = parseHash().path;
  navEl.innerHTML = navGroups()
    .map((group) =>
      '<div class="nav-group">' + esc(group.label) + '</div>' +
      group.items
        .map(([href, label, glyph]) =>
          '<a class="nav-item ' + (isActive(href, path) ? 'active' : '') + '" href="#' + href + '">' +
          icon(glyph) + '<span>' + esc(label) + '</span></a>')
        .join(''))
    .join('');
}

function renderFoot() {
  if (state.me) {
    footEl.innerHTML =
      '<a class="side-user" href="#/me">' +
      avatarHtml(state.me, 'sm') +
      '<span class="side-user-text"><strong>' + esc(state.me.nickname || state.me.username) + '</strong>' +
      '<span>' + esc(roleLabel(state.me.role)) + '</span></span>' +
      '</a>';
    return;
  }
  footEl.innerHTML = '<a class="side-login" href="#/login">' + icon('user') + '登录 / 注册</a>';
}

function renderTopbar() {
  const backend = state.boot?.backend;
  const stats = backend?.health?.stats || {};
  const trackCount = Number(stats.tracks || 0);

  let pill;
  if (backend?.gated) {
    pill = '<button class="pill warn" type="button" data-health title="后端已开启登录门禁">' +
      '<i></i>需要登录</button>';
  } else if (backend?.ok) {
    pill = '<button class="pill ok" type="button" data-health title="后端 ' + esc(backend.url) + '">' +
      '<i></i>' + (trackCount ? trackCount + ' 首' : '在线') + '</button>';
  } else {
    pill = '<button class="pill bad" type="button" data-health title="' + esc(backend?.error || '后端不可达') + '">' +
      '<i></i>后端离线</button>';
  }

  const user = state.me
    ? '<button class="topbar-user" type="button" data-user-menu>' +
      avatarHtml(state.me, 'sm') +
      '<span>' + esc(state.me.nickname || state.me.username) + '</span>' +
      icon('chevronDown') + '</button>'
    : '<a class="btn btn-sm btn-primary" href="#/login">' + icon('user') + '登录</a>';

  // 主题：默认暗色，可选暗色 / 亮色 / 自动（跟随系统）。
  const themeMode = window.mwTheme?.get() || 'dark';
  const themeIcon = themeMode === 'light' ? 'sun' : themeMode === 'auto' ? 'palette' : 'moon';
  const themeButton =
    '<button class="icon-btn" type="button" data-theme-toggle aria-label="外观设置" title="暗色 / 亮色 / 自动">' +
    icon(themeIcon) + '</button>';

  topbarRight.innerHTML = pill + themeButton + user;

  topbarRight.querySelector('[data-user-menu]')?.addEventListener('click', (event) => {
    // 多账户：浏览器里保存的其他账户可直接切换，令牌不用重新登录。
    const others = state.me
      ? listAccounts().filter((item) => String(item.id) !== String(state.me.id))
      : [];
    const accountItems = others.slice(0, 6).map((item) => ({
      label: '切换到 ' + (item.user?.nickname || item.user?.username || item.id),
      icon: 'user',
      onClick: async () => {
        try {
          await switchAccount(item.id);
          renderShell();
          toast('已切换账号');
        } catch (error) {
          handleError(error);
        }
      },
    }));
    showMenu(event.currentTarget, [
      { label: '账号与安全', icon: 'user', onClick: () => navigate('/me') },
      ...(isAdmin() ? [{ label: '作品管理', icon: 'upload', onClick: () => navigate('/manage') }] : []),
      ...(isAdmin() ? [{ label: '系统控制台', icon: 'shield', onClick: () => navigate('/admin') }] : []),
      { divider: true },
      ...accountItems,
      { label: '登录其他账号', icon: 'plus', onClick: () => navigate('/login') },
      { divider: true },
      { label: '退出登录', icon: 'logout', danger: true, onClick: logout },
    ]);
  });
  topbarRight.querySelector('[data-health]')?.addEventListener('click', showBackendStatus);
  topbarRight.querySelector('[data-theme-toggle]')?.addEventListener('click', (event) => {
    const mode = window.mwTheme?.get() || 'dark';
    showMenu(event.currentTarget, [
      { label: '暗色' + (mode === 'dark' ? ' · 当前' : ''), icon: 'moon', onClick: () => window.mwTheme?.set('dark') },
      { label: '亮色' + (mode === 'light' ? ' · 当前' : ''), icon: 'sun', onClick: () => window.mwTheme?.set('light') },
      { label: '自动（跟随系统）' + (mode === 'auto' ? ' · 当前' : ''), icon: 'palette', onClick: () => window.mwTheme?.set('auto') },
    ]);
  });
}

function showBackendStatus() {
  const backend = state.boot?.backend || {};
  const health = backend.health || {};
  const stats = health.stats || {};
  const rows = [
    ['地址', backend.url || '—'],
    ['状态', backend.gated ? '已开启登录门禁' : backend.ok ? '正常' : '不可达'],
    ['版本', health.version || '（需管理员令牌）'],
    ['艺人 / 专辑 / 歌曲', (stats.artists ?? '—') + ' / ' + (stats.albums ?? '—') + ' / ' + (stats.tracks ?? '—')],
  ];
  const content = '<div class="kv">' + rows.map(([key, value]) =>
    '<div class="kv-row"><span class="kv-key">' + esc(key) + '</span><span class="kv-val">' + esc(value) + '</span></div>'
  ).join('') + '</div>' +
  (backend.error ? '<div class="form-error u-mt-4">' + esc(backend.error) + '</div>' : '');

  import('./ui.js').then(({ openModal }) => {
    openModal({ title: '后端状态', content, size: 'narrow' });
  });
}

function renderBanner() {
  const backend = state.boot?.backend;
  let banner = document.getElementById('backend-banner');
  if (backend?.ok && !backend?.gated) {
    banner?.remove();
    return;
  }
  const text = backend?.gated
    ? '后端已开启登录门禁：未登录时无法访问任何接口，请先登录。'
    : '后端不可达：' + (backend?.error || '请确认服务已启动');

  if (!banner) {
    banner = document.createElement('div');
    banner.id = 'backend-banner';
    banner.className = 'banner';
    topbarEl.after(banner);
  }
  banner.innerHTML = icon('alert') + '<span>' + esc(text) + '</span>' +
    '<span class=\"u-ml-auto"></span>' +
    '<button class="btn btn-sm" type="button" data-retry>重试</button>';
  banner.querySelector('[data-retry]').addEventListener('click', refreshBootstrap);
}

function renderShell() {
  renderNav();
  renderFoot();
  renderTopbar();
  renderBanner();
}

/* ------------------------------ 路由 ------------------------------ */

const TITLES = {
  '/': '国崩音乐 · Guobeng Music Web',
  '/search': '搜索',
  '/albums': '专辑',
  '/artists': '艺人',
  '/tracks': '歌曲',
  '/favorites': '收藏',
  '/history': '播放历史',
  '/me': '账号',
  '/login': '登录',
  '/register': '注册',
  '/manage': '作品管理',
  '/admin': '控制台',
};

function titleFor(path) {
  if (TITLES[path]) {
    return path === '/' ? TITLES[path] : TITLES[path] + ' · 国崩音乐';
  }
  if (path.startsWith('/album/')) return '专辑 · 国崩音乐';
  if (path.startsWith('/artist/')) return '艺人 · 国崩音乐';
  if (path.startsWith('/user/')) return '公开资料 · 国崩音乐';
  return '国崩音乐';
}

let cleanupView = null;

async function route() {
  if (typeof cleanupView === 'function') {
    try {
      cleanupView();
    } catch (error) {
      console.error('视图清理失败', error);
    }
    cleanupView = null;
  }
  const parsed = parseHash();
  let matched = null;
  for (const entry of routes) {
    const result = parsed.path.match(entry.re);
    if (result) {
      matched = { entry, result };
      break;
    }
  }

  const ctx = { path: parsed.path, params: {}, query: parsed.query };
  if (matched) {
    (matched.entry.keys || []).forEach((key, index) => {
      ctx.params[key] = matched.result[index + 1];
    });
    Object.assign(ctx.params, matched.entry.params || {});
  }
  state.route = ctx;

  renderShell();
  viewEl.scrollTop = 0;
  topbarEl.classList.remove('scrolled');
  document.body.classList.remove('nav-open');

  if (!matched) {
    viewEl.innerHTML = emptyState('alert', '页面不存在', '这个地址没有对应的页面');
    document.title = titleFor(parsed.path);
    return;
  }

  document.title = titleFor(parsed.path);
  try {
    const view = await matched.entry.view();
    const result = await view(viewEl, ctx);
    if (typeof result === 'function') cleanupView = result;
  } catch (error) {
    console.error(error);
    if (error?.status === 401) {
      handleError(error);
      return;
    }
    viewEl.innerHTML = emptyState(
      'alert',
      '页面加载失败',
      error?.message || '未知错误',
      '<button class="btn btn-primary" type="button" data-retry>重试</button>',
    );
    viewEl.querySelector('[data-retry]')?.addEventListener('click', route);
  }
}

/* ------------------------------ 会话 ------------------------------ */

async function logout() {
  try {
    await endSession(false);
  } catch (error) {
    console.warn(error);
  }
  renderShell();
  toast(state.me ? '已退出当前账号，切换到下一个保存的账号' : '已退出登录');
  navigate('/');
}

export async function refreshBootstrap() {
  try {
    const boot = await api.bootstrap();
    applyBootstrap(boot);
    renderShell();
    route();
    if (boot.backend?.ok) toast('后端已连接');
    else toast('仍然连不上后端', 'err');
  } catch (error) {
    handleError(error);
  }
}

/* ------------------------------ 启动 ------------------------------ */

async function boot() {
  document.getElementById('brand-mark').innerHTML = icon('logo');
  document.querySelectorAll('[data-icon]').forEach((element) => {
    element.innerHTML = icon(element.dataset.icon);
  });

  initPlayer();
  fullscreen.init();
  // 本地媒体（封面/头像/音频）需要签名链接：全局观察器自动给 img[data-media] 补 src。
  watchMedia();

  document.addEventListener('error', (event) => {
    const image = event.target;
    if (!(image instanceof HTMLImageElement)) return;
    // data-media 图片由 media.js 负责重签与占位回退。
    if (image.dataset.media) return;
    if (image.closest('[data-cover]')) {
      image.hidden = true;
      const letter = image.parentElement?.querySelector('.cover-letter');
      if (letter) letter.hidden = false;
    } else if (image.closest('[data-avatar]')) {
      image.hidden = true;
    }
  }, true);

  try {
    let bootData;
    try {
      bootData = await api.bootstrap();
    } catch (error) {
      // 令牌过期且刷新失败：request() 已移除失效账户，这里按游客重新拉一次。
      if (error?.status !== 401) throw error;
      bootData = await api.bootstrap();
    }
    applyBootstrap(bootData);
  } catch (error) {
    console.error(error);
    viewEl.innerHTML = emptyState(
      'alert',
      '前端服务未就绪',
      error.message || '无法读取 /api/bootstrap',
      '<button class="btn btn-primary" type="button" data-retry>重试</button>',
    );
    viewEl.querySelector('[data-retry]')?.addEventListener('click', () => location.reload());
    return;
  }

  loadRoutes();
  renderShell();
  route();

  // 兼容旧链接 #/nowplaying：播放页现在是全局浮层，不再是路由页。
  if (location.hash === '#/nowplaying') {
    location.hash = '#/';
    fullscreen.open();
  }

  window.addEventListener('hashchange', route);
  window.addEventListener('mw:session-changed', () => {
    // 换账户后媒体签名要重新换（签名与令牌绑定）。
    clearMediaCache();
    renderShell();
  });
  window.addEventListener('mw:profile-changed', renderShell);
  window.addEventListener('mw:theme-changed', renderTopbar);

  on('favorites:changed', () => {
    player.render();
    route();
  });
  on('session:expired', () => {
    clearSession();
    renderShell();
    const current = parseHash().path;
    if (current !== '/login' && current !== '/register') {
      navigate('/login?redirect=' + encodeURIComponent(current));
    }
  });
  on('backend:down', () => {
    if (state.boot?.backend) {
      state.boot.backend.ok = false;
      state.boot.backend.error = '后端不可达';
    }
    renderBanner();
  });
  on('player:expand', () => fullscreen.open());

  viewEl.addEventListener('scroll', () => {
    topbarEl.classList.toggle('scrolled', viewEl.scrollTop > 8);
  });

  searchForm.addEventListener('submit', (event) => {
    event.preventDefault();
    const keyword = searchInput.value.trim();
    if (keyword) navigate('/search?q=' + encodeURIComponent(keyword));
    else searchInput.focus();
  });

  document.addEventListener('keydown', (event) => {
    const tag = event.target?.tagName;
    const typing = tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT' || event.target?.isContentEditable;
    if (event.key === '/' && !typing) {
      event.preventDefault();
      searchInput.focus();
    }
    if (event.key === 'Escape') document.body.classList.remove('nav-open');
  });

  document.getElementById('menu-toggle').addEventListener('click', () => {
    document.body.classList.toggle('nav-open');
  });
  document.addEventListener('click', (event) => {
    if (!document.body.classList.contains('nav-open')) return;
    if (event.target.closest('#sidebar') || event.target.closest('#menu-toggle')) return;
    document.body.classList.remove('nav-open');
  });
}

boot();
