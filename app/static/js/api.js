// API 客户端：所有后端调用的唯一入口。
// 接口地址只在这里出现一次，页面不直接拼 URL。

import {
  activeAccount,
  getAccessToken,
  isExpiring,
  removeActiveAccount,
  updateActiveTokens,
} from './auth.js';

export class ApiError extends Error {
  constructor(status, message, data = null, retryAfter = '', error = '', requestId = '') {
    super(message);
    this.name = 'ApiError';
    this.status = status;
    this.data = data;
    // 后端 429 会带 Retry-After，提示用户多久后再试。
    this.retryAfter = retryAfter;
    // 0.2.15 稳定机器码与排障标识（与响应头 X-Request-ID 一致）。
    this.error = error;
    this.requestId = requestId;
  }
}

const AUTH_PATHS = /^\/api\/auth\/(login|register|refresh)$/;

function buildHeaders(extra = {}) {
  const result = { 'X-Requested-With': 'XMLHttpRequest', ...extra };
  const token = getAccessToken();
  if (token) result.Authorization = 'Bearer ' + token;
  return result;
}

let refreshing = null;

/**
 * 用当前账户保存的 refresh token 换新令牌；并发请求共用同一次刷新。
 * 只有令牌被后端明确拒绝才移除账户，网络抖动保留令牌待下次重试。
 */
export function refreshAccessToken() {
  if (refreshing) return refreshing;
  const account = activeAccount();
  if (!account?.refreshToken) return Promise.resolve(false);
  refreshing = (async () => {
    try {
      const response = await fetch('/api/auth/refresh', {
        method: 'POST',
        credentials: 'same-origin',
        headers: {
          'Content-Type': 'application/json',
          'X-Requested-With': 'XMLHttpRequest',
        },
        body: JSON.stringify({ refresh_token: account.refreshToken }),
      });
      const payload = await response.json().catch(() => null);
      const tokens = payload && payload.code === 0 ? payload.data : null;
      if (response.ok && tokens?.access_token) {
        updateActiveTokens(tokens);
        return true;
      }
      if (response.status === 401 || response.status === 403 || response.status === 422) {
        removeActiveAccount();
      }
      return false;
    } catch (error) {
      console.error('刷新令牌失败', error);
      return false;
    } finally {
      refreshing = null;
    }
  })();
  return refreshing;
}

async function ensureTokenFresh() {
  const account = activeAccount();
  if (account?.refreshToken && isExpiring(account)) {
    await refreshAccessToken();
  }
}

export async function request(path, options = {}) {
  const { method = 'GET', body, headers, timeoutMs = 0 } = options;
  const skipRefresh = AUTH_PATHS.test(path);
  if (!skipRefresh) await ensureTokenFresh();

  const attempt = async () => {
    const init = {
      method,
      credentials: 'same-origin',
      headers: buildHeaders(headers),
    };
    if (body !== undefined) {
      init.headers['Content-Type'] = 'application/json';
      init.body = JSON.stringify(body);
    }

    // 客户端也要有超时：请求卡住时给出看得懂的错误，
    // 而不是让界面一直停在"处理中"。
    const controller = timeoutMs > 0 ? new AbortController() : null;
    const timer = controller ? setTimeout(() => controller.abort(), timeoutMs) : null;
    if (controller) init.signal = controller.signal;

    try {
      const response = await fetch(path, init);
      // 响应体也要在超时范围内：只等响应头的话，
      // 服务端把头发出就不动了，页面还是会一直转圈。
      const text = await response.text();
      return { response, text };
    } catch (error) {
      if (controller?.signal.aborted) {
        throw new ApiError(0, '请求超时，请稍后重试', null);
      }
      throw new ApiError(0, '无法连接前端服务', null);
    } finally {
      if (timer) clearTimeout(timer);
    }
  };

  let { response, text } = await attempt();
  if (response.status === 401 && !skipRefresh && activeAccount()?.refreshToken) {
    if (await refreshAccessToken()) {
      ({ response, text } = await attempt());
    }
  }

  let payload = null;
  if (text) {
    try {
      payload = JSON.parse(text);
    } catch (error) {
      payload = null;
    }
  }

  const code = payload && typeof payload === 'object' ? payload.code : undefined;
  if (!response.ok || (code !== undefined && code !== 0)) {
    const message = payload?.message || ('请求失败（HTTP ' + response.status + '）');
    throw new ApiError(
      response.status,
      message,
      payload?.data ?? null,
      response.headers.get('Retry-After') || '',
      payload?.error || '',
      payload?.request_id || response.headers.get('X-Request-ID') || '',
    );
  }
  if (payload && typeof payload === 'object' && 'data' in payload) return payload.data;
  return payload;
}

