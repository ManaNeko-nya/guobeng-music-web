// 通用展示组件：卡片、曲目行、空状态等只有这一份实现。
// 页面只组合这里的组件，不要另写一套结构。

import { esc, html, raw } from './dom.js';
import { icon } from './icons.js';
import {
  albumTypeLabel,
  artistLinks,
  artistNames,
  formatDuration,
  initials,
  trackArtists,
} from './format.js';

import { isMediaUrl, mediaPath, mediaUrl } from './media.js';
export { mediaUrl };

/** 图片标签：本地媒体写 data-media（由 media.js 统一签名后填 src），外链直接写 src。 */
function imgTag(url, alt, extra = '') {
  if (isMediaUrl(url)) {
    return '<img data-media="' + esc(mediaPath(url)) + '" alt="' + esc(alt || '') + '"' + extra + '>';
  }
  return '<img src="' + esc(mediaUrl(url)) + '" alt="' + esc(alt || '') + '"' + extra + '>';
}

export function coverHtml(url, alt, options = {}) {
  const { round = false, size = '', className = '', eager = false } = options;
  const has = Boolean(url);
  const image = has
    ? imgTag(url, alt, eager ? '' : ' loading="lazy" decoding="async"')
    : '';
  const letter = has
    ? '<span class="cover-letter" hidden>' + esc(initials(alt)) + '</span>'
    : '<span class="cover-letter">' + esc(initials(alt)) + '</span>';
  const classes = ['cover', round ? 'cover-round' : '', size, className].filter(Boolean).join(' ');
  return '<div class="' + classes + '" data-cover>' + image + letter + '</div>';
}

export function avatarHtml(person, size = 'sm') {
  const name = person?.nickname || person?.username || person?.author || person?.name || '?';
  const url = person?.avatar_url || person?.author_avatar;
  const inner = url
    ? imgTag(url, name, ' loading="lazy"')
    : esc(initials(name));
  return '<span class="avatar avatar-' + size + '" data-avatar>' + inner + '</span>';
}

/* ------------------------------ 卡片 ------------------------------ */

export function albumCard(album, options = {}) {
  const { subtitle, showPlay = true, cover = '', showMore = true } = options;
  const artists = (album.artists || [])
    .map((item) => item.name)
    .filter(Boolean)
    .join(' / ');
  const sub = subtitle ?? (artists || album.description || '');
  const coverHtml = cover || coverHtml_(album.cover_url, album.title);
  return html`
    <div class="media-card" data-album-id="${album.id}">
      <a class="media-card-link" href="#/album/${album.id}">
        <div class="media-card-cover">
          ${raw(coverHtml)}
          ${showPlay ? raw('<span class="media-card-play" data-action="play-album" data-album-id="' + album.id + '">' + icon('play') + '</span>') : ''}
        </div>
        <div class="media-card-title truncate">${album.title}</div>
        <div class="media-card-sub truncate">${sub}</div>
      </a>
      ${showMore ? raw('<button class="media-card-more-row" type="button" data-album-action="more" data-album-id="' + album.id + '" aria-label="专辑更多" title="更多">' + icon('more') + '</button>') : ''}
    </div>
  `;
}

function coverHtml_(url, alt) {
  return coverHtml(url, alt);
}

export function artistCard(artist) {
  return html`
    <a class="media-card" href="#/artist/${artist.id}" data-artist-id="${artist.id}">
      <div class="media-card-cover">
        ${raw(coverHtml(artist.cover_url, artist.name, { round: true }))}
      </div>
      <div class="media-card-title truncate">${artist.name}</div>
      <div class="media-card-sub truncate">${artist.album_count} 张专辑 · ${artist.track_count} 首</div>
    </a>
  `;
}

/* ------------------------------ 曲目行 ------------------------------ */

/**
 * 一行歌曲。结构固定，页面通过 data-action 委托事件：
 * data-action = play / favorite / more
 */
