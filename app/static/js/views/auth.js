// 登录与注册。

import { api } from '../api.js';
import { navigate } from '../app.js';
import { esc } from '../dom.js';
import { applyLoginSession, refreshSession } from '../session.js';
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
        '<div class="hint"></div>' +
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
  const hint = root.querySelector('.hint');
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
    const label = button.textContent;
    button.disabled = true;
    button.textContent = mode === 'login' ? '登录中…' : '注册中…';
    // 后端验密码偶尔要几十秒，超过 3 秒就说明一下，
    // 免得以为界面卡死去刷新（刷新会丢掉这次登录）。
    const hintTimer = setTimeout(() => {
      if (hint) {
        hint.textContent = '后端正在校验密码，可能需要十几秒，请耐心等待（此时刷新页面会丢失本次登录）';
      }
    }, 3000);
    try {
      const result = mode === 'login'
        ? await api.auth.login(account, password)
        : await api.auth.register({
            username,
            password,
            nickname: form.querySelector('[name="nickname"]').value.trim(),
          });
      // 登录响应已带 user + csrf：先落会话并立刻回主页，bootstrap 放后台刷新。
      applyLoginSession(result);
      toast(mode === 'login' ? '登录成功' : '注册成功');
      // 用路由自己的 navigate：hash 没变时它会直接重新渲染，
      // 不会出现"登录成功却还停在登录页"的情况。
      navigate('/');
      refreshSession().catch((error) => console.warn('后台刷新启动信息失败', error));
    } catch (error) {
      // 错误显示在表单顶部，不再重复弹提示条。
      const message = handleError(error, { silent: true });
      setFormError(
        form,
        error?.status === 503
          ? message + '；如果这次登录已在后端完成，刷新页面就能看到登录状态'
          : message,
      );
    } finally {
      clearTimeout(hintTimer);
      if (hint) hint.textContent = '';
      button.textContent = label;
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
