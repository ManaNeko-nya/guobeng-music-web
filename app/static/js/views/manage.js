// 作品管理：我的专辑、我的艺人，以及单张专辑的曲目管理。

import { api } from '../api.js';
import {
  coverHtml,
  emptyState,
  errorState,
  listRow,
  sectionHead,
  skeletonRows,
  trackRow,
} from '../components.js';
import { esc, html, raw } from '../dom.js';
import { icon } from '../icons.js';
import { albumTypeLabel, formatDate } from '../format.js';
import { isAdmin, isLoggedIn } from '../store.js';
import { attachTrackList } from '../tracklist.js';
import { confirmDialog, handleError, toast } from '../ui.js';
import {
  openAlbumEditor,
  openArtistEditor,
  openTrackEditor,
  openUploadTrack,
} from '../dialogs.js';

/** 一页最多拉 100 条，后端分页上限也是 100。 */
const PAGE_SIZE = 100;

export async function manageView(container, ctx) {
  if (!isLoggedIn()) {
    container.innerHTML = '<div class="page">' +
      emptyState(
        'lock',
        '请先登录',
        '登录后才能管理自己的作品',
        '<a class="btn btn-primary" href="#/login">去登录</a>',
      ) +
      '</div>';
    return;
  }

  const albumId = ctx.params.id ? Number(ctx.params.id) : 0;
  container.innerHTML = '<div class="page" data-manage-root></div>';
  const root = container.querySelector('[data-manage-root]');

  // 视图级数据：渲染、点击处理与刷新共用同一份。
  const view = {
    mode: albumId ? 'album' : 'overview',
    album: null,
    tracks: [],
    albums: [],
    artists: [],
    allAlbums: [],
    trackListEl: null,
  };

  root.addEventListener('click', (event) => {
    handleClick(event, view, root);
  });

  if (albumId) {
    await renderAlbumPage(root, view, albumId);
    return;
  }
  await renderOverview(root, view);
}

/* ------------------------------ 总览 ------------------------------ */

async function renderOverview(root, view) {
  root.innerHTML =
    '<div class="page-head">' +
      '<div class="grow">' +
        '<div class="page-title">作品管理</div>' +
        '<div class="page-sub">创建与维护你的专辑、艺人和曲目</div>' +
      '</div>' +
      '<div class="page-head-actions">' +
        '<button class="btn btn-primary" type="button" data-action="create-album">' +
          icon('plus') + '新建专辑</button>' +
        '<button class="btn" type="button" data-action="create-artist">' +
          icon('plus') + '新建艺人</button>' +
      '</div>' +
    '</div>' +
    '<div class="section">' + sectionHead('我的专辑') +
      '<div data-list="mine-albums">' + skeletonRows(3) + '</div>' +
    '</div>' +
    '<div class="section">' + sectionHead('我的艺人') +
      '<div data-list="mine-artists">' + skeletonRows(2) + '</div>' +
    '</div>' +
    (isAdmin()
      ? '<div class="section">' + sectionHead('全库专辑') +
          '<div data-list="all-albums">' + skeletonRows(3) + '</div>' +
        '</div>'
      : '');

  await loadOverview(root, view);
}

async function loadOverview(root, view) {
  const jobs = [
    fillList(root, 'mine-albums', () => api.albums.mine({ page: 1, page_size: PAGE_SIZE }), (data) => {
      view.albums = data.items || [];
      return view.albums.map(albumRowHtml).join('');
    }, emptyState('disc', '还没有专辑', '点击右上角「新建专辑」创建第一张专辑')),

    fillList(root, 'mine-artists', () => api.artists.mine({ page: 1, page_size: PAGE_SIZE }), (data) => {
      view.artists = data.items || [];
      return view.artists.map(artistRowHtml).join('');
    }, emptyState('mic', '还没有艺人', '点击右上角「新建艺人」创建第一个艺人')),
  ];

  if (isAdmin()) {
    jobs.push(fillList(root, 'all-albums', () => api.albums.list({ page: 1, page_size: PAGE_SIZE }), (data) => {
      view.allAlbums = data.items || [];
      return view.allAlbums.map(albumRowHtml).join('');
    }, emptyState('disc', '曲库是空的', '后端还没有任何专辑')));
  }

  await Promise.all(jobs);
}

