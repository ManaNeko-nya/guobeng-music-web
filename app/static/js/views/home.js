// 首页：精选横幅 + 最近听过 + 随机推荐 + 最新歌曲，横向轨道优先。

import { api } from '../api.js';
import {
  albumCard,
  albumMetaLine,
  coverHtml,
  emptyState,
  sectionHead,
  skeletonCards,
  trackTile,
} from '../components.js';
import { isAdmin, isLoggedIn } from '../store.js';
import { attachAlbumList, attachTrackList } from '../tracklist.js';
import { hydrateMedia, signedMediaUrl } from '../media.js';

function shuffle(list) {
  const copy = [...list];
  for (let i = copy.length - 1; i > 0; i -= 1) {
    const j = Math.floor(Math.random() * (i + 1));
    [copy[i], copy[j]] = [copy[j], copy[i]];
  }
  return copy;
}

export async function homeView(container) {
  container.innerHTML = '<div class="page">' + skeletonCards(8) + '</div>';

  const [recommended, randomAlbums, history, latest] = await Promise.all([
    api.albums.recommended({ limit: 6 }).catch((error) => {
      console.warn('推荐加载失败', error);
      return [];
    }),
    api.albums.list({ sort: 'views', page_size: 12 }).catch((error) => {
      console.warn('专辑加载失败', error);
      return { items: [] };
    }),
    isLoggedIn()
      ? api.history.list({ page_size: 10 }).catch((error) => {
          console.warn('历史加载失败', error);
          return { items: [] };
        })
      : Promise.resolve({ items: [] }),
    api.tracks.list({ sort: 'created_at', page_size: 12 }).catch((error) => {
      console.warn('最新歌曲加载失败', error);
      return { items: [] };
    }),
  ]);

  const featured = (recommended || []).slice(0, 5);
  const random = shuffle(randomAlbums.items || []).slice(0, 8);
  const recentTracks = (history.items || []).map((item) => item.track).filter(Boolean);
  const latestTracks = latest.items || [];

  const sections = [];

  if (featured.length) {
    sections.push(
      '<section class="hero-banner" id="hero-banner">' +
        '<div class="hero-banner-backdrop" id="hero-backdrop"></div>' +
        '<div class="hero-banner-cover" id="hero-cover"></div>' +
        '<div class="hero-banner-info">' +
          '<div class="hero-banner-kicker">精选专辑</div>' +
          '<div class="hero-banner-title" id="hero-title"></div>' +
          '<div class="hero-banner-meta" id="hero-meta"></div>' +
          '<div class="hero-banner-actions">' +
            '<button class="btn btn-primary" type="button" id="hero-open">查看专辑</button>' +
          '</div>' +
        '</div>' +
        '<div class="hero-banner-dots" id="hero-dots"></div>' +
      '</section>',
    );
  }

  if (recentTracks.length) {
    sections.push(
      '<section class="section">' +
      sectionHead('最近听过', { moreHref: '#/history', moreText: '全部历史' }) +
      '<div class="rail" id="home-recent">' +
      recentTracks.map((track) => trackTile(track)).join('') +
      '</div></section>',
    );
  }

  if (random.length) {
    sections.push(
      '<section class="section">' +
      sectionHead('随机推荐', { moreHref: '#/albums', moreText: '全部专辑' }) +
      '<div class="rail" id="home-albums">' + random.map((album) => albumCard(album, { showMore: isAdmin() })).join('') + '</div>' +
      '</section>',
    );
  }

  if (latestTracks.length) {
    sections.push(
      '<section class="section">' +
      sectionHead('最新歌曲', { moreHref: '#/tracks', moreText: '全部歌曲' }) +
      '<div class="rail" id="home-latest">' +
      latestTracks.map((track) => trackTile(track)).join('') +
      '</div></section>',
    );
  }

  container.innerHTML = '<div class="page">' +
    (sections.length ? sections.join('') : emptyState('disc', '曲库还是空的', '后端还没有可浏览的内容')) +
    '</div>';

  let index = 0;
  let timer = null;
  const banner = container.querySelector('#hero-banner');
  if (banner) {
    const coverEl = container.querySelector('#hero-cover');
    const backdropEl = container.querySelector('#hero-backdrop');
    const titleEl = container.querySelector('#hero-title');
    const metaEl = container.querySelector('#hero-meta');
    const dotsEl = container.querySelector('#hero-dots');

    const paint = (next) => {
      index = next;
      const album = featured[index];
      banner.dataset.albumId = album.id;
      // 头图是首屏大图：不走懒加载/异步解码，失败退回首字母。
      coverEl.innerHTML = coverHtml(album.cover_url, album.title, { eager: true });
      hydrateMedia(coverEl);
      const img = coverEl.querySelector('img');
      // 背景模糊层与封面共用同一个签名地址。
      const token = index;
      if (album.cover_url) {
        signedMediaUrl(album.cover_url).then((src) => {
          // 轮播切走后旧签名的回调不再覆盖当前横幅。
          if (index !== token) return;
          backdropEl.style.backgroundImage = src
            ? 'url("' + src.replace(/"/g, '%22') + '")'
            : '';
        });
      } else {
        backdropEl.style.backgroundImage = '';
      }
      if (img) {
        img.addEventListener('error', () => {
          img.hidden = true;
          const letter = coverEl.querySelector('.cover-letter');
          if (letter) letter.hidden = false;
        });
      }
      titleEl.textContent = album.title;
      metaEl.textContent = albumMetaLine(album);
      dotsEl.innerHTML = featured
        .map((_, i) => '<i class="' + (i === index ? 'is-active' : '') + '"></i>')
        .join('');
    };

    paint(0);
    banner.addEventListener('click', () => {
      location.hash = '#/album/' + banner.dataset.albumId;
    });
    if (featured.length > 1) {
      timer = setInterval(() => paint((index + 1) % featured.length), 6000);
    }
  }

  const albumsEl = container.querySelector('#home-albums');
  if (albumsEl) {
    attachAlbumList(albumsEl, {
      getAlbums: () => random,
      // 编辑完成后重载首页（保持当前路由）。
      onChange: () => window.dispatchEvent(new HashChangeEvent('hashchange')),
    });
  }
  const recentEl = container.querySelector('#home-recent');
  if (recentEl) {
    attachTrackList(recentEl, { getTracks: () => recentTracks, context: '最近听过' });
  }
  const latestEl = container.querySelector('#home-latest');
  if (latestEl) {
    attachTrackList(latestEl, { getTracks: () => latestTracks, context: '最新歌曲' });
  }

  return () => {
    if (timer) clearInterval(timer);
  };
}