export const get = (path, options) => request(path, options);
export const post = (path, body, options) => request(path, { ...options, method: 'POST', body });
export const patch = (path, body) => request(path, { method: 'PATCH', body });
export const put = (path, body) => request(path, { method: 'PUT', body });
export const del = (path) => request(path, { method: 'DELETE' });

export function qs(params = {}) {
  const search = new URLSearchParams();
  for (const [key, value] of Object.entries(params || {})) {
    if (value === undefined || value === null || value === '') continue;
    search.set(key, String(value));
  }
  const text = search.toString();
  return text ? '?' + text : '';
}

/* ------------------------------ 上传 ------------------------------ */

async function uploadRaw(url, file, fields, onProgress, options = {}) {
  await ensureTokenFresh();
  return new Promise((resolve, reject) => {
    const form = new FormData();
    form.append('file', file, file.name || 'upload.bin');
    for (const [key, value] of Object.entries(fields || {})) {
      if (value === undefined || value === null || value === '') continue;
      form.append(key, String(value));
    }

    const xhr = new XMLHttpRequest();
    xhr.open('POST', url);
    const headers = buildHeaders();
    delete headers['Content-Type'];
    if (options.idempotencyKey) headers['Idempotency-Key'] = String(options.idempotencyKey);
    for (const [key, value] of Object.entries(headers)) xhr.setRequestHeader(key, value);

    xhr.upload.addEventListener('progress', (event) => {
      if (event.lengthComputable && onProgress) onProgress(event.loaded / event.total);
    });
    xhr.addEventListener('load', () => {
      let payload = null;
      try {
        payload = JSON.parse(xhr.responseText);
      } catch (error) {
        payload = null;
      }
      if (xhr.status >= 200 && xhr.status < 300 && payload && payload.code === 0) {
        resolve(payload.data);
        return;
      }
      reject(new ApiError(
        xhr.status || 0,
        payload?.message || ('上传失败（HTTP ' + xhr.status + '）'),
        payload?.data ?? null,
        xhr.getResponseHeader('Retry-After') || '',
        payload?.error || '',
        payload?.request_id || xhr.getResponseHeader('X-Request-ID') || '',
      ));
    });
    xhr.addEventListener('error', () => reject(new ApiError(0, '上传中断，请重试')));
    xhr.addEventListener('abort', () => reject(new ApiError(0, '上传已取消')));
    xhr.send(form);
  });
}

/* ------------------------------ 接口清单 ------------------------------ */

// 登录/注册要验密码哈希，后端偶发慢到几十秒；客户端留足余量再放弃。
const AUTH_TIMEOUT_MS = 150000;

