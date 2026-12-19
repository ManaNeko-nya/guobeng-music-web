// 正在播放：大封面、歌词、播放控制。

import { api } from '../api.js';
import { coverHtml, emptyState } from '../components.js';
import { esc } from '../dom.js';
import { icon } from '../icons.js';
import { artistLinks, formatDuration } from '../format.js';
import { on, state } from '../store.js';
import { player } from '../player.js';
import { LyricsPanel } from '../lyrics.js';

export async function nowPlayingView(container, ctx) {
  const track = player.current;
  if (!track) {
    container.innerHTML = '<div class="page">' +
      '<button class="icon-btn u-mb-3" type="button" data-back title="返回上一页">' + icon('arrowLeft') + '</button>' +
      emptyState('music', '还没有在播放', '去首页选一张专辑开始听吧') +
      '</div>';
    container.querySelector('[data-back]').addEventListener('click', () => {
      location.hash = '#' + (state.nowPlayingFrom || '/');
    });
    return null;
  }

  container.innerHTML =
    '<div class="page nowplaying">' +
      '<div>' +
        '<button class="icon-btn u-mb-3" type="button" data-back title="返回上一页">' + icon('arrowLeft') + '</button>' +
        '<div class="nowplaying-cover">' + coverHtml(track.album?.cover_url, track.title) + '</div>' +
        '<div class="nowplaying-title">' + esc(track.title) + '</div>' +
        '<div class="nowplaying-artist">' + artistLinks(track) + '</div>' +
        '<div class="inline u-mt-5">' +
          '<button class="icon-btn" type="button" data-prev title="上一首">' + icon('prev') + '</button>' +
          '<button class="play-btn" type="button" data-toggle title="播放/暂停">' + icon('play') + '</button>' +
          '<button class="icon-btn" type="button" data-next title="下一首">' + icon('next') + '</button>' +
        '</div>' +
      '</div>' +
      '<div class="panel"><div class="panel-head">' +
        '<div class="section-title u-fs-15">歌词</div>' +
        '<div class="section-more" data-time>0:00</div>' +
      '</div>' +
      '<div class="panel-body"><div class="lyrics" id="lyrics"></div></div></div>' +
    '</div>';

  const lyricsEl = container.querySelector('#lyrics');
  const timeEl = container.querySelector('[data-time]');
  const panel = new LyricsPanel(lyricsEl);

  container.querySelector('[data-back]').addEventListener('click', () => {
    location.hash = '#' + (state.nowPlayingFrom || '/');
  });
  container.querySelector('[data-toggle]').addEventListener('click', () => player.toggle());
  container.querySelector('[data-prev]').addEventListener('click', () => player.previous());
  container.querySelector('[data-next]').addEventListener('click', () => player.next());

  await panel.load(track.id);

  const offTime = on('player:time', (seconds) => {
    panel.setTime(seconds);
    timeEl.textContent = formatDuration(seconds);
  });
  const offChange = on('player:change', (payload) => {
    if (payload.track && payload.track.id !== track.id) {
      location.hash = '#/nowplaying';
    }
  });

  return () => {
    offTime();
    offChange();
    panel.destroy();
  };
}
