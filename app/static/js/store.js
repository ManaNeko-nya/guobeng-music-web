// 全局状态：只放跨视图共享的东西，视图自己的数据留在视图里。

export const state = {
  boot: null,
  me: null,
  csrf: null,
  lists: [],
  listsLoaded: false,
  favoriteIds: new Set(),
  route: null,
  backendOk: true,
};

const listeners = new Map();

export function on(event, handler) {
  if (!listeners.has(event)) listeners.set(event, new Set());
  listeners.get(event).add(handler);
  return () => listeners.get(event)?.delete(handler);
}

export function emit(event, detail) {
  for (const handler of listeners.get(event) || []) {
    try {
      handler(detail);
    } catch (error) {
      console.error('事件处理失败', event, error);
    }
  }
}

export function isLoggedIn() {
  return Boolean(state.me);
}

export function isAdmin() {
  return state.me?.role === 'admin' || state.me?.role === 'root';
}

export function isRoot() {
  return state.me?.role === 'root';
}

/** 只有所有者或管理员可以改动作品；最终权限仍由后端判定。 */
export function canManage(ownerId) {
  if (!state.me) return false;
  if (isAdmin()) return true;
  return Boolean(ownerId) && ownerId === state.me.id;
}

/** 登录/注册成功后立即写入会话，不依赖额外的 bootstrap 往返。 */
export function applySession(user, csrf) {
  state.me = user || null;
  state.csrf = csrf || null;
  state.backendOk = true;
  if (!state.me) {
    state.lists = [];
    state.listsLoaded = false;
    state.favoriteIds.clear();
  }
  return state.me;
}

export function applyBootstrap(boot) {
  state.boot = boot || null;
  state.me = boot?.session?.user || null;
  state.csrf = boot?.session?.csrf || null;
  state.backendOk = Boolean(boot?.backend?.ok);
  if (!state.me) {
    state.lists = [];
    state.listsLoaded = false;
    state.favoriteIds.clear();
  }
  return state.me;
}

export function clearSession() {
  state.me = null;
  state.csrf = null;
  state.lists = [];
  state.listsLoaded = false;
  state.favoriteIds.clear();
}

export function setFavoriteIds(ids) {
  state.favoriteIds = new Set((ids || []).map(Number));
}

export function isFavorite(trackId) {
  return state.favoriteIds.has(Number(trackId));
}
