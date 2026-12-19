// 格式化：时间、日期、大小、类型等显示口径集中在这里。

import { esc } from './dom.js';

export function formatDuration(seconds) {
  const value = Number(seconds);
  if (!Number.isFinite(value) || value < 0) return '--:--';
  const total = Math.round(value);
  const h = Math.floor(total / 3600);
  const m = Math.floor((total % 3600) / 60);
  const s = total % 60;
  return h > 0
    ? h + ':' + String(m).padStart(2, '0') + ':' + String(s).padStart(2, '0')
    : m + ':' + String(s).padStart(2, '0');
}

export function parseBackendDate(iso) {
  if (!iso) return null;
  let text = String(iso).trim();
  if (/^\d{4}-\d{2}-\d{2}$/.test(text)) {
    const [year, month, day] = text.split('-').map(Number);
    const local = new Date(year, month - 1, day);
    return Number.isNaN(local.getTime()) ? null : local;
  }
  if (/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}(:\d{2})?(\.\d+)?$/.test(text)) text += 'Z';
  const date = new Date(text);
  return Number.isNaN(date.getTime()) ? null : date;
}

export function formatDate(iso) {
  const date = parseBackendDate(iso);
  if (!date) return '—';
  return date.getFullYear() + '-' +
    String(date.getMonth() + 1).padStart(2, '0') + '-' +
    String(date.getDate()).padStart(2, '0');
}

export function formatDateTime(iso) {
  const date = parseBackendDate(iso);
  if (!date) return '—';
  return formatDate(iso) + ' ' +
    String(date.getHours()).padStart(2, '0') + ':' +
    String(date.getMinutes()).padStart(2, '0');
}

export function formatRelative(iso) {
  const date = parseBackendDate(iso);
  if (!date) return '—';
  const diff = (Date.now() - date.getTime()) / 1000;
  if (diff < 60) return '刚刚';
  if (diff < 3600) return Math.floor(diff / 60) + ' 分钟前';
  if (diff < 86400) return Math.floor(diff / 3600) + ' 小时前';
  if (diff < 86400 * 30) return Math.floor(diff / 86400) + ' 天前';
  return formatDate(iso);
}

export function formatSize(bytes) {
  const value = Number(bytes);
  if (!Number.isFinite(value) || value <= 0) return '—';
  if (value < 1024) return value + ' B';
  if (value < 1024 ** 2) return (value / 1024).toFixed(1) + ' KB';
  if (value < 1024 ** 3) return (value / 1024 ** 2).toFixed(1) + ' MB';
  return (value / 1024 ** 3).toFixed(2) + ' GB';
}

export const ALBUM_TYPES = [
  { value: 'album', label: '专辑' },
  { value: 'ep', label: 'EP' },
  { value: 'single', label: '单曲' },
  { value: 'compilation', label: '合辑' },
  { value: 'ost', label: '原声' },
];

export function albumTypeLabel(type) {
  const found = ALBUM_TYPES.find((item) => item.value === type);
  return found ? found.label : type || '专辑';
}

export function trackArtists(track) {
  if (!track) return [];
  if (Array.isArray(track.artists) && track.artists.length) return track.artists;
  const album = track.album || {};
  if (Array.isArray(album.artists) && album.artists.length) return album.artists;
  if (album.artist) return [album.artist];
  return [];
}

export function artistNames(track) {
  const list = trackArtists(track);
  if (!list.length) return '未知艺人';
  return list.map((item) => item.name).join(' / ');
}

export function artistLinks(track) {
  const list = trackArtists(track);
  if (!list.length) return '<span class="faint">未知艺人</span>';
  return list
    .map((item) => '<a href="#/artist/' + item.id + '">' + esc(item.name) + '</a>')
    .join('<span class="faint"> / </span>');
}

export function initials(text) {
  const value = String(text || '').trim();
  return value ? [...value][0].toUpperCase() : '♪';
}

export function roleLabel(role) {
  return { user: '普通用户', admin: '管理员', root: '超级管理员' }[role] || role || '未知';
}
