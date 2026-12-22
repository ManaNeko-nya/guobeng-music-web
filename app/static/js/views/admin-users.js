// 账户管理（仅 root）：列出/搜索账户、设置角色（user/admin）、删除账户。
// 后端 2.12.0 起提供 /users 系列接口，仅 root 可调用。

import { api } from '../api.js';
import { avatarHtml, emptyState, errorState, listRow, sectionHead } from '../components.js';
import { esc } from '../dom.js';
import { formatDate, roleLabel } from '../format.js';
import { icon } from '../icons.js';
import { confirmDialog, handleError, showMenu, toast } from '../ui.js';

const PAGE_SIZE = 20;

/** 账户管理区块的初始 HTML（未加载数据）。 */
export function adminUsersSectionHtml() {
  return (
    '<div class="section" data-admin-users>' +
      sectionHead('账户管理') +
      '<form class="inline" data-users-form>' +
        '<input class="input grow" type="search" data-users-q placeholder="搜索用户名或昵称">' +
        '<button class="btn btn-primary" type="submit">搜索</button>' +
      '</form>' +
      '<div data-users-body><div class="comments-state">加载中…</div></div>' +
    '</div>'
  );
}

/** 绑定账户管理区块的加载与交互。 */
export function bindAdminUsers(root) {
  const box = root.querySelector('[data-admin-users]');
  if (!box) return;
  const body = box.querySelector('[data-users-body]');
  const form = box.querySelector('[data-users-form]');
  const input = box.querySelector('[data-users-q]');

  const view = { page: 1, totalPages: 1, q: '', items: [] };

  function rowHtml(user) {
    const name = user.nickname || user.username || '?';
    const role = user.role || 'user';
    const roleBadge = '<span class="badge ' + (role === 'root' ? 'badge-danger' : role === 'admin' ? 'badge-accent' : '') + '">' +
      esc(roleLabel(role)) + '</span>';
    const activeBadge = user.active === false ? ' <span class="badge badge-warn">已停用</span>' : '';
    const sub = '@' + esc(user.username) + ' · 注册于 ' + esc(formatDate(user.created_at)) +
      (user.last_login_at ? ' · 最近登录 ' + esc(formatDate(user.last_login_at)) : '');
    const actions =
      (role !== 'root'
        ? '<button class="icon-btn sm" type="button" data-action="change-role" data-uuid="' + esc(user.id) +
          '" title="修改角色">' + icon('edit') + '</button>'
        : '') +
      (role !== 'root'
        ? '<button class="icon-btn sm" type="button" data-action="delete-user" data-uuid="' + esc(user.id) +
          '" title="删除账户">' + icon('trash') + '</button>'
        : '');
    return listRow({
      cover: avatarHtml(user, 'sm'),
      title: esc(name) + ' ' + roleBadge + activeBadge,
      sub,
      actions,
      attributes: ' data-user-uuid="' + esc(user.id) + '"',
    });
  }

  function render() {
    if (!view.items.length) {
      body.innerHTML = emptyState('user', '没有账户', view.q ? '换个关键词试试' : '');
      return;
    }
    body.innerHTML =
      '<div class="panel"><div class="panel-body tight" data-users-list>' +
        view.items.map(rowHtml).join('') +
      '</div></div>' +
      '<div class="inline">' +
        '<button class="btn btn-sm" type="button" data-users-prev' + (view.page <= 1 ? ' disabled' : '') + '>上一页</button>' +
        '<span class="faint">第 ' + view.page + ' / ' + view.totalPages + ' 页</span>' +
        '<button class="btn btn-sm" type="button" data-users-next' + (view.page >= view.totalPages ? ' disabled' : '') + '>下一页</button>' +
      '</div>';
  }

  async function load(page = 1) {
    body.innerHTML = '<div class="comments-state">加载中…</div>';
    try {
      const data = await api.admin.users({ page, page_size: PAGE_SIZE, q: view.q });
      view.items = data.items || [];
      view.page = data.page || page;
      view.totalPages = data.total_pages || 1;
      render();
    } catch (error) {
      handleError(error);
      body.innerHTML = errorState(error.message || '加载失败');
    }
  }

  form?.addEventListener('submit', (event) => {
    event.preventDefault();
    view.q = input?.value.trim() || '';
    load(1);
  });

  body.addEventListener('click', async (event) => {
    if (event.target.closest('[data-users-prev]')) { load(view.page - 1); return; }
    if (event.target.closest('[data-users-next]')) { load(view.page + 1); return; }
    if (event.target.closest('[data-retry]')) { load(view.page); return; }

    const button = event.target.closest('[data-action]');
    if (!button) return;
    const uuid = button.dataset.uuid;
    const user = view.items.find((item) => String(item.id) === String(uuid));
    if (!user) return;

    if (button.dataset.action === 'change-role') {
      const next = user.role === 'admin' ? 'user' : 'admin';
      showMenu(button, [
        { label: '设为普通用户', icon: 'user', onClick: () => changeRole(user, 'user') },
        { label: '设为管理员', icon: 'shield', onClick: () => changeRole(user, 'admin') },
      ]);
      return;
    }
    if (button.dataset.action === 'delete-user') {
      const confirmed = await confirmDialog({
        title: '删除账户',
        message: '确定物理删除账户「' + (user.nickname || user.username) + '」吗？其收藏、历史与令牌会一并删除，不可恢复。',
        confirmText: '删除',
        danger: true,
      });
      if (!confirmed) return;
      try {
        await api.admin.removeUser(user.id);
        toast('账户已删除');
        load(view.page);
      } catch (error) {
        handleError(error);
      }
    }
  });

  async function changeRole(user, role) {
    if ((user.role || 'user') === role) return;
    try {
      await api.admin.setRole(user.id, role);
      toast('角色已更新');
      load(view.page);
    } catch (error) {
      handleError(error);
    }
  }

  load(1);
}
