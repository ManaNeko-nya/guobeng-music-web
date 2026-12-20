// 封面主色：播放栏与播放页的背景跟着当前歌曲的封面走。
// 封面走的是同源 /api/media/...，可以直接画进 canvas 取像素，不需要后端配合。

import { mediaUrl } from './components.js';

const cache = new Map();
const tokens = new WeakMap();

const FALLBACK = { r: 30, g: 30, b: 30 };
const WHITE = { r: 255, g: 255, b: 255 };
const BLACK = { r: 0, g: 0, b: 0 };

const AMBIENT_VARS = [
  '--ambient',
  '--ambient-deep',
  '--ambient-ink',
  '--ambient-ink-dim',
  '--ambient-ink-faint',
  '--ambient-ink-soft',
  '--ambient-ink-ghost',
  '--ambient-veil',
  '--ambient-veil-deep',
  '--ambient-shadow',
];

function toCss(color, alpha) {
  if (alpha === undefined) {
    return 'rgb(' + color.r + ', ' + color.g + ', ' + color.b + ')';
  }
  return 'rgba(' + color.r + ', ' + color.g + ', ' + color.b + ', ' + alpha + ')';
}

function mix(base, target, amount) {
  return {
    r: Math.round(base.r + (target.r - base.r) * amount),
    g: Math.round(base.g + (target.g - base.g) * amount),
    b: Math.round(base.b + (target.b - base.b) * amount),
  };
}

/** WCAG 相对亮度：决定背景上的字该用深色还是浅色。 */
function luminance(color) {
  const channel = (value) => {
    const v = value / 255;
    return v <= 0.03928 ? v / 12.92 : Math.pow((v + 0.055) / 1.055, 2.4);
  };
  return 0.2126 * channel(color.r) + 0.7152 * channel(color.g) + 0.0722 * channel(color.b);
}

/** 主色：像素按 16 级分桶统计，占比最高的那一桶就是封面的代表色。 */
function dominantColor(pixels) {
  const buckets = new Map();
  for (const pixel of pixels) {
    const key = (pixel.r >> 4) + ',' + (pixel.g >> 4) + ',' + (pixel.b >> 4);
    const bucket = buckets.get(key);
    if (bucket) {
      bucket.r += pixel.r;
      bucket.g += pixel.g;
      bucket.b += pixel.b;
      bucket.count += 1;
    } else {
      buckets.set(key, { r: pixel.r, g: pixel.g, b: pixel.b, count: 1 });
    }
  }
  let best = null;
  for (const bucket of buckets.values()) {
    if (!best || bucket.count > best.count) best = bucket;
  }
  if (!best) return FALLBACK;
  return {
    r: Math.round(best.r / best.count),
    g: Math.round(best.g / best.count),
    b: Math.round(best.b / best.count),
  };
}

/** 取封面上的主色；取不到就返回 null。 */
function sample(image) {
  const size = 32;
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const context = canvas.getContext('2d', { willReadFrequently: true });
  if (!context) return null;
  context.drawImage(image, 0, 0, size, size);
  const data = context.getImageData(0, 0, size, size).data;
  const pixels = [];
  for (let index = 0; index < data.length; index += 4) {
    if (data[index + 3] < 128) continue;
    pixels.push({ r: data[index], g: data[index + 1], b: data[index + 2] });
  }
  if (!pixels.length) return null;
  return dominantColor(pixels);
}

function loadColor(url) {
  if (cache.has(url)) return cache.get(url);
  const promise = new Promise((resolve) => {
    const image = new Image();
    image.onload = () => {
      try {
        resolve(sample(image));
      } catch (error) {
        // 跨域封面会污染画布，读不到像素就放弃取色。
        resolve(null);
      }
    };
    image.onerror = () => resolve(null);
    image.src = url;
  });
  cache.set(url, promise);
  return promise;
}

/** 由底色推出一整套 CSS 变量：底色、深一档底色、前景色、遮罩与投影。 */
export function paletteFor(base) {
  const light = luminance(base) > 0.42;
  const ink = light ? { r: 26, g: 26, b: 30 } : { r: 243, g: 244, b: 246 };
  const veil = light ? WHITE : BLACK;
  return {
    '--ambient': toCss(base),
    '--ambient-deep': toCss(mix(base, BLACK, light ? 0.14 : 0.3)),
    '--ambient-ink': toCss(ink),
    '--ambient-ink-dim': toCss(ink, 0.72),
    '--ambient-ink-faint': toCss(ink, 0.44),
    // 背景用色要更淡：弱色是给文字用的，当背景会太重。
    '--ambient-ink-soft': toCss(ink, 0.2),
    '--ambient-ink-ghost': toCss(ink, 0.1),
    '--ambient-veil': toCss(veil, light ? 0.5 : 0.55),
    '--ambient-veil-deep': toCss(veil, light ? 0.74 : 0.86),
    '--ambient-shadow': toCss(BLACK, light ? 0.16 : 0.5),
  };
}

function apply(element, palette) {
  for (const name of Object.keys(palette)) {
    element.style.setProperty(name, palette[name]);
  }
}

/**
 * 给容器套上当前封面的主色。
 * 取色是异步的，换歌时旧的结果会被丢弃；没有封面就退回主题默认色。
 */
export function applyAmbient(element, coverUrl) {
  if (!element) return;
  const token = (tokens.get(element) || 0) + 1;
  tokens.set(element, token);
  const url = coverUrl ? mediaUrl(coverUrl) : '';
  if (!url) {
    for (const name of AMBIENT_VARS) element.style.removeProperty(name);
    return;
  }
  loadColor(url).then((color) => {
    if (!color || tokens.get(element) !== token) return;
    apply(element, paletteFor(color));
  });
}
