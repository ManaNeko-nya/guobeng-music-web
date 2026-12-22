// 播放核心：队列、音频、进度、播放条渲染，全部集中在这里。
// 其它模块只调用 player.play(...) / player.next() 等方法，不各自维护播放状态。

import { api } from './api.js';
import { applyAmbient } from './ambient.js';
import { emit, isLoggedIn } from './store.js';
import { coverHtml } from './components.js';
import { isMediaUrl, mediaPath, signedMediaUrl } from './media.js';
import { esc } from './dom.js';
import { icon } from './icons.js';
import { artistNames } from './format.js';
import { handleError, openModal, toast } from './ui.js';
import { openFavoritePicker } from './favorites.js';

const audio = document.getElementById('audio');
const bar = document.getElementById('player');

const els = {
  cover: document.getElementById('player-cover'),
  title: document.getElementById('player-title'),
  artist: document.getElementById('player-artist'),
  heart: document.getElementById('player-heart'),
  play: document.getElementById('btn-play'),
  prev: document.getElementById('btn-prev'),
  next: document.getElementById('btn-next'),
  mode: document.getElementById('btn-mode'),
  seek: document.getElementById('seek'),
  fill: document.getElementById('seek-fill'),
  mute: document.getElementById('btn-mute'),
  volTrack: document.getElementById('volume-track'),
  volFill: document.getElementById('volume-fill'),
  volThumb: document.getElementById('volume-thumb'),
};

// 只在播放状态真正变化时重绘播放键图标，避免 timeupdate 高频替换节点吃掉点击。
let lastPlayState = null;
// 换歌时才重新取封面主色。
let ambientTrackId = null;

const MODES = ['order', 'loop-list', 'loop-one', 'shuffle'];
const MODE_LABELS = {
  order: '顺序播放',
  'loop-list': '列表循环',
  'loop-one': '单曲循环',
  shuffle: '随机播放',
};
const MODE_ICONS = {
  order: 'orderPlay',
  'loop-list': 'repeat',
  'loop-one': 'repeatOne',
  shuffle: 'shuffle',
};

function normalizeMode(value) {
  if (value === 'repeat-one') return 'loop-one';
  if (value === 'repeat') return 'loop-list';
  return MODES.includes(value) ? value : 'order';
}

export function modeLabel(mode) {
  return MODE_LABELS[mode] || MODE_LABELS.order;
}

export function modeIcon(mode) {
  return MODE_ICONS[mode] || MODE_ICONS.order;
}

