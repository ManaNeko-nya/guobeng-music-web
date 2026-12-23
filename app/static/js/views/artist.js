// 艺人详情：封面、专辑、歌曲分页。

import { api } from '../api.js';
import {
  albumCard,
  coverHtml,
  emptyState,
  errorState,
  sectionHead,
  skeletonCards,
  trackRow,
} from '../components.js';
import { esc } from '../dom.js';
import { icon } from '../icons.js';
import { isAdmin } from '../store.js';
import { player } from '../player.js';
import { attachAlbumList, attachTrackList } from '../tracklist.js';
import { handleError, toast } from '../ui.js';
import { openArtistEditor } from '../dialogs.js';

const TRACK_PAGE_SIZE = 20;

export async function artistView(container, ctx) {
  const artistId = Number(ctx.params.id);
  container.innerHTML = '<div class="page">' + skeletonCards(4) + '</div>';

  let artist;
  try {
    artist = await api.artists.detail(artistId);
  } catch (error) {
    handleError(error);
    container.innerHTML = '<div class="page">' +
      errorState(error.message || '打不开这个艺人') + '</div>';
    container.querySelector('[data-retry]')?.addEventListener('click', () => artistView(container, ctx));
    return;
  }

  const tracks = [];
  let page = 1;
  let totalPages = 1;
  let total = 0;

  function renderPage() {
    const albums = artist.albums || [];
    const canManage = isAdmin();

    container.innerHTML =
      '<div class="page">' +
        '<div class="hero">' +
          '<div class="hero-cover">' + coverHtml(artist.cover_url, artist.name, { round: true }) + '</div>' +
          '<div class="hero-meta">' +
            '<div class="hero-kicker">艺人</div>' +
            '<h1 class="hero-title">' + esc(artist.name) + '</h1>' +
            '<div class="hero-sub">' +
              esc(artist.album_count ?? 0) + ' 张专辑 · ' + esc(artist.track_count ?? 0) + ' 首歌曲' +
            '</div>' +
            (artist.bio ? '<div class="hero-desc">' + esc(artist.bio) + '</div>' : '') +
            '<div class="hero-actions">' +
              '<button class="btn btn-primary btn-lg" type="button" data-play-all>' +
                icon('play') + '播放全部歌曲</button>' +
              (canManage
                ? '<button class="btn btn-ghost btn-lg" type="button" data-edit>' + icon('edit') + '编辑艺人</button>'
                : '') +
            '</div>' +
          '</div>' +
        '</div>' +

        '<section class="section">' +
          sectionHead('专辑') +
          (albums.length
            ? '<div class="card-grid" id="artist-albums">' +
              albums.map((album) => albumCard(album, { showMore: canManage })).join('') +
              '</div>'
            : emptyState('disc', '还没有专辑', '这位艺人暂时没有公开的专辑')) +
        '</section>' +

        '<section class="section">' +
          sectionHead('歌曲') +
          '<div id="artist-songs"></div>' +
        '</section>' +
      '</div>';

    container.querySelector('[data-play-all]')?.addEventListener('click', playAll);
    const albumListEl = container.querySelector('#artist-albums');
    if (albumListEl) {
      attachAlbumList(albumListEl, { getAlbums: () => artist.albums || [], onChange: () => reload() });
    }
    container.querySelector('[data-edit]')?.addEventListener('click', () => {
      openArtistEditor({
        artist,
        onDone: (result) => {
          // 删除当前艺人后详情页已不存在，回到艺人列表。
          if (result?.deleted) {
            location.hash = '#/artists';
            return;
          }
          reload();
        },
      });
    });
  }

  function renderSongs() {
    const box = container.querySelector('#artist-songs');
    if (!box) return;

    box.innerHTML =
      (tracks.length
        ? '<div class="track-list">' +
          tracks.map((track, index) => trackRow(track, {
            index: (page - 1) * TRACK_PAGE_SIZE + index,
            context: artist.name,
          })).join('') +
          '</div>'
        : emptyState('music', '还没有歌曲', '这位艺人暂时没有公开的歌曲')) +
      '<div class="inline">' +
        '<button class="btn btn-sm" type="button" data-prev' + (page <= 1 ? ' disabled' : '') + '>上一页</button>' +
        '<span class="faint">第 ' + page + ' / ' + totalPages + ' 页</span>' +
        '<button class="btn btn-sm" type="button" data-next' +
          (page >= totalPages ? ' disabled' : '') + '>下一页</button>' +
      '</div>';

    const listEl = box.querySelector('.track-list');
    if (listEl) {
      attachTrackList(listEl, {
        getTracks: () => tracks,
        context: artist.name,
        onChange: () => { loadSongs(page); },
      });
    }
    box.querySelector('[data-prev]')?.addEventListener('click', () => { loadSongs(page - 1); });
    box.querySelector('[data-next]')?.addEventListener('click', () => { loadSongs(page + 1); });
  }

  async function loadSongs(nextPage) {
    if (nextPage < 1) return;
    try {
      const data = await api.artists.tracks(artistId, { page: nextPage, page_size: TRACK_PAGE_SIZE });
      page = data.page || nextPage;
      totalPages = data.total_pages || 1;
      total = data.total ?? tracks.length;
      tracks.length = 0;
      tracks.push(...(data.items || []));
      renderSongs();
    } catch (error) {
      handleError(error);
    }
  }

  async function playAll() {
    try {
      if (!total && !tracks.length) {
        toast('这位艺人还没有歌曲', 'warn');
        return;
      }
      const list = await loadAllTracks();
      if (!list.length) {
        toast('这位艺人还没有歌曲', 'warn');
        return;
      }
      player.play(list, 0, artist.name);
    } catch (error) {
      handleError(error);
    }
  }

  /** 拉取该艺人的全部歌曲；后端 page_size 上限为 100，需要分批取。 */
  async function loadAllTracks() {
    const list = [];
    const size = Math.min(Math.max(total, 1), 100);
    let page = 1;
    let pages = 1;
    do {
      const data = await api.artists.tracks(artistId, { page, page_size: size });
      list.push(...(data.items || []));
      pages = data.total_pages || 1;
      page += 1;
    } while (page <= pages);
    return list;
  }

  async function reload() {
    try {
      artist = await api.artists.detail(artistId);
      renderPage();
      await loadSongs(page);
    } catch (error) {
      handleError(error);
    }
  }

  renderPage();
  await loadSongs(1);
}