async function fillList(root, key, loader, render, empty) {
  const box = root.querySelector('[data-list="' + key + '"]');
  if (!box) return;
  try {
    const data = await loader();
    const content = render(data);
    box.innerHTML = content || empty;
  } catch (error) {
    handleError(error);
    box.innerHTML = errorState(error.message || '加载失败');
  }
}

function albumRowHtml(album) {
  const artists = (album.artists || []).map((item) => item.name).filter(Boolean).join(' / ') ||
    album.artist?.name || '未知艺人';
  const isPublic = album.is_public !== false;

  const title = html`<a href="#/album/${album.id}">${album.title}</a>${raw(
    isPublic ? '' : ' <span class="badge badge-warn">私有</span>',
  )}`;
  const sub = html`${artists} · ${album.track_count ?? 0} 首 · ${isPublic ? '公开' : '私有'}`;

  const actions =
    '<button class="icon-btn" type="button" data-action="edit-album" data-id="' + esc(album.id) +
      '" title="编辑专辑">' + icon('edit') + '</button>' +
    '<button class="icon-btn" type="button" data-action="manage-album" data-id="' + esc(album.id) +
      '" title="管理曲目">' + icon('music') + '</button>' +
    '<button class="icon-btn" type="button" data-action="remove-album" data-id="' + esc(album.id) +
      '" title="删除专辑">' + icon('trash') + '</button>';

  return listRow({
    cover: coverHtml(album.cover_url, album.title, { size: 'cover-sm' }),
    title,
    sub,
    actions,
  });
}

function artistRowHtml(artist) {
  const title = html`<a href="#/artist/${artist.id}">${artist.name}</a>`;
  const sub = html`${artist.album_count ?? 0} 张专辑 · ${artist.track_count ?? 0} 首`;

  const actions =
    '<button class="icon-btn" type="button" data-action="edit-artist" data-id="' + esc(artist.id) +
      '" title="编辑艺人">' + icon('edit') + '</button>' +
    '<button class="icon-btn" type="button" data-action="remove-artist" data-id="' + esc(artist.id) +
      '" title="删除艺人">' + icon('trash') + '</button>';

  return listRow({
    cover: coverHtml(artist.cover_url, artist.name, { round: true, size: 'cover-sm' }),
    title,
    sub,
    actions,
  });
}

/* ------------------------------ 单张专辑 ------------------------------ */

async function renderAlbumPage(root, view, albumId) {
  root.innerHTML = skeletonRows(6);
  try {
    const album = await api.albums.detail(albumId);
    view.album = album;
    view.tracks = album.tracks || [];
    renderAlbumBody(root, view);
  } catch (error) {
    handleError(error);
    root.innerHTML = emptyState(
      'alert',
      '打不开这张专辑',
      error.message || '专辑不存在或没有访问权限',
    );
  }
}

