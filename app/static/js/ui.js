// 交互原语：提示条、弹窗、确认框、浮层菜单、错误处理。
// 这些是全局能力，只在这里实现一次。

import { removeActiveAccount } from './auth.js';
import { esc } from './dom.js';
import { icon } from './icons.js';
import { clearSession, emit, isLoggedIn } from './store.js';

/* ------------------------------ 提示 ------------------------------ */

export function toast(message, type = 'ok', timeout = 3400) {
  const root = document.getElementById('toast-root');
  if (!root) return;
  const el = document.createElement('div');
  el.className = 'toast ' + type;
  const glyph = type === 'err' ? 'alert' : type === 'warn' ? 'info' : 'check';
  el.innerHTML = icon(glyph) + '<div>' + esc(message) + '</div>';
  root.append(el);
  while (root.children.length > 4) root.firstElementChild.remove();

  const remove = () => {
    el.classList.add('out');
    setTimeout(() => el.remove(), 220);
  };
  const timer = setTimeout(remove, timeout);
  el.addEventListener('click', () => {
    clearTimeout(timer);
    remove();
  });
}

/* ------------------------------ 弹窗 ------------------------------ */

const modalStack = [];

export function openModal(options = {}) {
  const {
    title = '',
    subtitle = '',
    content = '',
    size = '',
    footer = null,
    onClose = null,
  } = options;

  const backdrop = document.createElement('div');
  backdrop.className = 'modal-backdrop';
  backdrop.innerHTML =
    '<div class="modal ' + size + '" role="dialog" aria-modal="true" aria-label="' + esc(title || '对话框') + '">' +
      '<div class="modal-head">' +
        '<div class="grow"><div class="modal-title">' + esc(title) + '</div>' +
        (subtitle ? '<div class="modal-sub">' + esc(subtitle) + '</div>' : '') +
        '</div>' +
        '<button class="icon-btn" type="button" data-close aria-label="关闭">' + icon('close') + '</button>' +
      '</div>' +
      '<div class="modal-body"></div>' +
      (footer ? '<div class="modal-foot"></div>' : '') +
    '</div>';

  const bodyEl = backdrop.querySelector('.modal-body');
  const footEl = backdrop.querySelector('.modal-foot');
  if (content instanceof Node) bodyEl.append(content);
  else bodyEl.innerHTML = content || '';
  if (footer instanceof Node) footEl.append(footer);
  else if (typeof footer === 'string') footEl.innerHTML = footer;

  document.getElementById('modal-root').append(backdrop);
  document.body.classList.add('modal-open');

  const handle = { el: backdrop, body: bodyEl, foot: footEl, close };
  modalStack.push(handle);

  function close() {
    if (!backdrop.isConnected) return;
    backdrop.remove();
    const index = modalStack.indexOf(handle);
    if (index >= 0) modalStack.splice(index, 1);
    if (!modalStack.length) document.body.classList.remove('modal-open');
    document.removeEventListener('keydown', onKey);
    onClose?.();
  }

  function onKey(event) {
    if (event.key === 'Escape' && modalStack[modalStack.length - 1] === handle) {
      event.stopPropagation();
      close();
    }
  }

  backdrop.addEventListener('mousedown', (event) => {
    if (event.target === backdrop) close();
  });
  backdrop.querySelector('[data-close]').addEventListener('click', close);
  document.addEventListener('keydown', onKey);

  setTimeout(() => {
    bodyEl.querySelector('input:not([type=hidden]), textarea, select, button')?.focus();
  }, 30);

  return handle;
}

export function closeAllModals() {
  while (modalStack.length) modalStack[modalStack.length - 1].close();
}

export function confirmDialog(options = {}) {
  const {
    title = '确认操作',
    message = '',
    confirmText = '确认',
    cancelText = '取消',
    danger = false,
  } = options;

  return new Promise((resolve) => {
    let done = false;
    const content = document.createElement('div');
    content.innerHTML = '<div class="confirm-text">' + esc(message) + '</div>';

    const foot = document.createElement('div');
    foot.className = 'inline';
    foot.style.gap = '9px';
    foot.innerHTML =
      '<button class="btn" data-cancel type="button">' + esc(cancelText) + '</button>' +
      '<button class="btn ' + (danger ? 'btn-danger' : 'btn-primary') + '" data-ok type="button">' + esc(confirmText) + '</button>';

    const modal = openModal({
      title,
      content,
      footer: foot,
      size: 'narrow',
      onClose: () => { if (!done) resolve(false); },
    });

    foot.querySelector('[data-cancel]').addEventListener('click', () => {
      done = true;
      modal.close();
      resolve(false);
    });
    foot.querySelector('[data-ok]').addEventListener('click', () => {
      done = true;
      modal.close();
      resolve(true);
    });
  });
}