export function trackRow(track, options = {}) {
  const {
    index = null,
    showAlbum = true,
    showFavorite = true,
    extraActions = '',
    context = null,
  } = options;

  const parts = [];
  const artistPart = artistLinks(track);
  parts.push(artistPart);
  if (showAlbum && track.album?.title) {
    parts.push('<a href="#/album/' + track.album.id + '">' + esc(track.album.title) + '</a>');
  }
  if (track.tags?.length) {
    parts.push(track.tags.slice(0, 3).map((tag) => esc(tag)).join(' · '));
  }

  const indexHtml = index === null
    ? '<span class="track-row-index">' + icon('music') + '</span>'
    : '<span class="track-row-index">' + (index + 1) + '</span>';

  return html`
    <div class="track-row" data-track-id="${track.id}" data-track-index="${index ?? ''}"${raw(context ? ' data-context="' + esc(context) + '"' : '')}>
      ${raw(indexHtml)}
      <div class="track-main">
        <button class="track-title" type="button" data-action="play" title="播放">${track.title}</button>
        <div class="track-sub">${raw(parts.join(' · '))}</div>
      </div>
      <div class="track-actions">
        <button class="icon-btn sm" data-action="play" title="播放">${raw(icon('play'))}</button>
        ${raw(showFavorite ? '<button class="icon-btn sm" data-action="favorite" title="收藏到歌单" aria-label="收藏到歌单">' + icon('star') + '</button>' : '')}
        ${raw(extraActions)}
        <button class="icon-btn sm" data-action="more" title="更多">${raw(icon('more'))}</button>
        <span class="track-duration">${formatDuration(track.duration_sec)}</span>
      </div>
    </div>
  `;
}

/** 横向轨道里的歌曲卡片：与 trackRow 不同职责，用于最近播放 / 最新歌曲。 */
export function trackTile(track, options = {}) {
  const { sub = '' } = options;
  return html`
    <div class="track-tile" data-track-id="${track.id}" data-action="play">
      <div class="track-tile-cover">
        ${raw(coverHtml(track.album?.cover_url, track.title))}
        <button class="track-tile-more" type="button" data-action="more" title="更多" aria-label="更多">${raw(icon('more'))}</button>
      </div>
      <div class="track-tile-title">${track.title}</div>
      <div class="track-tile-sub">${sub || artistNames(track) || '未知艺人'}</div>
    </div>
  `;
}

export function listRow(options = {}) {
  const { cover = '', title = '', sub = '', actions = '', href = '', attributes = '' } = options;
  const tag = href ? 'a' : 'div';
  return (
    '<' + tag + ' class="list-row"' + (href ? ' href="' + esc(href) + '"' : '') +
    (attributes || '') + '>' +
    cover +
    '<div class="grow"><div class="list-row-title">' + title + '</div>' +
    '<div class="list-row-sub">' + sub + '</div></div>' +
    (actions ? '<div class="track-actions">' + actions + '</div>' : '') +
    '</' + tag + '>'
  );
}

/* ------------------------------ 区块 ------------------------------ */

export function sectionHead(title, options = {}) {
  const { moreHref = '', moreText = '查看全部' } = options;
  return html`
    <div class="section-head">
      <div class="section-title">${title}</div>
      ${raw(moreHref
        ? '<a class="section-more" href="' + esc(moreHref) + '">' + esc(moreText) + icon('chevronRight') + '</a>'
        : '')}
    </div>
  `;
}

export function tagChips(tags, options = {}) {
  const { limit = 12 } = options;
  const list = (tags || []).slice(0, limit);
  if (!list.length) return '';
  return '<div class="hero-tags">' + list
    .map((tag) => '<span class="chip">' + esc(tag) + '</span>')
    .join('') + '</div>';
}

export function emptyState(iconName, title, text = '', actionHtml = '') {
  return (
    '<div class="empty">' +
    '<div class="empty-icon">' + icon(iconName) + '</div>' +
    '<div class="empty-title">' + esc(title) + '</div>' +
    (text ? '<div class="empty-text">' + esc(text) + '</div>' : '') +
    actionHtml +
    '</div>'
  );
}

export function errorState(message, retry = true) {
  return emptyState(
    'alert',
    '加载失败',
    message || '请稍后再试',
    retry ? '<button class="btn btn-primary" type="button" data-retry>重试</button>' : '',
  );
}

export function skeletonCards(count = 6) {
  let out = '<div class="card-grid">';
  for (let i = 0; i < count; i += 1) {
    out += '<div><div class="skeleton skeleton-cover"></div>' +
      '<div class="skeleton skeleton-title"></div>' +
      '<div class="skeleton skeleton-meta"></div></div>';
  }
  return out + '</div>';
}

export function skeletonRows(count = 8) {
  let out = '<div class="track-list">';
  for (let i = 0; i < count; i += 1) {
    out += '<div class="skeleton skeleton-row"></div>';
  }
  return out + '</div>';
}

export function albumMetaLine(album) {
  const bits = [];
  bits.push(albumTypeLabel(album.album_type));
  if (album.release_date) bits.push(album.release_date);
  if (album.score) bits.push('评分 ' + album.score);
  if (album.track_count) bits.push(album.track_count + ' 首');
  if (album.view_count) bits.push(album.view_count + ' 次播放');
  return bits.join(' · ');
}

export { artistNames, trackArtists };