const player = {
  queue: [],
  index: -1,
  context: '',
  mode: normalizeMode(localStorage.getItem('mw_mode')),
  volume: Number(localStorage.getItem('mw_volume') || 0.8),
  muted: false,
  order: [],
  // 签名链接过期时自动换一次，避免整首歌卡在"加载失败"。
  retried: false,

  get current() {
    return this.index >= 0 ? this.queue[this.index] || null : null;
  },

  get playing() {
    return !audio.paused && !audio.ended;
  },

  get position() {
    return audio.currentTime || 0;
  },

  get duration() {
    return Number.isFinite(audio.duration) && audio.duration > 0
      ? audio.duration
      : Number(this.current?.duration_sec) || 0;
  },

  /** 播放一批歌曲；context 用于「正在播放」页显示来源。 */
  play(tracks, startIndex = 0, context = '') {
    const list = (tracks || []).filter(Boolean);
    if (!list.length) return;
    this.queue = list;
    this.context = context;
    this.order = list.map((_, index) => index);
    this.index = Math.min(Math.max(0, startIndex), list.length - 1);
    this.load(this.index, true);
  },

  load(index, autoplay = true) {
    const track = this.queue[index];
    if (!track) return;
    this.index = index;
    this.retried = false;
    if (!track.audio_url) {
      toast('这首歌还没有音源', 'warn');
      return;
    }
    this.render();
    this.report(0, true);
    emit('player:change', { track, index, playing: this.playing });
    // 音频地址可能是 /media/...（需要签名）或外部 http(s)。
    const ready = isMediaUrl(track.audio_url)
      ? signedMediaUrl(track.audio_url)
      : Promise.resolve(track.audio_url);
    ready.then((url) => {
      if (!url) return;
      if (this.current?.id !== track.id) return;
      audio.src = url;
      audio.load();
      if (autoplay) {
        audio.play().catch(() => {
          toast('浏览器阻止了自动播放，点播放按钮继续', 'warn');
        });
      }
    });
  },

  /** 后端关闭游客访问时媒体只认 exp/sig 签名链接，失效了就换一条再试。 */
  async retryWithSignedLink() {
    const track = this.current;
    if (!track) return;
    if (player.retried) {
      toast('音频加载失败', 'err');
      return;
    }
    player.retried = true;
    try {
      // audio-link 按歌曲换带有 exp/sig 的签名地址；外部音源原样返回。
      const link = await api.tracks.audioLink(track.id);
      const raw = link && link.url ? link.url : '';
      let url = raw;
      if (raw.startsWith('/media/')) {
        url = '/api/media/' + raw.slice(7);
      }
      if (!url) throw new Error('没有拿到可用链接');
      audio.src = url;
      audio.load();
      await audio.play().catch(() => {});
      player.retried = false;
    } catch (error) {
      toast('音频加载失败：' + (error?.message || '未知原因'), 'err');
    }
  },

  toggle() {
    if (!this.current) return;
    if (audio.paused) {
      audio.play().catch(() => toast('播放失败', 'err'));
    } else {
      audio.pause();
    }
  },

  next(userAction = true) {
    if (!this.queue.length) return;
    if (this.mode === 'loop-one' && !userAction) {
      audio.currentTime = 0;
      audio.play().catch(() => {});
      return;
    }
    const nextIndex = this.mode === 'shuffle'
      ? this.pickShuffle()
      : this.index + 1;
    if (nextIndex >= this.queue.length) {
      if (this.mode === 'loop-list') {
        this.load(0, true);
        return;
      }
      audio.pause();
      audio.currentTime = 0;
      this.render();
      return;
    }
    this.load(nextIndex, true);
  },

  previous() {
    if (!this.queue.length) return;
    if (audio.currentTime > 3) {
      audio.currentTime = 0;
      return;
    }
    const prevIndex = this.index - 1;
    this.load(prevIndex < 0 ? this.queue.length - 1 : prevIndex, true);
  },

  pickShuffle() {
    if (this.queue.length <= 1) return this.index;
    let candidate = this.index;
    while (candidate === this.index) {
      candidate = Math.floor(Math.random() * this.queue.length);
    }
    return candidate;
  },

  seek(seconds) {
    if (!Number.isFinite(seconds)) return;
    audio.currentTime = Math.max(0, seconds);
    this.renderProgress();
  },

  setVolume(value) {
    const next = Math.min(1, Math.max(0, Number(value) || 0));
    this.volume = next;
    this.muted = next === 0;
    audio.volume = next;
    audio.muted = this.muted;
    localStorage.setItem('mw_volume', String(next));
    this.renderVolume();
  },

  toggleMute() {
    this.muted = !this.muted;
    audio.muted = this.muted;
    this.renderVolume();
  },

  cycleMode() {
    const next = MODES[(MODES.indexOf(this.mode) + 1) % MODES.length];
    player.mode = next;
    localStorage.setItem('mw_mode', next);
    renderMode();
  },

  /** 上报播放进度；后端据此写播放历史。 */
  report(progress, immediate = false) {
    if (!isLoggedIn() || !player.current) return;
    if (!immediate && Math.floor(progress) % 15 !== 0) return;
    const duration = Number.isFinite(audio.duration) ? audio.duration : player.current.duration_sec;
    api.history.report({
      track_id: player.current.id,
      progress_sec: Math.max(0, progress),
      duration_sec: duration || undefined,
    }).catch((error) => console.warn('进度上报失败', error));
  },

  render() {
    const track = player.current;
    bar.hidden = false;
    bar.classList.toggle('is-empty', !track);
    if (!track) {
      markPlayingRow(null);
      els.title.textContent = '未在播放';
      els.artist.textContent = '';
      els.cover.innerHTML = '';
      return;
    }
    els.cover.innerHTML = coverHtml(track.album?.cover_url, track.title);
    els.title.textContent = track.title;
    els.artist.textContent = artistNames(track);
    // 收藏按钮固定星形；是否已收藏由点击后弹出的歌单勾选状态决定，按钮本身不做判定。
    els.heart.classList.remove('is-active');
    els.heart.innerHTML = icon('star');
    els.heart.title = '收藏到歌单';
    els.heart.setAttribute('aria-label', '收藏到歌单');
    if (ambientTrackId !== track.id) {
      ambientTrackId = track.id;
      applyAmbient(bar, track.album?.cover_url);
    }
    renderMode();
    this.renderProgress();
    this.renderVolume();
    markPlayingRow(track.id);
  },

  renderProgress() {
    const duration = Number.isFinite(audio.duration) && audio.duration > 0
      ? audio.duration
      : Number(player.current?.duration_sec) || 0;
    const current = audio.currentTime || 0;
    const ratio = duration > 0 ? Math.min(1, current / duration) : 0;
    els.fill.style.width = (ratio * 100).toFixed(2) + '%';
    els.seek.setAttribute('aria-valuenow', String(Math.round(ratio * 100)));
    const playing = player.playing;
    if (playing !== lastPlayState) {
      lastPlayState = playing;
      els.play.innerHTML = icon(playing ? 'pause' : 'play');
      els.play.setAttribute('aria-label', playing ? '暂停' : '播放');
    }
  },

  renderVolume() {
    const percent = Math.round(this.volume * 100);
    els.volFill.style.width = percent + '%';
    els.volThumb.style.left = percent + '%';
    els.volTrack.setAttribute('aria-valuenow', String(percent));
    els.mute.innerHTML = icon(this.muted || this.volume === 0 ? 'volumeOff' : 'volume');
  },
};

function renderMode() {
  els.mode.innerHTML = icon(modeIcon(player.mode));
  els.mode.setAttribute('aria-label', modeLabel(player.mode));
  els.mode.title = modeLabel(player.mode);
}

