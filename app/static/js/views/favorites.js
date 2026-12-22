// 收藏：收藏列表与列表里的歌曲。

import { api } from '../api.js';
import {
  coverHtml,
  emptyState,
  errorState,
  listRow,
  trackRow,
} from '../components.js';
import { esc } from '../dom.js';
import { icon } from '../icons.js';
import { isLoggedIn } from '../store.js';
import { player } from '../player.js';
import { attachTrackList } from '../tracklist.js';
import {
  confirmDialog,
  handleError,
  promptDialog,
  showMenu,
  toast,
} from '../ui.js';

const PAGE_SIZE = 20;

/** 收藏页：未登录先引导登录。 */
export async function favoritesView(container, ctx) {
  if (!isLoggedIn()) {
    container.innerHTML = '<div class="page">' +
      emptyState('lock', '请先登录', '登录后可以管理收藏',
        '<a class="btn btn-primary" href="#/login">去登录</a>') +
      '</div>';
    return;
  }

  const view = {
    ctx,
    page: 1,
    listId: ctx.params.listId ? Number(ctx.params.listId) : null,
  };
  // 未指定歌单时默认进入第一个歌单（全部收藏只能从右侧列表显式点选）。
  if (!view.listId) {
    let first = null;
    try {
      first = (await api.favorites.lists() || [])[0] || null;
    } catch (error) {
      handleError(error);
    }
    if (first) {
      view.listId = Number(first.id);
      const path = '/favorites/' + view.listId;
      if (ctx.path !== path) history.replaceState(null, '', '#' + path);
    }
  }
  await render(container, ctx, view);
}

async function render(container, ctx, view) {
  const root = document.createElement('div');
  root.className = 'page';

  const params = { page: view.page, page_size: PAGE_SIZE };
  if (view.listId) params.list_id = view.listId;

  const [lists, page] = await Promise.all([
    api.favorites.lists().catch((error) => {
      handleError(error);
      return [];
    }),
    api.favorites.list(params).catch((error) => {
      handleError(error);
      return null;
    }),
  ]);

  if (!page) {
    root.innerHTML = errorState('收藏加载失败');
    container.replaceChildren(root);
    root.querySelector('[data-retry]')?.addEventListener('click', () => render(container, ctx, view));
    return;
  }

  const tracks = (page.items || []).map((item) => item.track).filter(Boolean);
  const totalCount = lists.reduce((sum, item) => sum + Number(item.count || 0), 0);
  const current = lists.find((item) => Number(item.id) === view.listId);
  const currentName = current ? current.name : '全部收藏';

  // 列表接口没有封面字段时，为每个无封面的歌单拉一次第一首歌作为封面兜底。
  const coverByName = await fillListCovers(lists);
  const listRows = lists.map((list) => listRow({
    cover: coverHtml(coverByName.get(Number(list.id)) || '', list.name, { size: 'cover-sm' }),
    title: esc(list.name),
    sub: list.count + ' 首',
    actions: '<button class="icon-btn sm" type="button" data-action="list-menu" data-list-id="' +
      list.id + '" title="更多">' + icon('more') + '</button>',
    attributes: ' data-list-id="' + list.id + '"',
  })).join('');

  const tracksPanel =
    '<div class="panel">' +
      '<div class="panel-head">' +
        '<div class="fav-cover-title">' +
          coverHtml(coverByName.get(Number(view.listId)) || '', currentName, { size: 'cover-sm' }) +
          '<div class="section-title">' + esc(currentName) + '</div>' +
        '</div>' +
        '<div class="page-head-actions">' +
          '<button class="btn btn-sm btn-primary" type="button" data-play-all>播放全部</button>' +
        '</div>' +
      '</div>' +
      (tracks.length
        ? '<div class="panel-body tight track-list" id="fav-tracks">' +
            tracks.map((track, index) => trackRow(track, { index })).join('') +
          '</div>'
        : '<div class="panel-body">' +
            emptyState('star', '还没有收藏', '在歌曲上点星形收藏，就能加入歌单') +
          '</div>') +
    '</div>' +
    pagerHtml(page.page, page.total_pages);

  const listsPanel =
    '<div class="panel">' +
      '<div class="panel-head"><div class="section-title">收藏列表</div></div>' +
      '<div class="panel-body tight" id="fav-lists">' +
        listRow({
          cover: coverHtml('', '全部收藏', { size: 'cover-sm' }),
          title: '全部收藏',
          sub: totalCount + ' 首',
          attributes: ' data-all-lists="1"',
        }) +
        listRows +
        '<button class="btn btn-sm btn-soft btn-block" type="button" data-create-list>新建列表</button>' +
      '</div>' +
    '</div>';

  root.innerHTML =
    '<div class="page-head">' +
      '<div><h1 class="page-title">收藏</h1>' +
      '<div class="page-sub">' + esc(currentName) + ' · 共 ' + page.total + ' 首</div></div>' +
    '</div>' +
    '<div class="grid-2">' +
      '<div>' + tracksPanel + '</div>' +
      '<div class="side">' + listsPanel + '</div>' +
    '</div>';

  container.replaceChildren(root);

  const listsEl = root.querySelector('#fav-lists');
  listsEl?.addEventListener('click', (event) => {
    const menuBtn = event.target.closest('[data-action="list-menu"]');
    if (menuBtn) {
      event.preventDefault();
      event.stopPropagation();
      const list = lists.find((item) => Number(item.id) === Number(menuBtn.dataset.listId));
      if (list) openListMenu(menuBtn, list, view, container, ctx);
      return;
    }
    if (event.target.closest('[data-all-lists]')) {
      openAllList(container, view);
      return;
    }
    const row = event.target.closest('[data-list-id]');
    if (row) location.hash = '#/favorites/' + row.dataset.listId;
  });

  root.querySelector('[data-create-list]')?.addEventListener('click', async () => {
    const name = await promptDialog({ title: '新建收藏列表', label: '列表名称' });
    if (!name) return;
    try {
      await api.favorites.createList(name);
      toast('已创建收藏列表');
      await render(container, ctx, view);
    } catch (error) {
      handleError(error);
    }
  });

  root.querySelector('[data-play-all]')?.addEventListener('click', () => {
    if (!tracks.length) {
      toast('还没有收藏歌曲', 'warn');
      return;
    }
    player.play(tracks, 0, '收藏');
  });

  root.querySelectorAll('[data-page]').forEach((button) => {
    button.addEventListener('click', () => {
      const next = Number(button.dataset.page);
      if (!Number.isFinite(next) || next < 1) return;
      view.page = next;
      render(container, ctx, view);
    });
  });

  const trackListEl = root.querySelector('#fav-tracks');
  if (trackListEl) {
    attachTrackList(trackListEl, {
      getTracks: () => tracks,
      context: '收藏',
      onChange: () => render(container, ctx, view),
      // 从歌单移除只允许在此处（歌单页曲目的「更多」菜单）进行。
      menuItems: view.listId
        ? (track) => buildRemoveItem(track, view.listId, () => render(container, ctx, view))
        : null,
    });
  }
}

