// LRC 歌词解析与渲染。

import { api } from './api.js';
import { esc } from './dom.js';

const TIME_TAG = /\[(\d{1,3}):(\d{1,2})(?:[.:](\d{1,3}))?\]/g;

/**
 * 解析 LRC 文本。
 * 一行可以有多个时间戳，表示同一句在多个时间点出现；
 * [offset:±毫秒] 为整体偏移，正值表示歌词提前出现。
 * 双语歌词：同一时间戳出现两条（第一条原文、第二条译文）时，合并为 { text, translation }。
 */
export function parseLrc(text) {
  const raw = [];
  let offset = 0;
  const source = String(text || '');

  for (const rawLine of source.split(/\r?\n/)) {
    const line = rawLine.trim();
    if (!line) continue;

    const offsetMatch = line.match(/^\[offset:([+-]?\d+)\]\s*$/i);
    if (offsetMatch) {
      offset = Number(offsetMatch[1]) / 1000;
      continue;
    }
    if (/^\[[a-z]+:/i.test(line)) continue;

    TIME_TAG.lastIndex = 0;
    const stamps = [];
    let match;
    while ((match = TIME_TAG.exec(line)) !== null) {
      const minutes = Number(match[1]);
      const seconds = Number(match[2]);
      let fraction = Number(match[3] || 0);
      if (match[3] && match[3].length === 2) fraction = fraction / 100;
      else if (match[3] && match[3].length === 1) fraction = fraction / 10;
      stamps.push(minutes * 60 + seconds + fraction);
    }
    if (!stamps.length) continue;

    const content = line.replace(TIME_TAG, '').trim();
    if (!content) continue;
    for (const time of stamps) {
      raw.push({ time: Math.round(Math.max(0, time - offset) * 1000) / 1000, text: content });
    }
  }

  raw.sort((a, b) => a.time - b.time);
  const lines = [];
  for (const item of raw) {
    const last = lines[lines.length - 1];
    if (last && Math.abs(last.time - item.time) <= 0.005) {
      if (item.text === last.text) continue;
      if (!last.translation) last.translation = item.text;
      else if (item.text !== last.translation) last.translation += ' ' + item.text;
    } else {
      lines.push({ time: item.time, text: item.text, translation: '' });
    }
  }
  return lines;
}

/** 歌词面板：负责加载、渲染与高亮。 */
export class LyricsPanel {
  constructor(container) {
    this.container = container;
    this.lines = [];
    this.activeIndex = -1;
    this.trackId = null;
    this.scrolledOnce = false;
    this.pendingScroll = 0;
  }

  async load(trackId) {
    this.trackId = trackId;
    this.lines = [];
    this.activeIndex = -1;
    this.scrolledOnce = false;
    this.pendingScroll = 0;
    if (!this.container) return;
    if (!trackId) {
      this.container.innerHTML = '<div class="lyrics-empty">这首歌还没有歌词</div>';
      return;
    }
    try {
      const data = await api.tracks.lyrics(trackId);
      this.lines = parseLrc(data?.lyrics || '');
    } catch (error) {
      this.lines = [];
    }
    this.render();
  }

  render() {
    if (!this.container) return;
    if (!this.lines.length) {
      this.container.innerHTML = '<div class="lyrics-empty">这首歌还没有歌词</div>';
      return;
    }
    this.container.innerHTML =
      '<div class="lyrics-lead"></div>' +
      this.lines
        .map((line, index) =>
          '<button class="lyrics-line" type="button" data-index="' + index + '" data-time="' + line.time + '">' +
          '<span class="lyrics-text">' + esc(line.text) + '</span>' +
          (line.translation
            ? '<span class="lyrics-trans">' + esc(line.translation) + '</span>'
            : '') +
          '</button>')
        .join('') +
      '<div class="lyrics-tail"></div>';
  }

  setTime(seconds) {
    if (!this.lines.length) return;
    let index = -1;
    for (let i = 0; i < this.lines.length; i += 1) {
      if (this.lines[i].time <= seconds + 0.25) index = i;
      else break;
    }
    if (index === this.activeIndex) return;
    this.activeIndex = index;

    const nodes = this.container?.querySelectorAll('.lyrics-line') || [];
    nodes.forEach((node) => node.classList.remove('is-active'));
    if (index < 0) return;

    const active = nodes[index];
    if (!active) return;
    active.classList.add('is-active');
    this.centerOn(active);
  }

  /** 把某一行滚到容器正中；容器尺寸为 0 时记录下来，可重复调用直到可见。 */
  centerOn(line) {
    if (!line || !this.container) return;
    const containerTop = this.container.getBoundingClientRect().top;
    const lineTop = line.getBoundingClientRect().top;
    const viewport = this.container.clientHeight;
    const relativeTop = lineTop - containerTop + this.container.scrollTop;
    const target = Math.max(0, relativeTop - viewport / 2 + line.offsetHeight / 2);
    if (viewport <= 0) {
      this.pendingScroll = target;
      this.pendingLine = line;
      return;
    }
    const first = !this.scrolledOnce;
    this.scrolledOnce = true;
    this.pendingScroll = 0;
    this.pendingLine = null;
    this.container.scrollTo({ top: target, behavior: first ? 'auto' : 'smooth' });
  }

  /** 容器从隐藏变可见（或尺寸变化）后把行重新居中。 */
  refresh() {
    if (!this.lines.length) return;
    if (this.activeIndex < 0) return;
    const line = this.container?.querySelectorAll('.lyrics-line')[this.activeIndex];
    this.centerOn(line);
  }

  destroy() {
    this.lines = [];
    this.activeIndex = -1;
  }
}
