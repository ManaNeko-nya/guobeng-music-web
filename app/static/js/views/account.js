// 账号：公开资料、个人资料、密码与会话。

import { api } from '../api.js';
import {
  avatarHtml,
  emptyState,
  errorState,
} from '../components.js';
import { esc } from '../dom.js';
import { formatDate, roleLabel } from '../format.js';
import { state } from '../store.js';
import { pickImage } from '../dialogs.js';
import { endSession, forgetSession, refreshSession } from '../session.js';
import {
  clearFormError,
  confirmDialog,
  handleError,
  setFormError,
  toast,
} from '../ui.js';

/** 账号页：带 uuid 看公开资料，否则看自己的账号。 */
export async function accountView(container, ctx) {
  if (ctx.params.uuid) {
    await renderPublic(container, ctx);
    return;
  }
  await renderOwn(container, ctx);
}

/** 公开资料页。 */
async function renderPublic(container, ctx) {
  const root = document.createElement('div');
  root.className = 'page';

  let profile = null;
  try {
    profile = await api.auth.publicProfile(ctx.params.uuid);
  } catch (error) {
    handleError(error);
    root.innerHTML = errorState('打不开这个用户的资料');
    container.replaceChildren(root);
    root.querySelector('[data-retry]')?.addEventListener('click', () => renderPublic(container, ctx));
    return;
  }

  const me = profile || {};
  const rows = [
    ['昵称', me.nickname || '—'],
    ['用户名', '@' + (me.username || '—')],
    ['角色', roleLabel(me.role)],
    ['注册时间', formatDate(me.created_at)],
  ];

  root.innerHTML =
    '<div class="page-head">' +
      '<div><h1 class="page-title">公开资料</h1>' +
      '<div class="page-sub">看看这位朋友都听了些什么</div></div>' +
      '<div class="page-head-actions">' +
        '<a class="btn btn-sm btn-ghost" href="#/me">返回我的账号</a>' +
      '</div>' +
    '</div>' +
    '<div class="panel">' +
      '<div class="panel-head">' +
        '<div class="section-title">' + esc(me.nickname || me.username || '用户') + '</div>' +
      '</div>' +
      '<div class="panel-body">' +
        '<div class="stack">' +
          avatarHtml(me, 'xl') +
          '<div class="kv">' +
            rows.map(([key, value]) =>
              '<div class="kv-row"><span class="kv-key">' + esc(key) + '</span>' +
              '<span class="kv-val">' + esc(value) + '</span></div>').join('') +
          '</div>' +
          (me.bio ? '<div class="hero-desc">' + esc(me.bio) + '</div>' : '') +
        '</div>' +
      '</div>' +
    '</div>';

  container.replaceChildren(root);
}

