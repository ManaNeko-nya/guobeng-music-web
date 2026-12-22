// 全局状态：只放跨视图共享的东西，视图自己的数据留在视图里。

export const state = {
  boot: null,
  me: null,
  lists: [],
  listsLoaded: false,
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

export function applyBootstrap(boot) {
  state.boot = boot || null;
  state.me = boot?.session?.user || null;
  state.backendOk = Boolean(boot?.backend?.ok);
  if (!state.me) {
    state.lists = [];
    state.listsLoaded = false;
  }
  return state.me;
}

export function clearSession() {
  state.me = null;
  state.lists = [];
  state.listsLoaded = false;
}