export const api = {
  bootstrap: () => get('/api/bootstrap'),
  health: () => get('/api/health'),

  auth: {
    login: (account, password) =>
      post('/api/auth/login', { account, password }, { timeoutMs: AUTH_TIMEOUT_MS }),
    register: (payload) =>
      post('/api/auth/register', payload, { timeoutMs: AUTH_TIMEOUT_MS }),
    logout: (all = false, refreshToken = '') =>
      post('/api/auth/logout', { all, refresh_token: refreshToken }),
    session: () => get('/api/auth/session'),
    updateProfile: (payload) => patch('/api/auth/profile', payload),
    changePassword: (oldPassword, newPassword) =>
      post('/api/auth/password', { old_password: oldPassword, new_password: newPassword }),
    publicProfile: (uuid) => get('/api/auth/users/' + encodeURIComponent(uuid)),
  },

  /** 账户管理（仅 root）：列表/改角色/删除。 */
  admin: {
    users: (params) => get('/api/admin/users' + qs(params)),
    setRole: (uuid, role) => patch('/api/admin/users/' + encodeURIComponent(uuid), { role }),
    removeUser: (uuid) => del('/api/admin/users/' + encodeURIComponent(uuid)),
  },

  search: (params) => get('/api/search' + qs(params)),

  albums: {
    list: (params) => get('/api/albums' + qs(params)),
    recommended: (params) => get('/api/albums/recommendations' + qs(params)),
    detail: (id) => get('/api/albums/' + id),
    create: (payload) => post('/api/albums', payload),
    update: (id, payload) => patch('/api/albums/' + id, payload),
    remove: (id) => del('/api/albums/' + id),
    addTrack: (id, payload) => post('/api/albums/' + id + '/tracks', payload),
    reorder: (id, trackIds) => post('/api/albums/' + id + '/tracks/reorder', { track_ids: trackIds }),
  },

  artists: {
    list: (params) => get('/api/artists' + qs(params)),
    detail: (id) => get('/api/artists/' + id),
    tracks: (id, params) => get('/api/artists/' + id + '/tracks' + qs(params)),
    create: (payload) => post('/api/artists', payload),
    update: (id, payload) => patch('/api/artists/' + id, payload),
    remove: (id) => del('/api/artists/' + id),
  },

  tracks: {
    list: (params) => get('/api/tracks' + qs(params)),
    detail: (id) => get('/api/tracks/' + id),
    update: (id, payload) => patch('/api/tracks/' + id, payload),
    remove: (id) => del('/api/tracks/' + id),
    lyrics: (id) => get('/api/tracks/' + id + '/lyrics'),
    saveLyrics: (id, lyrics) => put('/api/tracks/' + id + '/lyrics', { lyrics }),
    clearLyrics: (id) => del('/api/tracks/' + id + '/lyrics'),
    audioLink: (id) => post('/api/tracks/' + id + '/audio-link'),
  },

  comments: {
    list: (trackId, params) => get('/api/tracks/' + trackId + '/comments' + qs(params)),
    create: (trackId, payload) => post('/api/tracks/' + trackId + '/comments', payload),
    remove: (id) => del('/api/comments/' + id),
    clear: (trackId) => del('/api/tracks/' + trackId + '/comments'),
  },

  favorites: {
    list: (params) => get('/api/favorites' + qs(params)),
    add: (payload) => post('/api/favorites', payload),
    update: (trackId, payload) => patch('/api/favorites/' + trackId, payload),
    remove: (trackId) => del('/api/favorites/' + trackId),
    check: (trackId) => get('/api/favorites/check/' + trackId),
    checkBatch: (trackIds) =>
      get('/api/favorites/check-batch' + qs({ track_ids: trackIds.join(',') })),
    lists: () => get('/api/favorite-lists'),
    createList: (name) => post('/api/favorite-lists', { name }),
    renameList: (id, name) => patch('/api/favorite-lists/' + id, { name }),
    removeList: (id) => del('/api/favorite-lists/' + id),
    orderLists: (listIds) => put('/api/favorite-lists/order', { list_ids: listIds }),
    orderTracks: (listId, trackIds) => put('/api/favorite-lists/' + listId + '/order', { track_ids: trackIds }),
  },

  history: {
    list: (params) => get('/api/history' + qs(params)),
    report: (payload) => post('/api/history', payload),
    remove: (id) => del('/api/history/' + id),
    clear: () => del('/api/history'),
    track: (trackId) => get('/api/history/track/' + trackId),
    removeAlbum: (albumId) => del('/api/history/album/' + albumId),
    lastAlbum: (albumId) => get('/api/history/album/' + albumId + '/last'),
  },

  uploads: {
    image: (kind, file, onProgress, options = {}) =>
      uploadRaw('/api/uploads/image?kind=' + encodeURIComponent(kind), file, {}, onProgress, options),
    albumTrack: (albumId, file, fields, onProgress) =>
      uploadRaw('/api/uploads/album-track?album_id=' + encodeURIComponent(albumId), file, fields, onProgress),
    trackAudio: (trackId, file, fields, onProgress) =>
      uploadRaw('/api/uploads/track-audio?track_id=' + encodeURIComponent(trackId), file, fields, onProgress),
  },

  media: {
    link: (path) => post('/api/media/link', { path }),
    // 2.14.0 媒体空引用（仅管理员）
    orphans: () => get('/api/media/orphans'),
    cleanOrphans: () => del('/api/media/orphans'),
  },
};

/** 读取本地音频时长，用于上传前补齐 duration_sec。 */
export function probeDuration(file) {
  return new Promise((resolve) => {
    const looksAudio = /^audio\//.test(file?.type || '') ||
      /\.(mp3|flac|wav|m4a|aac|ogg|opus)$/i.test(file?.name || '');
    if (!file || !looksAudio) {
      resolve(null);
      return;
    }
    const audio = document.createElement('audio');
    const url = URL.createObjectURL(file);
    const done = (value) => {
      URL.revokeObjectURL(url);
      audio.remove();
      resolve(value);
    };
    audio.preload = 'metadata';
    audio.src = url;
    audio.addEventListener('loadedmetadata', () => {
      done(Number.isFinite(audio.duration) ? Math.round(audio.duration * 10) / 10 : null);
    });
    audio.addEventListener('error', () => done(null));
    setTimeout(() => done(null), 8000);
  });
}
