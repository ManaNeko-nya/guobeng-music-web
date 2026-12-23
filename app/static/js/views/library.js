// 曲库：专辑 / 艺人 / 歌曲三个列表。

import { api } from '../api.js';
import {
  albumCard,
  artistCard,
  emptyState,
  errorState,
  skeletonCards,
  skeletonRows,
  trackRow,
} from '../components.js';
import { esc } from '../dom.js';
import { isAdmin } from '../store.js';
import { attachAlbumList, attachTrackList } from '../tracklist.js';
import { handleError } from '../ui.js';

const PAGE_SIZE = 20;

const TABS = [
  {
    key: 'albums',
    path: '/albums',
    label: '专辑',
    title: '专辑库',
    sorts: [
      { value: 'updated_at', label: '最近更新' },
      { value: 'created_at', label: '最新创建' },
      { value: 'views', label: '最多播放' },
      { value: 'score', label: '最高评分' },
      { value: 'release', label: '发行日期' },
      { value: 'title', label: '标题' },
    ],
  },
  {
    key: 'artists',
    path: '/artists',
    label: '艺人',
    title: '艺人库',
    sorts: [
      { value: 'name', label: '名称' },
      { value: 'created_at', label: '最新创建' },
      { value: 'albums', label: '专辑数量' },
    ],
  },
  {
    key: 'tracks',
    path: '/tracks',
    label: '歌曲',
    title: '歌曲库',
    sorts: [
      { value: 'created_at', label: '最新创建' },
      { value: 'title', label: '标题' },
      { value: 'release', label: '发行日期' },
    ],
  },
];

export async function libraryView(container, ctx) {
  const tab = TABS.find((item) => item.key === ctx.params.tab) || TABS[0];
  const keyword = String(ctx.query.q || '').trim();
  const sort = tab.sorts.some((item) => item.value === ctx.query.sort)
    ? ctx.query.sort
    : tab.sorts[0].value;

  let items = [];
  let page = 1;
  let totalPages = 1;

  container.innerHTML =
    '<div class="page">' +
      '<div class="page-head">' +
        '<div>' +
          '<div class="page-title">曲库</div>' +
          '<div class="page-sub">' + esc(tab.label) + ' · 共 ' + esc(tab.sorts.length) + ' 种排序</div>' +
        '</div>' +
      '</div>' +
      '<div class="tabs">' +
        TABS.map((item) =>
          '<button type="button" data-tab="' + item.key + '"' +
            (item.key === tab.key ? ' class="is-active"' : '') + '>' + esc(item.label) + '</button>'
        ).join('') +
      '</div>' +
      '<div class="stack">' +
        '<form class="inline" data-form>' +
          '<input class="input grow" type="search" value="' + esc(keyword) + '"' +
            ' placeholder="在' + esc(tab.label) + '中搜索" data-keyword>' +
          '<button class="btn btn-primary" type="submit">搜索</button>' +
        '</form>' +
        '<div class="field">' +
          '<label class="label" for="library-sort">排序</label>' +
          '<select class="select" id="library-sort" data-sort>' +
            tab.sorts.map((item) =>
              '<option value="' + esc(item.value) + '"' +
                (item.value === sort ? ' selected' : '') + '>' + esc(item.label) + '</option>'
            ).join('') +
          '</select>' +
        '</div>' +
      '</div>' +
      '<div id="library-body"></div>' +
    '</div>';

  const body = container.querySelector('#library-body');

  container.querySelectorAll('[data-tab]').forEach((button) => {
    button.addEventListener('click', () => {
      const key = button.dataset.tab;
      if (key === tab.key) return;
      location.hash = '#' + (TABS.find((item) => item.key === key)?.path || '/albums');
    });
  });

  container.querySelector('[data-form]')?.addEventListener('submit', (event) => {
    event.preventDefault();
    const text = event.target.querySelector('[data-keyword]').value.trim();
    location.hash = buildHash(tab, text, sort);
  });

  container.querySelector('[data-sort]')?.addEventListener('change', (event) => {
    location.hash = buildHash(tab, keyword, event.target.value);
  });

  function renderResults() {
    let list;
    if (!items.length) {
      list = emptyState(tab.key === 'albums' ? 'disc' : tab.key === 'artists' ? 'mic' : 'music',
        '还没有内容', '换个关键词试试');
    } else if (tab.key === 'albums') {
      list = '<div class="card-grid" id="library-albums">' + items.map((album) => albumCard(album, { showMore: isAdmin() })).join('') + '</div>';
    } else if (tab.key === 'artists') {
      list = '<div class="card-grid">' + items.map((artist) => artistCard(artist)).join('') + '</div>';
    } else {
      list = '<div class="track-list">' +
        items.map((track, index) => trackRow(track, {
          index: (page - 1) * PAGE_SIZE + index,
        })).join('') + '</div>';
    }

    body.innerHTML = '<div class="stack">' + list +
      '<div class="inline">' +
        '<button class="btn btn-sm" type="button" data-prev' + (page <= 1 ? ' disabled' : '') + '>上一页</button>' +
        '<span class="faint">第 ' + page + ' / ' + totalPages + ' 页</span>' +
        '<button class="btn btn-sm" type="button" data-next' +
          (page >= totalPages ? ' disabled' : '') + '>下一页</button>' +
      '</div>' +
    '</div>';

    const listEl = body.querySelector('.track-list');
    if (listEl) {
      attachTrackList(listEl, { getTracks: () => items, context: tab.label });
    }
    const albumListEl = body.querySelector('#library-albums');
    if (albumListEl) {
      attachAlbumList(albumListEl, { getAlbums: () => items, onChange: () => load(page) });
    }
    body.querySelector('[data-prev]')?.addEventListener('click', () => { load(page - 1); });
    body.querySelector('[data-next]')?.addEventListener('click', () => { load(page + 1); });
  }

  function renderError(message) {
    body.innerHTML = errorState(message);
    body.querySelector('[data-retry]')?.addEventListener('click', () => { load(page); });
  }

  async function load(nextPage) {
    if (nextPage < 1) return;
    body.innerHTML = tab.key === 'tracks' ? skeletonRows(8) : skeletonCards(6);
    try {
      const params = { q: keyword, sort, page: nextPage, page_size: PAGE_SIZE };
      const data = tab.key === 'albums'
        ? await api.albums.list(params)
        : tab.key === 'artists'
          ? await api.artists.list(params)
          : await api.tracks.list(params);
      items = data.items || [];
      page = data.page || nextPage;
      totalPages = data.total_pages || 1;
      renderResults();
    } catch (error) {
      handleError(error);
      renderError(error.message || '加载失败');
    }
  }

  await load(1);
}

/** 曲库页面的 hash：保留关键词与排序。 */
function buildHash(tab, keyword, sort) {
  const params = [];
  if (keyword) params.push('q=' + encodeURIComponent(keyword));
  if (sort) params.push('sort=' + encodeURIComponent(sort));
  return '#' + tab.path + (params.length ? '?' + params.join('&') : '');
}