/* ------------------------------ 收藏 ------------------------------ */

/* ------------------------------ 播放队列 ------------------------------ */

/** 列表里当前播放的曲目行加 is-playing；只在播放器换歌 / 清空时调用。 */
function markPlayingRow(trackId) {
  document.querySelectorAll('.track-list .track-row.is-playing').forEach((row) => {
    if (Number(row.dataset.trackId) !== Number(trackId)) row.classList.remove('is-playing');
  });
  if (!trackId) return;
  document.querySelectorAll('.track-list .track-row[data-track-id="' + Number(trackId) + '"]')
    .forEach((row) => row.classList.add('is-playing'));
}

export function openQueue() {
  const tracks = player.queue;
  if (!tracks.length) {
    toast('播放队列是空的', 'warn');
    return;
  }
  const rows = tracks.map((track, index) =>
    '<div class="track-row' + (index === player.index ? ' is-playing' : '') + '" data-queue-index="' + index + '">' +
      '<span class="track-row-index">' + (index + 1) + '</span>' +
      '<div class="track-main"><div class="track-title">' + esc(track.title) + '</div>' +
      '<div class="track-sub">' + esc(track.album?.title || '') + '</div></div>' +
      (index === player.index ? '<div class="track-actions"><span class="badge badge-accent">正在播放</span></div>' : '') +
    '</div>').join('');

  const modal = openModal({
    title: '播放队列',
    subtitle: '共 ' + tracks.length + ' 首',
    content: '<div class="track-list">' + rows + '</div>',
  });

  modal.body.addEventListener('click', (event) => {
    const row = event.target.closest('[data-queue-index]');
    if (!row) return;
    player.load(Number(row.dataset.queueIndex), true);
    modal.close();
  });
}

/* ------------------------------ 初始化 ------------------------------ */

export function initPlayer() {
  player.setVolume(player.volume);
  renderMode();

  audio.addEventListener('timeupdate', () => {
    player.renderProgress();
    player.report(audio.currentTime);
    emit('player:time', audio.currentTime);
  });
  audio.addEventListener('play', () => {
    player.renderProgress();
    emit('player:change', { track: player.current, index: player.index, playing: true });
  });
  audio.addEventListener('pause', () => {
    player.renderProgress();
    player.report(audio.currentTime, true);
    emit('player:change', { track: player.current, index: player.index, playing: false });
  });
  audio.addEventListener('ended', () => {
    player.report(audio.duration || 0, true);
    player.next(false);
  });
  audio.addEventListener('error', () => {
    if (player.current) player.retryWithSignedLink();
  });

  els.play.addEventListener('click', () => player.toggle());
  els.prev.addEventListener('click', () => player.previous());
  els.next.addEventListener('click', () => player.next());
  els.mode.addEventListener('click', () => player.cycleMode());
  els.mute.addEventListener('click', () => player.toggleMute());
  els.heart.addEventListener('click', () => {
    if (!player.current) return;
    openFavoritePicker(player.current);
  });
  els.cover.addEventListener('click', () => emit('player:expand'));
  document.getElementById('btn-queue').addEventListener('click', openQueue);

  const seekRatio = (event) => {
    const rect = els.seek.getBoundingClientRect();
    const x = (event.touches ? event.touches[0].clientX : event.clientX) - rect.left;
    const ratio = Math.min(1, Math.max(0, x / rect.width));
    const duration = Number.isFinite(audio.duration) ? audio.duration : 0;
    player.seek(ratio * duration);
  };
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

  // 音量条：按下即定位，按住拖拽跟手，松开结束；方向键微调。
  const volRatio = (event) => {
    const rect = els.volTrack.getBoundingClientRect();
    const x = (event.touches ? event.touches[0].clientX : event.clientX) - rect.left;
    return Math.min(1, Math.max(0, x / rect.width));
  };
  let volDragging = false;
  els.volTrack.addEventListener('pointerdown', (event) => {
    volDragging = true;
    els.volTrack.classList.add('is-dragging');
    els.volTrack.setPointerCapture(event.pointerId);
    player.setVolume(volRatio(event));
  });
  els.volTrack.addEventListener('pointermove', (event) => {
    if (volDragging) player.setVolume(volRatio(event));
  });
  const endVolDrag = (event) => {
    if (!volDragging) return;
    volDragging = false;
    els.volTrack.classList.remove('is-dragging');
    els.volTrack.releasePointerCapture?.(event.pointerId);
  };
  els.volTrack.addEventListener('pointerup', endVolDrag);
  els.volTrack.addEventListener('pointercancel', endVolDrag);
  els.volTrack.addEventListener('keydown', (event) => {
    if (event.key === 'ArrowLeft' || event.key === 'ArrowDown') {
      player.setVolume(player.volume - 0.05);
    } else if (event.key === 'ArrowRight' || event.key === 'ArrowUp') {
      player.setVolume(player.volume + 0.05);
    } else {
      return;
    }
    event.preventDefault();
  });

  player.render();
  return player;
}

export { player };
