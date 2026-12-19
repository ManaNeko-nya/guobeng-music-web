// 首页：推荐、最近更新、艺人、继续聆听。

import { api } from '../api.js';
import { albumCard, artistCard, emptyState, sectionHead, skeletonCards, trackRow } from '../components.js';
import { esc } from '../dom.js';
import { isLoggedIn } from '../store.js';
import { handleError } from '../ui.js';
import { attachTrackList } from '../tracklist.js';

export async function homeView(container, ctx) {
  container.innerHTML = '<div class="page">' + skeletonCards(8) + '</div>';

  const [recommended, recent, artists, history] = await Promise.all([
    api.albums.recommended({ limit: 8 }).catch((error) => {
      console.warn('推荐加载失败', error);
      return [];
    }),
    api.albums.list({ sort: 'updated_at', page_size: 12 }).catch((error) => {
      console.warn('最新专辑加载失败', error);
      return { items: [] };
    }),
    api.artists.list({ page_size: 12, sort: 'albums' }).catch((error) => {
      console.warn('艺人加载失败', error);
      return { items: [] };
    }),
    isLoggedIn()
      ? api.history.list({ page_size: 6 }).catch((error) => {
          console.warn('历史加载失败', error);
          return { items: [] };
        })
      : Promise.resolve({ items: [] }),
  ]);

  const sections = [];

  if (recommended.length) {
    sections.push(
      '<section class="section">' +
      sectionHead('推荐专辑') +
      '<div class="card-grid">' + recommended.map((album) => albumCard(album)).join('') + '</div>' +
      '</section>',
    );
  }

  if (history.items?.length) {
    sections.push(
      '<section class="section">' +
      sectionHead('继续聆听', { moreHref: '#/history', moreText: '全部历史' }) +
      '<div class="track-list" id="home-history">' +
      history.items.map((item, index) => trackRow(item.track || {}, {
        index,
        showFavorite: false,
        context: '继续聆听',
        extraActions: '<span class="faint">' + Math.round(item.progress_sec || 0) + ' 秒</span>',
      })).join('') +
      '</div></section>',
    );
  }

  const recentItems = recent.items || [];
  if (recentItems.length) {
    sections.push(
      '<section class="section">' +
      sectionHead('最近更新', { moreHref: '#/albums' }) +
      '<div class="card-grid">' + recentItems.map((album) => albumCard(album)).join('') + '</div>' +
      '</section>',
    );
  }

  const artistItems = artists.items || [];
  if (artistItems.length) {
    sections.push(
      '<section class="section">' +
      sectionHead('艺人', { moreHref: '#/artists' }) +
      '<div class="card-grid">' + artistItems.map((artist) => artistCard(artist)).join('') + '</div>' +
      '</section>',
    );
  }

  container.innerHTML = '<div class="page">' +
    (sections.length ? sections.join('') : emptyState('disc', '曲库还是空的', '后端还没有可浏览的内容')) +
    '</div>';

  const historyEl = container.querySelector('#home-history');
  if (historyEl) {
    attachTrackList(historyEl, {
      getTracks: () => (history.items || []).map((item) => item.track).filter(Boolean),
      context: '继续聆听',
    });
  }
}
