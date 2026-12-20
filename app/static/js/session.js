// 会话刷新：登录、注册、退出后重新拉一次启动信息。
// 放在独立模块里，避免 api.js 与 store.js 互相引用。

import { api } from './api.js';
import { applyBootstrap, applySession, clearSession } from './store.js';

/** 登录/注册响应一回来就落地会话，不阻塞等待额外的 bootstrap 请求。 */
export function applyLoginSession(result) {
  applySession(result?.user, result?.csrf);
  window.dispatchEvent(new CustomEvent('mw:session-changed'));
  return result?.user || null;
}

export async function refreshSession() {
  const boot = await api.bootstrap();
  applyBootstrap(boot);
  window.dispatchEvent(new CustomEvent('mw:session-changed'));
  return boot;
}

export async function endSession(allDevices = false) {
  try {
    await api.auth.logout(allDevices);
  } catch (error) {
    console.warn('退出登录失败，继续清理本地状态', error);
  }
  clearSession();
  window.dispatchEvent(new CustomEvent('mw:session-changed'));
}