/** 显式点选「全部收藏」：只改当前视图，不改地址，刷新/再进入页面仍回到默认的第一个歌单。 */
function openAllList(container, view) {
  view.listId = null;
  view.page = 1;
  render(container, view.ctx, view);
}

/** 歌单没有封面时用第一首歌的专辑封面：列表项自带封面就直接用，否则并行取该歌单第一首歌。 */
async function fillListCovers(lists) {
  const result = new Map();
  await Promise.all(lists.map(async (list) => {
    const id = Number(list.id);
    if (list.cover_url) {
      result.set(id, list.cover_url);
      return;
    }
    if (Number(list.count) <= 0) return;
    try {
      const page = await api.favorites.list({ list_id: id, page: 1, page_size: 1 });
      const first = (page.items || [])[0]?.track;
      const cover = first?.album?.cover_url || '';
      if (cover) result.set(id, cover);
    } catch (error) {
      console.warn('歌单封面加载失败', id, error);
    }
  }));
  return result;
}

/** 歌单内歌曲的「从歌单移除」菜单项：只移除当前歌单；若已是最后一个歌单则取消收藏。 */
function buildRemoveItem(track, listId, onDone) {
  return [{
    label: '从歌单移除',
    icon: 'trash',
    danger: true,
    onClick: async () => {
      const confirmed = await confirmDialog({
        title: '从歌单移除',
        message: '确定把「' + (track.title || '这首歌') + '」从当前歌单中移除吗？',
        confirmText: '移除',
        danger: true,
      });
      if (!confirmed) return;
      try {
        const checked = await api.favorites.checkBatch([Number(track.id)]);
        const hit = (checked || []).find((item) => Number(item.track_id) === Number(track.id));
        const remaining = (hit?.list_ids || []).map(Number).filter((id) => id !== Number(listId));
        if (remaining.length) {
          await api.favorites.update(track.id, { list_ids: remaining });
        } else {
          // 已是最后一个歌单：直接取消这首歌的收藏。
          await api.favorites.remove(track.id);
        }
        toast('已移除');
        onDone?.();
      } catch (error) {
        handleError(error);
      }
    },
  }];
}

/** 收藏列表的更多菜单：重命名、删除。 */
function openListMenu(anchor, list, view, container, ctx) {
  showMenu(anchor, [
    {
      label: '重命名',
      icon: 'edit',
      onClick: async () => {
        const name = await promptDialog({
          title: '重命名收藏列表',
          label: '列表名称',
          value: list.name,
        });
        if (!name) return;
        try {
          await api.favorites.renameList(list.id, name);
          toast('已重命名');
          await render(container, ctx, view);
        } catch (error) {
          handleError(error);
        }
      },
    },
    { divider: true },
    {
      label: '删除列表',
      icon: 'trash',
      danger: true,
      onClick: async () => {
        const confirmed = await confirmDialog({
          title: '删除收藏列表',
          message: '确定要删除「' + list.name + '」吗？列表里的收藏会一并删除。',
          confirmText: '删除',
          danger: true,
        });
        if (!confirmed) return;
        try {
          await api.favorites.removeList(list.id);
          toast('已删除收藏列表');
          if (Number(list.id) === Number(view.listId)) {
            location.hash = '#/favorites';
            return;
          }
          await render(container, ctx, view);
        } catch (error) {
          handleError(error);
        }
      },
    },
  ]);
}

/** 分页条：只有一页时不显示。 */
function pagerHtml(page, totalPages) {
  if (!totalPages || totalPages <= 1) return '';
  const prev = '<button class="btn btn-sm btn-ghost" type="button" data-page="' + (page - 1) + '"' +
    (page > 1 ? '' : ' disabled') + '>上一页</button>';
  const next = '<button class="btn btn-sm btn-ghost" type="button" data-page="' + (page + 1) + '"' +
    (page < totalPages ? '' : ' disabled') + '>下一页</button>';
  return '<div class="center"><div class="inline">' + prev +
    '<span class="faint">第 ' + page + ' / ' + totalPages + ' 页</span>' + next +
    '</div></div>';
}
