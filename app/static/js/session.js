// 会话流程：登录结果写入浏览器令牌库，启动信息靠当前令牌重新拉取。
// 放在独立模块里，避免 api.js 与 store.js 互相引用。

import { api } from './api.js';
import {
  activeAccount,
  listAccounts,
  removeActiveAccount,
  saveAccount,
  setActiveAccount,
} from './auth.js';
import { applyBootstrap, clearSession, state } from './store.js';

/** 登录/注册响应：令牌与用户信息落到浏览器，不经过服务端会话。 */
export function applyLoginResult(result) {
  const account = saveAccount(result?.tokens, result?.user);
  state.me = result?.user || null;
  window.dispatchEvent(new CustomEvent('mw:session-changed'));
  return account;
}

export async function refreshSession() {
  const boot = await api.bootstrap();
  applyBootstrap(boot);
  window.dispatchEvent(new CustomEvent('mw:session-changed'));
  return boot;
}

/** 退出当前账户；若浏览器还存有其他账户，自动切换到下一个。 */
export async function endSession(allDevices = false) {
  const account = activeAccount();
  try {
    await api.auth.logout(allDevices, account?.refreshToken || '');
  } catch (error) {
    console.warn('通知后端退出失败，继续清理本地令牌', error);
  }
  removeActiveAccount();
  clearSession();
  if (activeAccount()) {
    await refreshSession().catch((error) => console.warn('切换账户失败', error));
  }
  window.dispatchEvent(new CustomEvent('mw:session-changed'));
}

/** 只清本地当前账户（例如修改密码后后端已吊销全部令牌）。 */
export async function forgetSession() {
  removeActiveAccount();
  clearSession();
  if (activeAccount()) {
    await refreshSession().catch((error) => console.warn('切换账户失败', error));
  }
  window.dispatchEvent(new CustomEvent('mw:session-changed'));
}

/** 切换到浏览器里保存的另一个账户。 */
export async function switchAccount(id) {
  if (!setActiveAccount(id)) return false;
  clearSession();
  await refreshSession();
  return true;
}

export { listAccounts };
