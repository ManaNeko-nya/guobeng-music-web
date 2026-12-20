// 媒体签名：后端 allow_guest=false 时 /media/* 只认 exp/sig 短期签名，
// <img>/<audio> 不会带 Authorization 头，所以统一用 POST /api/media/link 换签名。
// 按路径缓存签名（提前 60 秒续签）；页面里带 data-media 的节点由全局观察器补 src。

import { api } from './api.js';

const cache = new Map(); // path -> { promise, url, expiresAt }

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
  const text = String(signedUrl || '');
  if (/^https?:\/\//i.test(text)) return text;
  if (text.startsWith('/media/')) return '/api/media/' + text.slice(7);
  return text;
}

/**
 * 取某个媒体路径的签名地址（已映射成 BFF 的 /api/media/...?exp&sig）。
 * 同一路径并发只发一次请求；快过期时自动重签。
 */
export function signedMediaUrl(url) {
  const key = mediaPath(url);
  if (!key.startsWith('/media/')) return Promise.resolve(mediaUrl(url));
  const cached = cache.get(key);
  if (cached?.promise) {
    if (cached.url && cached.expiresAt - Date.now() > 60 * 1000) {
      return Promise.resolve(cached.url);
    }
    return cached.promise;
  }
  const entry = { url: '', expiresAt: 0, promise: null };
  entry.promise = api.media.link(key)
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

/** 换账户后清空缓存（签名与令牌绑定）。 */
export function clearMediaCache() {
  cache.clear();
}

/** 扫描节点里需要签名的 img[data-media]，补上 src；失败时退回显示首字母。 */
export function hydrateMedia(root = document) {
  const nodes = root.querySelectorAll ? root.querySelectorAll('img[data-media]:not([src])') : [];
  nodes.forEach((img) => {
    const path = img.dataset.media;
    if (!path || img.dataset.pending) return;
    img.dataset.pending = '1';
    signedMediaUrl(path).then((src) => {
      if (!src) {
        // 签名失败：隐藏图片，让 cover-letter 显示出来。
        img.hidden = true;
        const letter = img.parentElement?.querySelector('.cover-letter');
        if (letter) letter.hidden = false;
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
