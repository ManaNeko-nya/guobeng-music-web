// 媒体签名：后端 allow_guest=false 时 /media/* 只认 exp/sig 短期签名，
// <img>/<audio> 不会带 Authorization 头，所以统一用签名接口换取带 exp/sig 的地址。
// 按路径缓存签名（提前 60 秒续签）；页面里带 data-media 的节点由全局观察器补 src。

import { api } from './api.js';

const cache = new Map(); // key -> { promise, url, expiresAt }

/** 是否是走 BFF 的本地媒体路径。 */
export function isMediaUrl(url) {
  return typeof url === 'string' && url.startsWith('/media/');
}

/** 去掉 query，只留 /media/... 路径。 */
export function mediaPath(url) {
  const text = String(url || '');
  const cut = text.search(/[?#]/);
  return cut >= 0 ? text.slice(0, cut) : text;
}

/** 后端返回 /media/... ，前端统一走 BFF 的 /api/media/... （不带签名时仍可用于外链）。 */
export function mediaUrl(url) {
  if (!url) return '';
  const text = String(url);
  if (/^https?:\/\//i.test(text)) return text;
  if (text.startsWith('/media/')) return '/api/media/' + text.slice(7);
  return text;
}

function toBff(signedUrl) {
  return mediaUrl(signedUrl);
}

function signedFetch(key, loader) {
  const cached = cache.get(key);
  if (cached?.promise) {
    if (cached.url && cached.expiresAt - Date.now() > 60 * 1000) {
      return Promise.resolve(cached.url);
    }
    return cached.promise;
  }
  if (cached?.url && cached.expiresAt - Date.now() > 60 * 1000) {
    return Promise.resolve(cached.url);
  }
  const entry = { url: '', expiresAt: 0, promise: null };
  entry.promise = loader()
    .then((data) => {
      const signed = data?.url || '';
      entry.url = signed ? toBff(signed) : '';
      entry.expiresAt = Date.now() + (Number(data?.expires_in) || 600) * 1000;
      entry.promise = null;
      return entry.url;
    })
    .catch((error) => {
      console.error('媒体签名失败', key, error);
      cache.delete(key);
      return '';
    });
  cache.set(key, entry);
  return entry.promise;
}

/**
 * 取某个媒体路径的签名地址（已映射成 BFF 的 /api/media/...?exp&sig）。
 * 同一路径并发只发一次请求；快过期时自动重签。
 */
export function signedMediaUrl(url, force = false) {
  const key = mediaPath(url);
  if (!key.startsWith('/media/')) return Promise.resolve(mediaUrl(url));
  if (force) cache.delete(key);
  return signedFetch(key, () => api.media.link(key));
}

/** 音频地址：/media/ 音频走 audio-link（有效期随时长延长），外部 http(s) 原样返回。 */
export function signedAudioUrl(track, force = false) {
  const raw = String(track?.audio_url || '');
  if (!raw) return Promise.resolve('');
  if (!isMediaUrl(raw)) return Promise.resolve(mediaUrl(raw));
  const key = 'track:' + track.id + '|' + raw;
  if (force) cache.delete(key);
  return signedFetch(key, () => api.tracks.audioLink(track.id));
}

/** 换账户后清空缓存（签名与令牌绑定）。 */
export function clearMediaCache() {
  cache.clear();
}

function markFailed(img) {
  img.hidden = true;
  const letter = img.parentElement?.querySelector('.cover-letter');
  if (letter) letter.hidden = false;
}

/** 签名过期时重新换取一次；仍失败则退回首字母占位。 */
function bindRetry(img, path) {
  img.addEventListener('error', () => {
    if (img.dataset.mediaRetried) {
      markFailed(img);
      return;
    }
    img.dataset.mediaRetried = '1';
    signedMediaUrl(path, true).then((src) => {
      if (!src) {
        markFailed(img);
        return;
      }
      img.src = src + (src.includes('?') ? '&' : '?') + '_r=' + Date.now();
    });
  });
}

/** 扫描节点里需要签名的 img[data-media]，补上 src；失败时退回显示首字母。 */
export function hydrateMedia(root = document) {
  const nodes = root.querySelectorAll ? root.querySelectorAll('img[data-media]:not([src])') : [];
  nodes.forEach((img) => {
    const path = img.dataset.media;
    if (!path || img.dataset.pending) return;
    img.dataset.pending = '1';
    bindRetry(img, path);
    signedMediaUrl(path).then((src) => {
      if (!src) {
        markFailed(img);
        return;
      }
      img.src = src;
    });
  });
}

/** 全局接管：新插入的 data-media 图片自动签名。 */
export function watchMedia() {
  hydrateMedia(document);
  if (!window.MutationObserver) return;
  const observer = new MutationObserver((mutations) => {
    for (const mutation of mutations) {
      mutation.addedNodes.forEach((node) => {
        if (node.nodeType !== 1) return;
        if (node.matches?.('img[data-media]')) hydrateMedia({ querySelectorAll: () => [node] });
        else if (node.querySelectorAll) hydrateMedia(node);
      });
    }
  });
  observer.observe(document.body, { childList: true, subtree: true });
}
