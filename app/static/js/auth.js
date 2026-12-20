// 浏览器端登录态：访问令牌、刷新令牌与多账户索引都存在 localStorage。
// 前端服务不保存会话；每个请求把当前账户的访问令牌放进 Authorization 头。

const KEY = 'mw_auth_v1';

function empty() {
  return { activeId: null, accounts: {} };
}

function read() {
  try {
    const raw = localStorage.getItem(KEY);
    if (!raw) return empty();
    const data = JSON.parse(raw);
    if (!data || typeof data !== 'object' || typeof data.accounts !== 'object') return empty();
    return {
      activeId: data.activeId || null,
      accounts: data.accounts || {},
    };
  } catch (error) {
    console.error('读取登录态失败', error);
    return empty();
  }
}

function write(data) {
  try {
    localStorage.setItem(KEY, JSON.stringify(data));
  } catch (error) {
    console.error('保存登录态失败', error);
  }
}

/** 当前激活账户；没有则为 null。 */
export function activeAccount() {
  const data = read();
  if (!data.activeId) return null;
  return data.accounts[data.activeId] || null;
}

export function listAccounts() {
  const data = read();
  return Object.values(data.accounts).sort((a, b) => (b.savedAt || 0) - (a.savedAt || 0));
}

export function getAccessToken() {
  return activeAccount()?.accessToken || '';
}

export function isExpiring(account, skewMs = 30000) {
  if (!account?.expiresAt) return false;
  return account.expiresAt - skewMs <= Date.now();
}

/** 登录/注册成功后写入（或更新）一个账户，并切换为当前账户。 */
export function saveAccount(tokens, user) {
  if (!tokens?.access_token) return null;
  const data = read();
  const id = String(
    user?.id ?? user?.uuid ?? user?.username ?? ('account-' + Date.now()),
  );
  const previous = data.accounts[id] || {};
  data.accounts[id] = {
    id,
    user: user || previous.user || {},
    accessToken: tokens.access_token,
    refreshToken: tokens.refresh_token || previous.refreshToken || '',
    expiresAt: Date.now() + (Number(tokens.expires_in) || 1800) * 1000,
    savedAt: Date.now(),
  };
  data.activeId = id;
  write(data);
  return data.accounts[id];
}

/** 刷新成功后只更新当前账户的令牌。 */
export function updateActiveTokens(tokens) {
  if (!tokens?.access_token) return null;
  const data = read();
  const account = data.accounts[data.activeId];
  if (!account) return null;
  account.accessToken = tokens.access_token;
  account.refreshToken = tokens.refresh_token || account.refreshToken;
  account.expiresAt = Date.now() + (Number(tokens.expires_in) || 1800) * 1000;
  data.accounts[data.activeId] = account;
  write(data);
  return account;
}

/** 切换账户；不存在返回 false。 */
export function setActiveAccount(id) {
  const data = read();
  if (!data.accounts[id]) return false;
  data.activeId = id;
  write(data);
  return true;
}

/** 移除当前账户（退出登录 / 密码已改 / 刷新失效）；返回下一个可用账户。 */
export function removeActiveAccount() {
  const data = read();
  if (!data.activeId) return null;
  delete data.accounts[data.activeId];
  const rest = Object.keys(data.accounts);
  data.activeId = rest.length ? rest[0] : null;
  write(data);
  return data.activeId ? data.accounts[data.activeId] : null;
}
