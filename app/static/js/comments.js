// 评论区：全屏播放页与曲目「更多」菜单共用的评论弹窗。
// 支持浏览、加载更多、发表评论以及删除自己（按昵称/用户名匹配）的评论。

import { api } from './api.js';
import { avatarHtml } from './components.js';
import { esc } from './dom.js';
import { formatDate } from './format.js';
import { isLoggedIn, state } from './store.js';
import { confirmDialog, handleError, openModal, toast } from './ui.js';

const PAGE_SIZE = 20;

function canDelete(comment) {
  const me = state.me;
  if (!me || !comment) return false;
  // 管理员可删除任意评论；作者按 author_id 判断，旧数据回退到昵称匹配。
  if (me.role === 'admin' || me.role === 'root') return true;
  if (comment.author_id && me.id) return String(comment.author_id) === String(me.id);
  const name = comment.author || '';
  return Boolean(name) && (name === me.nickname || name === me.username);
}

function replyHtml(reply) {
  return '<div class="comment-reply">' +
    '<span class="comment-reply-author">' + esc(reply.author || '听众') + '</span>' +
    esc(reply.content || '') +
    '</div>';
}

function commentHtml(comment) {
  const author = comment.author || '听众';
  const avatar = avatarHtml({ nickname: author, avatar_url: comment.author_avatar || '' }, 'sm');
  const replies = (comment.replies || []).map(replyHtml).join('');
  const del = canDelete(comment)
    ? '<button class="link-btn comment-delete" type="button" data-delete-comment="' + comment.id + '">删除</button>'
    : '';
  return '<article class="comment-item">' +
    avatar +
    '<div class="comment-main">' +
      '<div class="comment-meta">' +
        '<span class="comment-author">' + esc(author) + '</span>' +
        '<span class="comment-time">' + esc(formatDate(comment.created_at)) + '</span>' +
        del +
      '</div>' +
      '<div class="comment-content">' + esc(comment.content || '') + '</div>' +
      (replies ? '<div class="comment-replies">' + replies + '</div>' : '') +
    '</div>' +
  '</article>';
}

export function openComments(track) {
  if (!track) return null;
  const content =
    '<div class="comments">' +
      '<div class="comments-list" data-comment-list>' +
        '<div class="comments-state">加载中…</div>' +
      '</div>' +
      '<button class="btn btn-sm btn-ghost comments-more" type="button" data-comment-more hidden>查看更多评论</button>' +
    '</div>';
  const footer = isLoggedIn()
    ? '<form class="comment-form" data-comment-form>' +
        '<textarea class="textarea comment-input" data-comment-input rows="2" maxlength="1000" placeholder="说点什么…"></textarea>' +
        '<button class="btn btn-primary" type="submit">发表</button>' +
      '</form>'
    : '<div class="hint comment-login-hint">登录后可以发表评论</div>';

  const modal = openModal({
    title: '评论',
    subtitle: '《' + track.title + '》',
    content,
    footer,
    size: 'wide',
  });
  const listEl = modal.body.querySelector('[data-comment-list]');
  const moreBtn = modal.body.querySelector('[data-comment-more]');
  let page = 1;
  let total = 0;
  let loading = false;

  async function load(reset) {
    if (loading) return;
    loading = true;
    if (reset) {
      page = 1;
      listEl.innerHTML = '<div class="comments-state">加载中…</div>';
      moreBtn.hidden = true;
    }
    try {
      const data = await api.comments.list(track.id, { page, page_size: PAGE_SIZE });
      const items = data?.items || [];
      total = Number(data?.total || 0);
      const html = items.map(commentHtml).join('');
      if (reset) {
        listEl.innerHTML = html || '<div class="comments-state">还没有评论，来说两句吧</div>';
      } else if (html) {
        listEl.insertAdjacentHTML('beforeend', html);
      }
      const shown = listEl.querySelectorAll('.comment-item').length;
      moreBtn.hidden = shown >= total;
    } catch (error) {
      if (reset) {
        listEl.innerHTML = '<div class="comments-state">评论加载失败</div>';
      }
      handleError(error);
    } finally {
      loading = false;
    }
  }

  moreBtn.addEventListener('click', () => {
    page += 1;
    load(false);
  });

  listEl.addEventListener('click', async (event) => {
    const button = event.target.closest('[data-delete-comment]');
    if (!button) return;
    const yes = await confirmDialog({
      title: '删除评论',
      message: '确定删除这条评论吗？',
      confirmText: '删除',
      danger: true,
    });
    if (!yes) return;
    try {
      await api.comments.remove(Number(button.dataset.deleteComment));
      toast('评论已删除');
      await load(true);
    } catch (error) {
      handleError(error);
    }
  });

  const form = modal.foot.querySelector('[data-comment-form]');
  if (form) {
    form.addEventListener('submit', async (event) => {
      event.preventDefault();
      const input = form.querySelector('[data-comment-input]');
      const text = input.value.trim();
      if (!text) {
        toast('说点什么再发送吧', 'warn');
        input.focus();
        return;
      }
      const button = form.querySelector('button[type="submit"]');
      button.disabled = true;
      try {
        await api.comments.create(track.id, { content: text });
        input.value = '';
        toast('评论已发表');
        await load(true);
      } catch (error) {
        handleError(error);
      } finally {
        button.disabled = false;
      }
    });
  }

  load(true);
  return modal;
}
