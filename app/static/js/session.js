// 会话刷新：登录、注册、退出后重新拉一次启动信息。
// 放在独立模块里，避免 api.js 与 store.js 互相引用。

import { api } from './api.js';
import { applyBootstrap, clearSession } from './store.js';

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