function renderAlbumBody(root, view) {
  const album = view.album;
  const artists = album.artists || [];
  const artistText = artists.length
    ? artists
        .map((item) => '<a href="#/artist/' + esc(item.id) + '">' + esc(item.name) + '</a>')
        .join('、')
    : '未知艺人';

  const infoRows = [
    ['类型', albumTypeLabel(album.album_type)],
    ['发行日期', formatDate(album.release_date)],
    ['评分', album.score ? String(album.score) : '—'],
    ['曲目', (album.track_count ?? view.tracks.length) + ' 首'],
    ['专辑 ID', String(album.id)],
    ['可见性', album.is_public === false ? '私有' : '公开'],
  ];

  root.innerHTML =
    '<div class="inline">' +
      '<a class="btn btn-ghost btn-sm" href="#/manage">' + icon('arrowLeft') + '返回作品管理</a>' +
    '</div>' +
    '<div class="hero">' +
      '<div class="hero-cover">' + coverHtml(album.cover_url, album.title) + '</div>' +
      '<div class="hero-meta">' +
        '<div class="hero-kicker">管理专辑</div>' +
        '<h1 class="hero-title">' + esc(album.title) + '</h1>' +
        '<div class="hero-sub">' + artistText + '</div>' +
        '<div class="hero-actions">' +
          '<button class="btn" type="button" data-action="edit-album">' +
            icon('edit') + '编辑专辑</button>' +
          '<button class="btn btn-primary" type="button" data-action="upload-track">' +
            icon('upload') + '上传音频</button>' +
          '<button class="btn" type="button" data-action="add-track">' +
            icon('plus') + '添加歌曲</button>' +
          '<button class="btn btn-danger" type="button" data-action="remove-album">' +
            icon('trash') + '删除专辑</button>' +
        '</div>' +
      '</div>' +
    '</div>' +
    '<div class="grid-2">' +
      '<div>' +
        '<div class="section">' + sectionHead('曲目') +
          '<div class="panel"><div class="panel-body tight track-list" data-tracks>' +
            trackListHtml(view) +
          '</div></div>' +
        '</div>' +
      '</div>' +
      '<div class="side">' +
        '<div class="panel">' +
          '<div class="panel-head"><div class="section-title">专辑信息</div></div>' +
          '<div class="panel-body"><div class="kv">' +
            infoRows.map(([key, value]) =>
              '<div class="kv-row"><span class="faint nowrap">' + esc(key) + '</span>' +
              '<span class="grow right">' + esc(value) + '</span></div>').join('') +
          '</div></div>' +
        '</div>' +
      '</div>' +
    '</div>';

  bindTrackList(root, view);
}

function trackListHtml(view) {
  if (!view.tracks.length) {
    return emptyState('music', '这张专辑还没有歌曲', '可以上传音频或添加外部音频地址');
  }
  return trackRowsHtml(view.tracks, view.album.title);
}

function trackRowsHtml(tracks, context) {
  return tracks.map((track, index) => trackRow(track, {
    index,
    showAlbum: false,
    context,
    extraActions:
      '<button class="icon-btn sm" type="button" data-action="move-up" title="上移">' +
        icon('arrowUp') + '</button>' +
      '<button class="icon-btn sm" type="button" data-action="move-down" title="下移">' +
        icon('arrowDown') + '</button>',
  })).join('');
}

/** 曲目列表的播放 / 收藏 / 更多菜单统一交给 attachTrackList，同一个元素只接一次。 */
function bindTrackList(root, view) {
  const listEl = root.querySelector('[data-tracks]');
  if (!listEl || !view.tracks.length) return;
  if (view.trackListEl === listEl) return;
  attachTrackList(listEl, {
    getTracks: () => view.tracks,
    context: view.album.title,
    onChange: () => reloadAlbum(root, view),
  });
  view.trackListEl = listEl;
}

async function reloadAlbum(root, view) {
  if (!view.album) return;
  try {
    const album = await api.albums.detail(view.album.id);
    view.album = album;
    view.tracks = album.tracks || [];
    renderAlbumBody(root, view);
  } catch (error) {
    handleError(error);
  }
}

/** 重新渲染曲目区（元素不变，事件委托照旧生效）。 */
function renderTracks(root, view) {
  const listEl = root.querySelector('[data-tracks]');
  if (!listEl) return;
  listEl.innerHTML = trackListHtml(view);
}

/* ------------------------------ 交互 ------------------------------ */

async function handleClick(event, view, root) {
  try {
    if (event.target.closest('[data-retry]')) {
      if (view.mode === 'overview') await loadOverview(root, view);
      else await reloadAlbum(root, view);
      return;
    }

    const button = event.target.closest('[data-action]');
    if (!button) return;
    const action = button.dataset.action;
    const id = Number(button.dataset.id);

    if (view.mode === 'overview') {
      await handleOverviewAction(action, id, view, root);
      return;
    }
    await handleAlbumAction(action, button, view, root);
  } catch (error) {
    handleError(error);
  }
}

