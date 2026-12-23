// 系统控制台：后端连通状态、运行信息、快捷入口与曲库概览。

import { api } from '../api.js';
import {
  albumCard,
  emptyState,
  errorState,
  sectionHead,
  skeletonCards,
} from '../components.js';
import { esc } from '../dom.js';
import { icon } from '../icons.js';
import { isAdmin, isRoot, state } from '../store.js';
import { handleError } from '../ui.js';
import { attachAlbumList } from '../tracklist.js';
import { adminMediaSectionHtml, bindAdminMedia } from './admin-media.js';
import { adminUsersSectionHtml, bindAdminUsers } from './admin-users.js';

export async function adminView(container, ctx) {
  if (!isAdmin()) {
    container.innerHTML = '<div class="page">' +
      emptyState('lock', '没有权限', '这个页面只对管理员开放') +
      '</div>';
    return;
  }

  const backend = state.boot?.backend || {};
  const health = backend.health || {};
  const stats = health.stats || {};
  const client = state.boot?.client || {};

  const statCards = [
    ['艺人', stats.artists],
    ['专辑', stats.albums],
    ['歌曲', stats.tracks],
    ['账户', stats.users],
  ].map(([label, value]) =>
    '<div class="stat"><div class="stat-value">' + esc(value ?? '—') + '</div>' +
    '<div class="stat-label">' + esc(label) + '</div></div>').join('');

  const infoRows = [
    ['后端地址', backend.url || '—'],
    ['连通状态', backend.gated ? '需要登录' : backend.ok ? '正常' : '不可达'],
    ['门禁状态', backend.gated ? '已开启登录门禁' : '未开启'],
    ['版本', health.version || '—（需管理员令牌）'],
    ['访问 IP', client.ip || '—'],
    ['是否本机', client.local ? '是' : '否'],
  ];

  container.innerHTML = '<div class="page">' +
    '<div class="page-head">' +
      '<div class="grow">' +
        '<div class="page-title">系统控制台</div>' +
        '<div class="page-sub">后端连通状态、曲库规模与常用入口</div>' +
      '</div>' +
    '</div>' +
    '<div class="section">' + sectionHead('后端状态') +
      (backend.error
        ? '<div class="banner">' + icon('alert') + '<span>' + esc(backend.error) + '</span></div>'
        : '') +
      '<div class="stat-grid">' + statCards + '</div>' +
    '</div>' +
    '<div class="section">' + sectionHead('运行信息') +
      '<div class="panel"><div class="panel-body"><div class="kv">' +
        infoRows.map(([key, value]) =>
          '<div class="kv-row"><span class="faint nowrap">' + esc(key) + '</span>' +
          '<span class="grow right">' + esc(value) + '</span></div>').join('') +
      '</div></div></div>' +
    '</div>' +
    '<div class="section">' + sectionHead('快捷入口') +
      '<div class="inline">' +
        '<a class="btn btn-primary" href="#/manage">' + icon('upload') + '作品管理</a>' +
        '<a class="btn btn-soft" href="#/albums">' + icon('disc') + '全部专辑</a>' +
        '<a class="btn btn-soft" href="#/artists">' + icon('mic') + '全部艺人</a>' +
      '</div>' +
    '</div>' +
    '<div class="section">' + sectionHead('曲库概览') +
      '<div data-library>' + skeletonCards(8) + '</div>' +
    '</div>' +
    adminMediaSectionHtml() +
    (isRoot() ? adminUsersSectionHtml() : '') +
  '</div>';

  await loadLibrary(container);
  bindAdminMedia(container);
  if (isRoot()) bindAdminUsers(container);
}

async function loadLibrary(container) {
  const box = container.querySelector('[data-library]');
  if (!box) return;
  try {
    const data = await api.albums.list({ page: 1, page_size: 8 });
    const items = data.items || [];
    box.innerHTML = items.length
      ? '<div class="card-grid" data-admin-albums>' + items.map((album) => albumCard(album)).join('') + '</div>'
      : emptyState('disc', '曲库还是空的', '后端还没有可浏览的专辑');
    const albumListEl = box.querySelector('[data-admin-albums]');
    if (albumListEl) {
      attachAlbumList(albumListEl, { getAlbums: () => items, onChange: () => loadLibrary(container) });
    }
  } catch (error) {
    handleError(error);
    box.innerHTML = errorState(error.message || '加载失败');
  }
}