/** 我的账号页：头像、资料、密码三块。 */
async function renderOwn(container, ctx) {
  const root = document.createElement('div');
  root.className = 'page';

  const me = state.me;
  if (!me) {
    root.innerHTML = emptyState('lock', '请先登录', '登录后可以管理账号',
      '<a class="btn btn-primary" href="#/login">去登录</a>');
    container.replaceChildren(root);
    return;
  }

  const avatarPanel =
    '<div class="panel">' +
      '<div class="panel-head"><div class="section-title">头像</div></div>' +
      '<div class="panel-body">' +
        '<div class="inline">' +
          avatarHtml(me, 'xl') +
          '<div class="stack">' +
            '<div class="faint">' +
              (me.avatar_url ? '已经是自定义头像' : '还没有设置头像，上传一张试试') +
            '</div>' +
            '<div class="inline">' +
              '<button class="btn btn-sm btn-primary" type="button" data-upload-avatar>上传头像</button>' +
              (me.avatar_url
                ? '<button class="btn btn-sm btn-ghost" type="button" data-clear-avatar>清除头像</button>'
                : '') +
            '</div>' +
          '</div>' +
        '</div>' +
      '</div>' +
    '</div>';

  const profilePanel =
    '<div class="panel">' +
      '<div class="panel-head"><div class="section-title">资料</div></div>' +
      '<div class="panel-body">' +
        '<form data-form="profile">' +
          '<div class="form-error"></div>' +
          '<div class="field">' +
            '<label class="label" for="acc-nickname">昵称</label>' +
            '<input class="input" id="acc-nickname" name="nickname" maxlength="64" ' +
              'value="' + esc(me.nickname || '') + '" placeholder="怎么称呼你">' +
          '</div>' +
          '<div class="field">' +
            '<label class="label" for="acc-bio">简介</label>' +
            '<textarea class="textarea" id="acc-bio" name="bio" maxlength="500" rows="4" ' +
              'placeholder="写点什么">' + esc(me.bio || '') + '</textarea>' +
          '</div>' +
          '<button class="btn btn-primary" type="submit">保存资料</button>' +
        '</form>' +
      '</div>' +
    '</div>';

  const passwordPanel =
    '<div class="panel">' +
      '<div class="panel-head"><div class="section-title">修改密码</div></div>' +
      '<div class="panel-body">' +
        '<form data-form="password">' +
          '<div class="form-error"></div>' +
          '<div class="field">' +
            '<label class="label" for="acc-old">原密码</label>' +
            '<input class="input" id="acc-old" name="old_password" type="password" autocomplete="current-password">' +
          '</div>' +
          '<div class="field">' +
            '<label class="label" for="acc-new">新密码</label>' +
            '<input class="input" id="acc-new" name="new_password" type="password" autocomplete="new-password">' +
          '</div>' +
          '<div class="field">' +
            '<label class="label" for="acc-new2">确认新密码</label>' +
            '<input class="input" id="acc-new2" name="confirm_password" type="password" autocomplete="new-password">' +
          '</div>' +
          '<div class="hint">修改密码后，所有设备都需要重新登录。</div>' +
          '<button class="btn btn-primary" type="submit">修改密码</button>' +
        '</form>' +
      '</div>' +
    '</div>';

  root.innerHTML =
    '<div class="page-head">' +
      '<div><h1 class="page-title">我的账号</h1>' +
      '<div class="page-sub">' + esc(roleLabel(me.role)) + ' · @' + esc(me.username) + '</div></div>' +
      '<div class="page-head-actions">' +
        '<button class="btn btn-sm btn-ghost" type="button" data-logout-all>退出全部设备</button>' +
      '</div>' +
    '</div>' +
    avatarPanel + profilePanel + passwordPanel;

  container.replaceChildren(root);

  const profileForm = root.querySelector('[data-form="profile"]');
  profileForm?.addEventListener('submit', async (event) => {
    event.preventDefault();
    clearFormError(profileForm);
    const nickname = profileForm.querySelector('[name="nickname"]').value.trim();
    const bio = profileForm.querySelector('[name="bio"]').value.trim();
    try {
      await api.auth.updateProfile({ nickname, bio });
      await refreshSession();
      toast('资料已保存');
      await renderOwn(container, ctx);
    } catch (error) {
      handleError(error);
    }
  });

  const passwordForm = root.querySelector('[data-form="password"]');
  passwordForm?.addEventListener('submit', async (event) => {
    event.preventDefault();
    clearFormError(passwordForm);
    const oldPassword = passwordForm.querySelector('[name="old_password"]').value;
    const newPassword = passwordForm.querySelector('[name="new_password"]').value;
    const confirmPassword = passwordForm.querySelector('[name="confirm_password"]').value;
    if (!oldPassword || !newPassword) {
      setFormError(passwordForm, '请填写原密码与新密码');
      return;
    }
    if (newPassword !== confirmPassword) {
      setFormError(passwordForm, '两次输入的新密码不一致');
      return;
    }
    try {
      await api.auth.changePassword(oldPassword, newPassword);
      toast('密码已修改，请重新登录');
      // 后端已吊销全部 refresh token，本地令牌直接丢弃，不再调用退出接口。
      await forgetSession();
      location.hash = '#/login';
    } catch (error) {
      handleError(error);
    }
  });

  root.querySelector('[data-upload-avatar]')?.addEventListener('click', async () => {
    const url = await pickImage({ kind: 'avatar', title: '上传头像' });
    if (!url) return;
    try {
      await api.auth.updateProfile({ avatar_url: url });
      await refreshSession();
      toast('头像已更新');
      await renderOwn(container, ctx);
    } catch (error) {
      handleError(error);
    }
  });

  root.querySelector('[data-clear-avatar]')?.addEventListener('click', async () => {
    try {
      await api.auth.updateProfile({ avatar_url: null });
      await refreshSession();
      toast('头像已清除');
      await renderOwn(container, ctx);
    } catch (error) {
      handleError(error);
    }
  });

  root.querySelector('[data-logout-all]')?.addEventListener('click', async () => {
    const confirmed = await confirmDialog({
      title: '退出全部设备',
      message: '确定要退出所有设备上的登录吗？所有刷新令牌都会被吊销。',
      confirmText: '全部退出',
      danger: true,
    });
    if (!confirmed) return;
    await endSession(true);
    toast('已退出全部设备');
    location.hash = '#/';
  });
}
