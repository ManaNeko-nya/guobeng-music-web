// 专辑详情：封面、曲目、播放、编辑入口。

import { api } from '../api.js';
import {
  albumMetaLine,
  coverHtml,
  emptyState,
  tagChips,
  trackRow,
} from '../components.js';
import { esc } from '../dom.js';
import { icon } from '../icons.js';
import { albumTypeLabel, formatDate } from '../format.js';
import { isAdmin, isLoggedIn } from '../store.js';
import { player } from '../player.js';
import { attachTrackList } from '../tracklist.js';
import { handleError, showMenu, toast } from '../ui.js';
import { openAlbumEditor } from '../dialogs.js';

export async function albumView(container, ctx) {
  const albumId = Number(ctx.params.id);
  container.innerHTML = '<div class="page"><div class="skeleton skeleton-block"></div></div>';

  let album;
  try {
    album = await api.albums.detail(albumId);
  } catch (error) {
    container.innerHTML = '<div class="page">' +
      emptyState('alert', '打不开这张专辑', error.message || '专辑不存在或没有访问权限') +
      '</div>';
    return;
  }

  const tracks = album.tracks || [];
  const canManage = isAdmin();
  const artists = album.artists || [];

  const infoRows = [
    ['类型', albumTypeLabel(album.album_type)],
    ['发行日期', formatDate(album.release_date)],
    ['评分', album.score ? String(album.score) : '—'],
    ['曲目', album.track_count + ' 首'],
    ['播放量', String(album.view_count ?? 0)],
    ['专辑 ID', String(album.id)],
  ];

  container.innerHTML =
    '<div class="page">' +
      '<div class="hero">' +
        '<div class="hero-cover">' + coverHtml(album.cover_url, album.title) + '</div>' +
        '<div class="hero-meta">' +
          '<div class="hero-kicker">' + albumTypeLabel(album.album_type) + '</div>' +
          '<h1 class="hero-title">' + esc(album.title) + '</h1>' +
          '<div class="hero-sub">' +
            artists.map((item) => '<a href="#/artist/' + item.id + '">' + esc(item.name) + '</a>').join('、') +
            (album.release_date ? ' · ' + esc(album.release_date) : '') +
          '</div>' +
          tagChips(album.tags) +
          (album.description ? '<div class="hero-desc">' + esc(album.description) + '</div>' : '') +
          '<div class="hero-actions">' +
            '<button class="btn btn-primary btn-lg" type="button" data-play-all>' + icon('play') + '播放全部</button>' +
            '<button class="btn btn-ghost btn-lg" type="button" data-shuffle>' + icon('shuffle') + '随机播放</button>' +
            (canManage ? '<button class="icon-btn" type="button" data-more title="更多">' + icon('more') + '</button>' : '') +
          '</div>' +
        '</div>' +
      '</div>' +

      '<div class="grid-2">' +
        '<div>' +
          (tracks.length
            ? '<div class="panel"><div class="panel-body tight track-list" id="album-tracks">' +
              tracks.map((track, index) => trackRow(track, { index, showAlbum: false, context: album.title })).join('') +
              '</div></div>'
            : emptyState('music', '这张专辑还没有歌曲', '可以在作品管理里上传音频')) +
        '</div>' +
        '<div class="side">' +
          '<div class="panel"><div class="panel-head"><div class="section-title u-fs-15">专辑信息</div></div>' +
          '<div class="panel-body"><div class="kv">' +
          infoRows.map(([key, value]) =>
            '<div class="kv-row"><span class="kv-key">' + esc(key) + '</span>' +
            '<span class="kv-val">' + esc(value) + '</span></div>').join('') +
          '</div></div></div>' +
        '</div>' +
      '</div>' +
    '</div>';

  const listEl = container.querySelector('#album-tracks');
  attachTrackList(listEl, {
    getTracks: () => tracks,
    context: album.title,
    onChange: () => reload(container, ctx),
  });

  container.querySelector('[data-play-all]').addEventListener('click', () => {
    if (!tracks.length) {
      toast('这张专辑还没有歌曲', 'warn');
      return;
    }
    player.play(tracks, 0, album.title);
  });
  container.querySelector('[data-shuffle]').addEventListener('click', () => {
    if (!tracks.length) {
      toast('这张专辑还没有歌曲', 'warn');
      return;
    }
    const start = Math.floor(Math.random() * tracks.length);
    player.play(tracks, start, album.title);
  });
  container.querySelector('[data-more]')?.addEventListener('click', (event) => {
    const items = buildMenu(album, canManage, () => reload(container, ctx));
    if (!items.length) return;
    showMenu(event.currentTarget, items);
  });
}

function buildMenu(album, canManage, reload) {
  const items = [];
  if (canManage) {
    items.push({
      label: '编辑专辑',
      icon: 'edit',
      onClick: () => openAlbumEditor({ album, onDone: reload }),
    });
    items.push({
      label: '在管理页打开',
      icon: 'upload',
      onClick: () => { location.hash = '#/manage/album/' + album.id; },
    });
  }
  return items;
}

async function reload(container, ctx) {
  try {
    const album = await api.albums.detail(Number(ctx.params.id));
    const tracks = album.tracks || [];
    const listEl = container.querySelector('#album-tracks');
    if (listEl) {
      listEl.innerHTML = tracks
        .map((track, index) => trackRow(track, { index, showAlbum: false, context: album.title }))
        .join('');
    }
  } catch (error) {
    handleError(error, { silent: true });
  }
}
