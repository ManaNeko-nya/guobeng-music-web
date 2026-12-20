// 登录与注册。

import { api } from '../api.js';
import { esc } from '../dom.js';
import { applyLoginResult, refreshSession } from '../session.js';
import {
  clearFormError,
  handleError,
  setFormError,
  toast,
} from '../ui.js';

/** 登录 / 注册页：ctx.params.mode 决定显示哪一个。 */
export async function authView(container, ctx) {
  const mode = ctx.params.mode === 'register' ? 'register' : 'login';
  const root = document.createElement('div');

  root.innerHTML =
    '<div class="auth-wrap"><div class="auth-card">' +
      '<div class="auth-title">' + (mode === 'register' ? '注册' : '登录') + '</div>' +
      '<div class="auth-sub">' +
        (mode === 'register'
          ? '创建一个账号，开始收藏歌曲和听歌'
          : '登录后可以收藏歌曲、同步播放历史') +
      '</div>' +
      '<form data-form="auth">' +
        '<div class="form-error"></div>' +
        (mode === 'register' ? registerFields() : loginFields()) +
        '<button class="btn btn-primary btn-block" type="submit">' +
          (mode === 'register' ? '注册' : '登录') +
        '</button>' +
      '</form>' +
      '<div class="auth-foot">' +
        (mode === 'register'
          ? '已有账号？<a href="#/login">登录</a>'
          : '还没有账号？<a href="#/register">注册</a>') +
      '</div>' +
    '</div></div>';

  container.replaceChildren(root);

  const form = root.querySelector('[data-form="auth"]');
  form?.addEventListener('submit', async (event) => {
    event.preventDefault();
    clearFormError(form);

    const account = form.querySelector('[name="account"]')?.value.trim() || '';
    const username = form.querySelector('[name="username"]')?.value.trim() || '';
    const password = form.querySelector('[name="password"]').value;
    const confirmPassword = form.querySelector('[name="confirm_password"]')?.value ?? '';

    if (mode === 'login') {
      if (!account || !password) {
        setFormError(form, '请填写账号与密码');
        return;
      }
    } else {
      if (!username || !password) {
        setFormError(form, '请填写用户名与密码');
        return;
      }
      if (password !== confirmPassword) {
        setFormError(form, '两次输入的密码不一致');
        return;
      }
    }

    const button = form.querySelector('button[type="submit"]');
    button.disabled = true;
    try {
      const result = mode === 'login'
        ? await api.auth.login(account, password)
        : await api.auth.register({
            username,
            password,
            nickname: form.querySelector('[name="nickname"]').value.trim(),
          });
      // 令牌落在浏览器（localStorage），随后用新令牌刷新启动信息。
      applyLoginResult(result);
      await refreshSession();
      toast(mode === 'login' ? '登录成功' : '注册成功');
      location.hash = '#/';
    } catch (error) {
      // 错误显示在表单顶部，不再重复弹提示条。
      setFormError(form, handleError(error, { silent: true }));
    } finally {
      button.disabled = false;
    }
  });
}

function loginFields() {
  return (
    '<div class="field">' +
      '<label class="label" for="auth-account">账号</label>' +
      '<input class="input" id="auth-account" name="account" autocomplete="username" placeholder="用户名">' +
    '</div>' +
    '<div class="field">' +
      '<label class="label" for="auth-password">密码</label>' +
      '<input class="input" id="auth-password" name="password" type="password" autocomplete="current-password">' +
    '</div>'
  );
}

function registerFields() {
  return (
    '<div class="field">' +
      '<label class="label" for="auth-username">用户名</label>' +
      '<input class="input" id="auth-username" name="username" autocomplete="username" ' +
        'placeholder="3–32 位字母、数字或 _ . -">' +
    '</div>' +
    '<div class="field">' +
      '<label class="label" for="auth-nickname">昵称（可选）</label>' +
      '<input class="input" id="auth-nickname" name="nickname" placeholder="怎么称呼你">' +
    '</div>' +
    '<div class="field">' +
      '<label class="label" for="auth-password">密码</label>' +
      '<input class="input" id="auth-password" name="password" type="password" autocomplete="new-password">' +
    '</div>' +
    '<div class="field">' +
      '<label class="label" for="auth-password2">确认密码</label>' +
      '<input class="input" id="auth-password2" name="confirm_password" type="password" autocomplete="new-password">' +
    '</div>'
  );
}
