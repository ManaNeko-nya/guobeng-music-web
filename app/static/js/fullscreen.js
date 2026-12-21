// 全局播放卡片：常驻 DOM，展开/收起走 transform 过渡，不做路由跳转。
// 只有这里维护浮层的状态与事件，其它模块只调用 fullscreen.open() / close()。

import { applyAmbient } from './ambient.js';
import { coverHtml } from './components.js';
import { openComments } from './comments.js';
import { icon } from './icons.js';
import { artistNames, formatDuration } from './format.js';
import { on } from './store.js';
import { modeIcon, modeLabel, player, openQueue } from './player.js';
import { openTrackMenu } from './tracklist.js';
import { LyricsPanel } from './lyrics.js';
import { toast } from './ui.js';

const root = document.getElementById('player-overlay');
const els = {
  head: document.getElementById('overlay-head'),
  collapse: document.getElementById('overlay-collapse'),
  more: document.getElementById('overlay-more'),
  cover: document.getElementById('overlay-cover'),
  kicker: document.getElementById('overlay-kicker'),
  title: document.getElementById('overlay-title'),
  artist: document.getElementById('overlay-artist'),
  lyrics: document.getElementById('overlay-lyrics'),
  seek: document.getElementById('overlay-seek'),
  fill: document.getElementById('overlay-fill'),
  thumb: document.getElementById('overlay-thumb'),
  cur: document.getElementById('overlay-cur'),
  dur: document.getElementById('overlay-dur'),
  prev: document.getElementById('overlay-prev'),
  toggle: document.getElementById('overlay-toggle'),
  next: document.getElementById('overlay-next'),
  comments: document.getElementById('overlay-comments'),
  queue: document.getElementById('overlay-queue'),
  mode: document.getElementById('overlay-mode'),
};

let panel = null;
let offTime = null;
let offChange = null;
let open = false;
let lastTrackId = null;
let lastPlayState = null;
let closeTimer = null;

function renderTrack() {
  const track = player.current;
  if (!track) return;
  const cover = track.album?.cover_url || '';
  // 与迷你播放条同一套封面主色变量，展开前后背景一致。
  applyAmbient(root, cover);
  els.cover.innerHTML = coverHtml(cover, track.title);
  els.title.textContent = track.title;
  els.artist.textContent = artistNames(track);
  els.kicker.textContent = player.context ? '正在播放 · ' + player.context : '正在播放';
  lastTrackId = track.id;
  renderProgress();
  renderMode();
}

function renderProgress() {
  const ratio = player.duration > 0 ? Math.min(1, player.position / player.duration) : 0;
  els.fill.style.width = (ratio * 100).toFixed(2) + '%';
  els.thumb.style.left = (ratio * 100).toFixed(2) + '%';
  els.cur.textContent = formatDuration(player.position);
  els.dur.textContent = formatDuration(player.duration);
  els.seek.setAttribute('aria-valuenow', String(Math.round(ratio * 100)));
  const playing = player.playing;
  if (playing !== lastPlayState) {
    lastPlayState = playing;
    els.toggle.innerHTML = icon(playing ? 'pause' : 'play');
    els.toggle.setAttribute('aria-label', playing ? '暂停' : '播放');
  }
}

function renderMode() {
  els.mode.innerHTML = icon(modeIcon(player.mode));
  els.mode.setAttribute('aria-label', modeLabel(player.mode));
  els.mode.title = modeLabel(player.mode);
}

function seekRatio(event) {
  const rect = els.seek.getBoundingClientRect();
  const x = (event.touches ? event.touches[0].clientX : event.clientX) - rect.left;
  player.seek(Math.min(1, Math.max(0, x / rect.width)) * player.duration);
}

function initSeek() {
  let dragging = false;
  els.seek.addEventListener('pointerdown', (event) => {
    dragging = true;
    els.seek.setPointerCapture(event.pointerId);
    seekRatio(event);
  });
  els.seek.addEventListener('pointermove', (event) => {
    if (dragging) seekRatio(event);
  });
  els.seek.addEventListener('pointerup', (event) => {
    dragging = false;
    els.seek.releasePointerCapture?.(event.pointerId);
  });
  els.seek.addEventListener('keydown', (event) => {
    if (event.key === 'ArrowLeft') player.seek(player.position - 5);
    else if (event.key === 'ArrowRight') player.seek(player.position + 5);
    else return;
    event.preventDefault();
  });
}

