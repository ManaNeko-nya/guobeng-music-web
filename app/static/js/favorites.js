// 收藏：歌单（收藏列表）勾选弹窗。
// 一首歌可以同时放进多个歌单；勾选/取消勾选都在本地生效，
// 点「应用」才提交——多一层确认，防止点一下误取消收藏。
// 取消收藏只有两条路径（都带二级操作）：
//   ① 迷你播放条收藏按钮（或曲目收藏入口）弹出的本弹窗里取消勾选后点「应用」；
//   ② 歌单页曲目「更多」菜单里的「从歌单移除」。

import { api } from './api.js';
import { esc } from './dom.js';
import { icon } from './icons.js';
import { emit, isLoggedIn } from './store.js';
import { handleError, openModal, promptDialog, toast } from './ui.js';

/** 读取某首歌当前所属的歌单 id 列表与是否已收藏（复用 check-batch）。 */
export async function favoriteStateOf(trackId) {
  const items = await api.favorites.checkBatch([Number(trackId)]);
  const hit = (items || []).find((item) => Number(item.track_id) === Number(trackId));
  return {
    favorited: Boolean(hit?.favorited),
    listIds: (hit?.list_ids || []).map(Number),
  };
}

/**
 * 打开「收藏到歌单」弹窗：列出当前账号的全部歌单，已加入的显示为勾选态。
 * 勾选/取消都只改本地状态，点「应用」才真正提交；全部取消勾选 = 取消收藏。
 * @param {object} track 歌曲对象（至少含 id、title）
 * @param {{onChange?: (result) => void}} options
 */
export async function openFavoritePicker(track, options = {}) {
  if (!isLoggedIn()) {
    toast('请先登录', 'warn');
    return;
  }
  if (!track?.id) return;
  const trackId = Number(track.id);

  let lists = [];
  let selected = new Set();
  let original = new Set();
  let favorited = false;
  let busy = false;

  const content = document.createElement('div');
  content.innerHTML = '<div class="favorite-picker" data-picker>' +
    '<div class="comments-state" data-picker-state>加载中…</div>' +
  '</div>';

  const foot = document.createElement('div');
  foot.className = 'favorite-picker-foot';
  foot.innerHTML =
    '<button class="btn btn-ghost" type="button" data-new-list>' + icon('plus') + '新建歌单</button>' +
    '<button class="btn" type="button" data-cancel>取消</button>' +
    '<button class="btn btn-primary" type="button" data-apply disabled>应用</button>';

  const modal = openModal({
    title: '添加到歌单',
    subtitle: '《' + (track.title || '这首歌') + '》',
    content,
    footer: foot,
    size: 'narrow',
  });

  const box = content.querySelector('[data-picker]');
  const stateEl = content.querySelector('[data-picker-state]');
  const applyBtn = foot.querySelector('[data-apply]');

  const sameSet = (a, b) => a.size === b.size && [...a].every((value) => b.has(value));

  function syncApply() {
    applyBtn.disabled = busy || sameSet(selected, original);
  }

  function render() {
    if (!lists.length) {
      stateEl.innerHTML = '还没有歌单，先点下方「新建歌单」创建一个。';
      stateEl.hidden = false;
    } else {
      stateEl.hidden = true;
      box.querySelector('.favorite-list-rows')?.remove();
      const rows = document.createElement('div');
      rows.className = 'favorite-list-rows';
      rows.innerHTML = lists.map((list) => {
        const checked = selected.has(Number(list.id));
        return '<button class="favorite-list-row' + (checked ? ' is-checked' : '') + '" type="button" ' +
          'role="checkbox" aria-checked="' + checked + '" data-list-id="' + list.id + '">' +
          '<span class="favorite-check">' + (checked ? icon('check') : '') + '</span>' +
          '<span class="favorite-list-name">' + esc(list.name) + '</span>' +
          '<span class="favorite-list-count">' + (list.count ?? 0) + ' 首</span>' +
        '</button>';
      }).join('');
      box.append(rows);
    }
    syncApply();
  }

  async function load(keepSelection = false) {
    try {
      const [listResp, checkResp] = await Promise.all([
        api.favorites.lists(),
        keepSelection ? Promise.resolve(null) : favoriteStateOf(trackId),
      ]);
      lists = (listResp || []).map((item) => ({ ...item, id: Number(item.id), count: Number(item.count || 0) }));
      if (!keepSelection && checkResp) {
        selected = new Set(checkResp.listIds);
        original = new Set(checkResp.listIds);
        favorited = checkResp.favorited;
      }
      render();
    } catch (error) {
      stateEl.textContent = handleError(error, { silent: true });
      stateEl.hidden = false;
    }
  }

  // 只改本地勾选状态，不请求后端。
  function toggle(listId) {
    if (busy) return;
    const id = Number(listId);
    const next = new Set(selected);
    if (next.has(id)) next.delete(id);
    else next.add(id);
    selected = next;
    // 只重绘勾选态，不重建整份列表，保持焦点不跳。
    box.querySelectorAll('[data-list-id]').forEach((row) => {
      const checked = selected.has(Number(row.dataset.listId));
      row.classList.toggle('is-checked', checked);
      row.setAttribute('aria-checked', String(checked));
      const check = row.querySelector('.favorite-check');
      if (check) check.innerHTML = checked ? icon('check') : '';
    });
    syncApply();
  }

  async function apply() {
    if (busy || sameSet(selected, original)) return;
    busy = true;
    syncApply();
    const nextIds = [...selected];
    try {
      if (!favorited) {
        await api.favorites.add({ track_id: trackId, list_ids: nextIds });
      } else if (nextIds.length) {
        // PATCH 是整体替换语义，直接传当前全部勾选。
        await api.favorites.update(trackId, { list_ids: nextIds });
      } else {
        // 全部取消勾选 = 取消收藏。
        await api.favorites.remove(trackId);
      }
      favorited = nextIds.length > 0;
      original = new Set(selected);
      render();
      toast(favorited ? '已保存' : '已取消收藏');
      emit('favorites:changed');
      options.onChange?.({ track, listIds: nextIds, favorited });
      modal.close();
    } catch (error) {
      handleError(error);
    } finally {
      busy = false;
      syncApply();
    }
  }

  box.addEventListener('click', (event) => {
    const row = event.target.closest('[data-list-id]');
    if (row) toggle(row.dataset.listId);
  });

  foot.querySelector('[data-cancel]')?.addEventListener('click', () => modal.close());
  applyBtn.addEventListener('click', apply);

  foot.querySelector('[data-new-list]')?.addEventListener('click', async () => {
    const text = await promptDialog({ title: '新建歌单', label: '歌单名称' });
    if (!text || !text.trim()) return;
    try {
      await api.favorites.createList(text.trim());
      toast('已创建歌单');
      // 新建后只刷新歌单列表，保留弹窗里尚未应用的勾选。
      await load(true);
    } catch (error) {
      handleError(error);
    }
  });

  await load();
  return modal;
}