export function promptDialog(options = {}) {
  const {
    title = '请输入',
    message = '',
    label = '',
    value = '',
    placeholder = '',
    confirmText = '确定',
    maxlength = 64,
  } = options;

  return new Promise((resolve) => {
    let done = false;
    const content = document.createElement('div');
    content.innerHTML =
      (message ? '<div class="confirm-text u-mb-4">' + esc(message) + '</div>' : '') +
      '<div class="field"><label class="label">' + esc(label) + '</label>' +
      '<input class="input" data-value maxlength="' + maxlength + '" value="' + esc(value) + '" placeholder="' + esc(placeholder) + '"></div>';

    const foot = document.createElement('div');
    foot.className = 'inline';
    foot.style.gap = '9px';
    foot.innerHTML =
      '<button class="btn" data-cancel type="button">取消</button>' +
      '<button class="btn btn-primary" data-ok type="button">' + esc(confirmText) + '</button>';

    const modal = openModal({
      title,
      content,
      footer: foot,
      size: 'narrow',
      onClose: () => { if (!done) resolve(null); },
    });

    const input = content.querySelector('[data-value]');
    const submit = () => {
      const text = input.value.trim();
      if (!text) {
        input.focus();
        return;
      }
      done = true;
      modal.close();
      resolve(text);
    };
    foot.querySelector('[data-cancel]').addEventListener('click', () => {
      done = true;
      modal.close();
      resolve(null);
    });
    foot.querySelector('[data-ok]').addEventListener('click', submit);
    input.addEventListener('keydown', (event) => {
      if (event.key === 'Enter') {
        event.preventDefault();
        submit();
      }
    });
    setTimeout(() => {
      input.focus();
      input.select();
    }, 40);
  });
}

/* ------------------------------ 浮层菜单 ------------------------------ */

/** 构造一个浮层菜单节点；onPick(item) 在点中某项时回调。 */
function buildMenu(items, onPick) {
  const menu = document.createElement('div');
  menu.className = 'popover';
  for (const item of items) {
    if (item === 'divider' || item.divider) {
      menu.append(document.createElement('hr'));
      continue;
    }
    const button = document.createElement('button');
    button.type = 'button';
    if (item.danger) button.className = 'danger';
    if (item.hint) button.title = item.hint;
    button.innerHTML = (item.icon ? icon(item.icon) : '') + '<span>' + esc(item.label) + '</span>';
    if (item.submenu && item.submenu.length) {
      button.classList.add('has-sub');
      button.setAttribute('aria-haspopup', 'true');
      let sub = null;
      let closeTimer = null;
      const closeSub = () => { if (sub) { sub.remove(); sub = null; } };
      const openSub = () => {
        closeSub();
        const rect = button.getBoundingClientRect();
        sub = buildMenu(item.submenu, (picked) => onPick(picked));
        document.getElementById('menu-root').append(sub);
        const subRect = sub.getBoundingClientRect();
        let left = rect.right + 4;
        if (left + subRect.width > window.innerWidth - 8) left = rect.left - subRect.width - 4;
        if (left < 8) left = 8;
        let top = rect.top;
        if (top + subRect.height > window.innerHeight - 8) {
          top = Math.max(8, window.innerHeight - subRect.height - 8);
        }
        sub.style.left = left + 'px';
        sub.style.top = top + 'px';
        sub.addEventListener('pointerenter', () => clearTimeout(closeTimer));
        sub.addEventListener('pointerleave', () => { closeTimer = setTimeout(closeSub, 160); });
      };
      button.addEventListener('pointerenter', openSub);
      button.addEventListener('pointerleave', () => { closeTimer = setTimeout(closeSub, 160); });
      button.addEventListener('click', (event) => {
        event.stopPropagation();
        if (sub) closeSub(); else openSub();
      });
      menu.append(button);
      continue;
    }
    button.addEventListener('click', (event) => {
      event.stopPropagation();
      onPick(item);
    });
    menu.append(button);
  }
  return menu;
}