/* 顶部下拖收起：只在 head 上手势，避免误触控制区。 */
function initDrag() {
  let startY = 0;
  let dy = 0;
  let dragging = false;
  els.head.addEventListener('pointerdown', (event) => {
    if (event.target.closest('button')) return;
    dragging = true;
    startY = event.clientY;
    dy = 0;
    els.head.setPointerCapture(event.pointerId);
  });
  els.head.addEventListener('pointermove', (event) => {
    if (!dragging) return;
    dy = Math.max(0, event.clientY - startY);
    root.style.setProperty('--drag-y', dy + 'px');
  });
  const finish = (event) => {
    if (!dragging) return;
    dragging = false;
    els.head.releasePointerCapture?.(event.pointerId);
    if (dy > 120) fullscreen.close();
    else root.style.setProperty('--drag-y', '0px');
  };
  els.head.addEventListener('pointerup', finish);
  els.head.addEventListener('pointercancel', finish);
}

function initEvents() {
  els.collapse.addEventListener('click', () => fullscreen.close());
  els.toggle.addEventListener('click', () => player.toggle());
  els.prev.addEventListener('click', () => player.previous());
  els.next.addEventListener('click', () => player.next());
  els.comments.addEventListener('click', () => {
    if (player.current) openComments(player.current);
  });
  els.queue.addEventListener('click', openQueue);
  els.mode.addEventListener('click', () => {
    player.cycleMode();
    renderMode();
  });
  els.more.addEventListener('click', (event) => {
    if (!player.current) return;
    openTrackMenu(event.currentTarget, player.current, {
      onChange: (updated) => {
        // 编辑完成后同步队列里的这首歌，避免浮层仍显示旧标题。
        const index = player.queue.findIndex((item) => item.id === updated.id);
        if (index >= 0 && updated) player.queue[index] = { ...player.queue[index], ...updated };
        if (open) renderTrack();
      },
    });
  });
  els.lyrics.addEventListener('click', (event) => {
    const line = event.target.closest('[data-time]');
    if (line) player.seek(Number(line.dataset.time));
  });
  initSeek();
  initDrag();
  document.addEventListener('keydown', (event) => {
    if (event.key === 'Escape' && open) fullscreen.close();
  });
}

export const fullscreen = {
  init() {
    initEvents();
  },

  open() {
    if (!player.current) {
      toast('先选一首歌开始播放', 'warn');
      return;
    }
    if (open) return;
    open = true;
    clearTimeout(closeTimer);
    root.style.setProperty('--drag-y', '0px');
    root.hidden = false;
    root.setAttribute('aria-hidden', 'false');
    renderTrack();
    const activePanel = new LyricsPanel(els.lyrics);
    panel = activePanel;
    activePanel.load(player.current.id).then(() => {
      activePanel.setTime(player.position);
      // 浮层刚展开时尺寸可能还没落定：下一帧与过渡结束后各补一次居中。
      requestAnimationFrame(() => activePanel.refresh());
      setTimeout(() => activePanel.refresh(), 360);
    });
    offTime = on('player:time', (seconds) => {
      panel?.setTime(seconds);
      renderProgress();
    });
    offChange = on('player:change', () => {
      if (player.current?.id !== lastTrackId) {
        renderTrack();
        panel?.load(player.current?.id).then(() => {
          panel?.setTime(player.position);
          requestAnimationFrame(() => panel?.refresh());
        });
      } else {
        renderProgress();
      }
    });
    void root.offsetHeight;
    root.classList.add('is-open');
  },

  close() {
    if (!open) return;
    open = false;
    root.classList.remove('is-open');
    root.style.setProperty('--drag-y', '0px');
    root.setAttribute('aria-hidden', 'true');
    offTime?.();
    offChange?.();
    offTime = null;
    offChange = null;
    panel?.destroy();
    panel = null;
    closeTimer = setTimeout(() => {
      if (!open) root.hidden = true;
    }, 340);
  },
};
