// 搜索：歌曲 / 专辑 / 艺人统一检索。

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

const SCOPES = [
  { key: 'track', label: '歌曲' },
  { key: 'album', label: '专辑' },
  { key: 'artist', label: '艺人' },
];

export async function searchView(container, ctx) {
  const keyword = String(ctx.query.q || '').trim();
  const scope = SCOPES.some((item) => item.key === ctx.query.scope) ? ctx.query.scope : 'track';
  const scopeLabel = SCOPES.find((item) => item.key === scope)?.label || '歌曲';

  container.innerHTML =
    '<div class="page">' +
      '<div class="stack">' +
        '<form class="inline" data-form>' +
          '<input class="input grow" type="search" value="' + esc(keyword) + '"' +
            ' placeholder="搜索歌曲、专辑或艺人" data-keyword>' +
          '<button class="btn btn-primary" type="submit">搜索</button>' +
        '</form>' +
        segmentedHtml(scope) +
      '</div>' +
      '<div id="search-body"></div>' +
    '</div>';

  const form = container.querySelector('[data-form]');
  form?.addEventListener('submit', (event) => {
    event.preventDefault();
    const text = form.querySelector('[data-keyword]').value.trim();
    if (!text) {
      location.hash = '#/search';
      return;
    }
    location.hash = searchHash(text, scope);
  });

  container.querySelectorAll('[data-scope]').forEach((button) => {
    button.addEventListener('click', () => {
      const key = button.dataset.scope;
      if (key === scope) return;
      location.hash = searchHash(keyword, key);
    });
  });

  const body = container.querySelector('#search-body');

  if (!keyword) {
    body.innerHTML = emptyState('search', '输入关键词开始搜索', '在右上角搜索框输入歌曲、专辑或艺人');
    return;
  }

  let items = [];
  let page = 1;
  let totalPages = 1;

  function renderResults() {
    let list;
    if (!items.length) {
      list = emptyState('search', '没有找到结果', '换个关键词试试');
    } else if (scope === 'track') {
      list = '<div class="track-list">' +
        items.map((track, index) => trackRow(track, {
          index: (page - 1) * PAGE_SIZE + index,
        })).join('') + '</div>';
    } else if (scope === 'album') {
      list = '<div class="card-grid" id="search-albums">' +
        items.map((album) => albumCard(album, { showMore: isAdmin() })).join('') + '</div>';
    } else {
      list = '<div class="card-grid">' +
        items.map((artist) => artistCard(artist)).join('') + '</div>';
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
      attachTrackList(listEl, { getTracks: () => items, context: scopeLabel, onChange: () => load(page) });
    }
    const albumListEl = body.querySelector('#search-albums');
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
    body.innerHTML = scope === 'track' ? skeletonRows(8) : skeletonCards(6);
    try {
      const data = await api.search({
        q: keyword,
        scope,
        page: nextPage,
        page_size: PAGE_SIZE,
      });
      items = data.items || [];
      page = data.page || nextPage;
      totalPages = data.total_pages || 1;
      renderResults();
    } catch (error) {
      handleError(error);
      renderError(error.message || '搜索失败');
    }
  }

  await load(1);
}

/** 搜索页的 hash：关键词 + 范围。 */
function searchHash(keyword, scope) {
  const params = [];
  if (keyword) params.push('q=' + encodeURIComponent(keyword));
  params.push('scope=' + scope);
  return '#/search?' + params.join('&');
}

/** 搜索范围切换。 */
function segmentedHtml(scope) {
  return '<div class="segmented">' +
    SCOPES.map((item) =>
      '<button type="button" data-scope="' + item.key + '"' +
        (item.key === scope ? ' class="is-active"' : '') + '>' + esc(item.label) + '</button>'
    ).join('') +
    '</div>';
}
