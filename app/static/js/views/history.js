// 播放历史：听过的歌、播放进度与清理。

import { api } from '../api.js';
import {
  coverHtml,
  emptyState,
  errorState,
  listRow,
} from '../components.js';
import { esc } from '../dom.js';
import { icon } from '../icons.js';
import { artistNames, formatDuration } from '../format.js';
import { isLoggedIn } from '../store.js';
import { player } from '../player.js';
import { openTrackMenu } from '../tracklist.js';
import { confirmDialog, handleError, toast } from '../ui.js';

const PAGE_SIZE = 20;

/** 播放历史页：未登录先引导登录。 */
export async function historyView(container, ctx) {
  if (!isLoggedIn()) {
    container.innerHTML = '<div class="page">' +
      emptyState('lock', '请先登录', '登录后可以查看播放历史',
        '<a class="btn btn-primary" href="#/login">去登录</a>') +
      '</div>';
    return;
  }

  const view = { page: 1 };
  await render(container, ctx, view);
}

async function render(container, ctx, view) {
  const root = document.createElement('div');
  root.className = 'page';

  let result = null;
  try {
    result = await api.history.list({ page: view.page, page_size: PAGE_SIZE });
  } catch (error) {
    handleError(error);
    root.innerHTML = errorState('播放历史加载失败');
    container.replaceChildren(root);
    root.querySelector('[data-retry]')?.addEventListener('click', () => render(container, ctx, view));
    return;
  }

  const items = result.items || [];

  root.innerHTML =
    '<div class="page-head">' +
      '<div><h1 class="page-title">播放历史</h1>' +
      '<div class="page-sub">共 ' + result.total + ' 条记录</div></div>' +
      '<div class="page-head-actions">' +
        '<button class="btn btn-sm btn-ghost" type="button" data-clear>清空全部</button>' +
      '</div>' +
    '</div>' +
    '<div class="panel"><div class="panel-body tight" id="history-rows">' +
      (items.length
        ? items.map((item) => historyRow(item)).join('')
        : emptyState('clock', '还没有播放记录', '听过的歌会出现在这里')) +
    '</div></div>' +
    pagerHtml(result.page, result.total_pages);

  container.replaceChildren(root);

  const rowsEl = root.querySelector('#history-rows');
  rowsEl?.addEventListener('click', async (event) => {
    const button = event.target.closest('[data-action]');
    if (!button) return;
    const item = items.find((entry) => Number(entry.id) === Number(button.dataset.historyId));
    if (!item) return;

    if (button.dataset.action === 'resume') {
      const track = item.track;
      if (!track) return;
      player.play([track], 0, '播放历史');
      return;
    }

    if (button.dataset.action === 'remove') {
      try {
        await api.history.remove(item.id);
        toast('已删除这条记录');
        await render(container, ctx, view);
      } catch (error) {
        handleError(error);
      }
      return;
    }

    if (button.dataset.action === 'track-more' && item.track) {
      openTrackMenu(button, item.track, {
        context: '播放历史',
        onChange: () => render(container, ctx, view),
      });
    }
  });

  root.querySelector('[data-clear]')?.addEventListener('click', async () => {
    const confirmed = await confirmDialog({
      title: '清空播放历史',
      message: '确定要清空全部播放历史吗？此操作不可撤销。',
      confirmText: '清空',
      danger: true,
    });
    if (!confirmed) return;
    try {
      await api.history.clear();
      toast('播放历史已清空');
      await render(container, ctx, view);
    } catch (error) {
      handleError(error);
    }
  });

  root.querySelectorAll('[data-page]').forEach((button) => {
    button.addEventListener('click', () => {
      const next = Number(button.dataset.page);
      if (!Number.isFinite(next) || next < 1) return;
      view.page = next;
      render(container, ctx, view);
    });
  });
}

/** 一条历史记录：封面、标题、进度与操作。 */
function historyRow(item) {
  const track = item.track || {};
  const progress = Number(item.progress_sec || 0);
  const duration = Number(item.duration_sec || track.duration_sec || 0);
  const percent = duration > 0
    ? Math.min(100, Math.max(0, Math.round((progress / duration) * 100)))
    : 0;

  const sub = esc(artistNames(track)) +
    (track.album?.title ? ' · ' + esc(track.album.title) : '') +
    ' · ' + esc(formatDuration(progress) + ' / ' + formatDuration(duration)) +
    '<div class="progress"><div class="progress-bar" style="width:' + percent + '%"></div></div>';

  return listRow({
    cover: coverHtml(track.album?.cover_url, track.title, { size: 'cover-sm' }),
    title: esc(track.title),
    sub,
    actions:
      (item.completed ? '<span class="badge badge-ok">已听完</span>' : '') +
      '<button class="btn btn-sm" type="button" data-action="resume" data-history-id="' +
        item.id + '">继续播放</button>' +
      '<button class="icon-btn sm" type="button" data-action="track-more" data-history-id="' +
        item.id + '" title="更多" aria-label="更多">' + icon('more') + '</button>' +
      '<button class="btn btn-sm btn-ghost" type="button" data-action="remove" data-history-id="' +
        item.id + '">删除</button>',
  });
}

/** 分页条：只有一页时不显示。 */
function pagerHtml(page, totalPages) {
  if (!totalPages || totalPages <= 1) return '';
  const prev = '<button class="btn btn-sm btn-ghost" type="button" data-page="' + (page - 1) + '"' +
    (page > 1 ? '' : ' disabled') + '>上一页</button>';
  const next = '<button class="btn btn-sm btn-ghost" type="button" data-page="' + (page + 1) + '"' +
    (page < totalPages ? '' : ' disabled') + '>下一页</button>';
  return '<div class="center"><div class="inline">' + prev +
    '<span class="faint">第 ' + page + ' / ' + totalPages + ' 页</span>' + next +
    '</div></div>';
}
