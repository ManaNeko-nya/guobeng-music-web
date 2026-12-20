// 封面取色（对齐鸿蒙端 ArtworkColor / Theme）：
// 取 64×64 平均色，再按 playerBaseColorFor 压暗或提亮成播放条/播放页的底色，
// 前景色按底色亮度在深墨与白之间切换。迷你条与全屏浮层套同一套变量，颜色一致。

import { signedMediaUrl } from './media.js';

const cache = new Map();
const tokens = new WeakMap();

const FALLBACK = { r: 20, g: 22, b: 27 };
const WHITE = { r: 255, g: 255, b: 255 };
const BLACK = { r: 0, g: 0, b: 0 };
const DARK_INK = { r: 20, g: 22, b: 27 };

const VARS = [
  '--ambient',
  '--ambient-ink',
  '--ambient-ink-strong',
  '--ambient-ink-dim',
  '--ambient-ink-faint',
  '--ambient-ink-ghost',
  '--ambient-ink-soft',
  '--ambient-track',
  '--ambient-border',
  '--ambient-shadow',
];

function css(color, alpha) {
  if (alpha === undefined) return 'rgb(' + color.r + ', ' + color.g + ', ' + color.b + ')';
  return 'rgba(' + color.r + ', ' + color.g + ', ' + color.b + ', ' + alpha + ')';
}

function mix(from, to, amount) {
  const f = Math.min(Math.max(amount, 0), 1);
  return {
    r: Math.round(from.r + (to.r - from.r) * f),
    g: Math.round(from.g + (to.g - from.g) * f),
    b: Math.round(from.b + (to.b - from.b) * f),
  };
}

function srgbToLinear(value) {
  const v = value / 255;
  return v <= 0.03928 ? v / 12.92 : Math.pow((v + 0.055) / 1.055, 2.4);
}

/** WCAG 相对亮度（与鸿蒙端 luminance() 同式）。 */
function luminance(color) {
  return 0.2126 * srgbToLinear(color.r) + 0.7152 * srgbToLinear(color.g) + 0.0722 * srgbToLinear(color.b);
}

/** 鸿蒙端 Theme.playerBaseColorFor：深色封面压暗，浅色封面提亮。 */
function baseColorFor(color) {
  const lum = luminance(color);
  if (lum > 0.35) {
    const amount = 0.2 + 0.45 * Math.min(Math.max((lum - 0.35) / 0.65, 0), 1);
    return mix(color, WHITE, amount);
  }
  const depth = Math.min(Math.max((lum - 0.05) / 0.3, 0), 1);
  return mix(color, BLACK, 0.42 + 0.18 * depth);
}

function averageOf(pixels) {
  let r = 0;
  let g = 0;
  let b = 0;
  let count = 0;
  for (const pixel of pixels) {
    r += pixel.r;
    g += pixel.g;
    b += pixel.b;
    count += 1;
  }
  if (!count) return null;
  return { r: Math.round(r / count), g: Math.round(g / count), b: Math.round(b / count) };
}

function sample(image) {
  const size = 64;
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
  return averageOf(pixels);
}

function loadColor(url) {
  if (cache.has(url)) return cache.get(url);
  const promise = new Promise((resolve) => {
    const image = new Image();
    image.onload = () => {
      try {
        resolve(sample(image));
      } catch (error) {
        console.warn('封面取色失败，使用默认底色', error);
        resolve(null);
      }
    };
    image.onerror = () => resolve(null);
    image.src = url;
  });
  cache.set(url, promise);
  return promise;
}

/** 由平均色推出整组 CSS 变量（底色、前景、弱色、轨道、阴影）。 */
export function paletteFor(base) {
  const light = luminance(base) > 0.45;
  const ink = light ? DARK_INK : WHITE;
  return {
    '--ambient': css(base),
    '--ambient-ink': css(ink),
    '--ambient-ink-strong': css(ink, 0.92),
    '--ambient-ink-dim': css(ink, 0.68),
    '--ambient-ink-faint': css(ink, 0.46),
    '--ambient-ink-ghost': css(ink, 0.12),
    '--ambient-ink-soft': css(ink, 0.20),
    '--ambient-track': css(ink, 0.18),
    '--ambient-border': css(ink, 0.12),
    '--ambient-shadow': light ? 'rgba(0, 0, 0, 0.28)' : 'rgba(0, 0, 0, 0.55)',
  };
}

function apply(element, palette) {
  for (const name of Object.keys(palette)) {
    element.style.setProperty(name, palette[name]);
  }
}

/**
 * 把封面主色套到容器上（迷你播放条、全屏播放卡片各调用一次）。
 * 取色是异步的；换歌后旧结果按 token 丢弃，没有封面就退回主题默认色。
 */
export function applyAmbient(element, coverUrl) {
  if (!element) return;
  const token = (tokens.get(element) || 0) + 1;
  tokens.set(element, token);
  if (!coverUrl) {
    for (const name of VARS) element.style.removeProperty(name);
    return;
  }
  signedMediaUrl(coverUrl).then((url) => {
    if (!url) return;
    return loadColor(url).then((color) => {
      if (tokens.get(element) !== token) return;
      apply(element, paletteFor(baseColorFor(color || FALLBACK)));
    });
  });
}
