// 首页：精选横幅 + 最近听过 + 随机推荐 + 最新歌曲，横向轨道优先。

import { api } from '../api.js';
import {
  albumCard,
  albumMetaLine,
  coverHtml,
  emptyState,
  mediaUrl,
  sectionHead,
  skeletonCards,
  trackTile,
} from '../components.js';
import { isLoggedIn } from '../store.js';
import { attachTrackList } from '../tracklist.js';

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
      '<div class="rail">' + random.map((album) => albumCard(album)).join('') + '</div>' +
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
      coverEl.innerHTML = coverHtml(album.cover_url, album.title);
      backdropEl.style.backgroundImage = album.cover_url
        ? 'url("' + mediaUrl(album.cover_url).replace(/"/g, '%22') + '")'
        : '';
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