async function handleOverviewAction(action, id, view, root) {
  if (action === 'create-album') {
    openAlbumEditor({ onDone: () => loadOverview(root, view) });
    return;
  }
  if (action === 'create-artist') {
    openArtistEditor({ onDone: () => loadOverview(root, view) });
    return;
  }
  if (action === 'edit-album') {
    const album = findAlbum(view, id);
    if (!album) return;
    openAlbumEditor({ album, onDone: () => loadOverview(root, view) });
    return;
  }
  if (action === 'manage-album') {
    location.hash = '#/manage/album/' + id;
    return;
  }
  if (action === 'remove-album') {
    const album = findAlbum(view, id);
    const confirmed = await confirmDialog({
      title: '删除专辑',
      message: '确定要删除专辑「' + (album?.title || '') +
        '」吗？专辑下的歌曲、评论、收藏与播放历史会一并删除。',
      confirmText: '删除',
      danger: true,
    });
    if (!confirmed) return;
    try {
      await api.albums.remove(id);
    } catch (error) {
      handleError(error);
      return;
    }
    toast('专辑已删除');
    await loadOverview(root, view);
    return;
  }
  if (action === 'edit-artist') {
    const artist = view.artists.find((item) => item.id === id);
    if (!artist) return;
    openArtistEditor({ artist, onDone: () => loadOverview(root, view) });
    return;
  }
  if (action === 'remove-artist') {
    const artist = view.artists.find((item) => item.id === id);
    const confirmed = await confirmDialog({
      title: '删除艺人',
      message: '确定要删除艺人「' + (artist?.name || '') +
        '」吗？该艺人名下的专辑与歌曲会一并删除。',
      confirmText: '删除',
      danger: true,
    });
    if (!confirmed) return;
    try {
      await api.artists.remove(id);
    } catch (error) {
      handleError(error);
      return;
    }
    toast('艺人已删除');
    await loadOverview(root, view);
  }
}

async function handleAlbumAction(action, button, view, root) {
  const album = view.album;
  if (!album) return;

  if (action === 'edit-album') {
    openAlbumEditor({ album, onDone: () => reloadAlbum(root, view) });
    return;
  }
  if (action === 'upload-track') {
    openUploadTrack({ album, onDone: () => reloadAlbum(root, view) });
    return;
  }
  if (action === 'add-track') {
    openTrackEditor({ albumId: album.id, onDone: () => reloadAlbum(root, view) });
    return;
  }
  if (action === 'remove-album') {
    const confirmed = await confirmDialog({
      title: '删除专辑',
      message: '确定要删除专辑「' + (album.title || '') +
        '」吗？专辑下的歌曲、评论、收藏与播放历史会一并删除。',
      confirmText: '删除',
      danger: true,
    });
    if (!confirmed) return;
    try {
      await api.albums.remove(album.id);
    } catch (error) {
      handleError(error);
      return;
    }
    toast('专辑已删除');
    location.hash = '#/manage';
    return;
  }
  if (action === 'move-up' || action === 'move-down') {
    await moveTrack(button, action, view, root);
  }
}

/** 上移 / 下移：本地先换序并重绘，再一次性提交完整顺序；失败回滚。 */
async function moveTrack(button, action, view, root) {
  const row = button.closest('[data-track-id]');
  if (!row) return;
  const index = Number(row.dataset.trackIndex);
  const target = action === 'move-up' ? index - 1 : index + 1;
  if (!Number.isInteger(index) || target < 0 || target >= view.tracks.length) return;

  const original = view.tracks.slice();
  const next = original.slice();
  const [item] = next.splice(index, 1);
  next.splice(target, 0, item);
  view.tracks = next;
  renderTracks(root, view);

  try {
    await api.albums.reorder(view.album.id, next.map((track) => track.id));
    toast('顺序已保存');
  } catch (error) {
    handleError(error);
    view.tracks = original;
    renderTracks(root, view);
  }
}

function findAlbum(view, id) {
  return view.albums.find((item) => item.id === id) ||
    view.allAlbums.find((item) => item.id === id) ||
    null;
}