export function showMenu(anchor, items) {
  document.querySelectorAll('.popover').forEach((item) => item.remove());

  const menu = buildMenu(items, (item) => {
    close();
    item.onClick?.();
  });
  document.getElementById('menu-root').append(menu);

  const rect = anchor.getBoundingClientRect();
  const width = menu.offsetWidth;
  const height = menu.offsetHeight;
  let left = rect.right - width;
  let top = rect.bottom + 6;
  if (left < 10) left = 10;
  if (left + width > window.innerWidth - 10) left = window.innerWidth - width - 10;
  if (top + height > window.innerHeight - 10) top = Math.max(10, rect.top - height - 6);
  menu.style.left = left + 'px';
  menu.style.top = top + 'px';

  function close() {
    document.querySelectorAll('.popover').forEach((node) => node.remove());
    document.removeEventListener('pointerdown', onOutside, true);
    document.removeEventListener('keydown', onKey);
    window.removeEventListener('scroll', close, true);
  }
  function onOutside(event) {
    if (!menu.contains(event.target) && !anchor.contains(event.target)) close();
  }
  function onKey(event) {
    if (event.key === 'Escape') close();
  }

  setTimeout(() => {
    document.addEventListener('pointerdown', onOutside, true);
    document.addEventListener('keydown', onKey);
    window.addEventListener('scroll', close, true);
  }, 0);
  return close;
}

/* ------------------------------ 错误 ------------------------------ */

export function setFormError(form, message) {
  let box = form.querySelector('.form-error');
  if (!box) {
    box = document.createElement('div');
    box.className = 'form-error';
    form.prepend(box);
  }
  box.textContent = message;
}

export function clearFormError(form) {
  const box = form.querySelector('.form-error');
  if (box) box.textContent = '';
}

export function apiErrorMessage(error) {
  if (!error) return '未知错误';
  const base = error.message || '请求失败';
  const fields = error.data?.errors;
  if (Array.isArray(fields) && fields.length) {
    const detail = fields.map((item) => {
      const field = String(item.field || '').replace(/^(?:query|body|header)\./, '');
      return (field ? field + '：' : '') + item.message;
    }).join('；');
    return base + '（' + detail + '）';
  }
  return base;
}

function retryHint(error) {
  const wait = Number(error?.retryAfter || 0);
  return wait > 0 ? '（请 ' + wait + ' 秒后重试）' : '';
}

export function handleError(error, options = {}) {
  const silent = options.silent;
  const status = error?.status;
  const message = apiErrorMessage(error);
  const withId = error?.requestId && status >= 500
    ? message + '（请求 ID：' + error.requestId + '）'
    : message;

  if (status === 401) {
    // 后端开了游客门禁时，未登录访问任何接口都是 401，别误报成"登录过期"。
    const wasLoggedIn = isLoggedIn();
    if (wasLoggedIn) removeActiveAccount();
    clearSession();
    if (!silent) {
      toast(wasLoggedIn ? '登录已过期，请重新登录' : '请先登录后再操作', 'warn');
    }
    emit('session:expired');
    return message;
  }
  if (status === 403 && /页面状态已失效/.test(message)) {
    // 旧会话页面缓存了过期状态时给出明确提示。
    toast('页面状态已失效，请刷新后重试', 'warn');
    return message;
  }
  if (status === 406) {
    if (!silent) toast('前后端 API 版本不一致，请刷新页面或更新前端', 'err', 5000);
    return message;
  }
  if (status === 0) {
    if (!silent) toast('无法连接前端服务，请检查终端输出', 'err');
    return message;
  }
  if (status === 429 && !silent) {
    toast(message + retryHint(error), 'warn', 5000);
    return message;
  }
  if (status === 503 && error?.error && error.error !== 'service_unavailable') {
    // upload_busy / db_busy / db_pool_timeout：服务还活着，只是暂时繁忙。
    if (!silent) toast(message + retryHint(error), 'warn', 5000);
    return message;
  }
  if (status === 504) {
    if (!silent) toast(withId, 'err', 5000);
    return message;
  }
  if (status === 507) {
    if (!silent) toast(message, 'warn', 5000);
    return message;
  }
  if (!silent) {
    const type = status === 403 || status === 422 || status === 503 ? 'warn' : 'err';
    toast(withId, type, 4200);
  }
  if (status === 503) emit('backend:down', message);
  return message;
}
