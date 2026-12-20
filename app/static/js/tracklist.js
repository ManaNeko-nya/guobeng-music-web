// 曲目列表交互：播放、收藏、更多菜单。
// 各页面共用这一份实现，页面只负责把列表渲染出来。

import { api } from './api.js';
import { openComments } from './comments.js';
import { canManage, isLoggedIn, state } from './store.js';
import { player, toggleFavorite } from './player.js';
import { confirmDialog, handleError, showMenu, toast } from './ui.js';
import { openLyricsEditor, openReplaceAudio, openTrackEditor } from './dialogs.js';

/**
 * 给容器里的曲目列表接上交互。
 * @param {HTMLElement} container
 * @param {{getTracks: () => Array, onChange?: (track) => void, context?: string}} options
 */
export function attachTrackList(container, options = {}) {
  const { getTracks, onChange, context = '' } = options;

  container.addEventListener('click', async (event) => {
    const button = event.target.closest('[data-action]');
    if (!button) return;
    const row = button.closest('[data-track-id]');
    if (!row) return;

    const trackId = Number(row.dataset.trackId);
    const action = button.dataset.action;
    const tracks = getTracks() || [];
    const track = tracks.find((item) => item.id === trackId);

    if (action === 'play') {
      event.preventDefault();
      event.stopPropagation();
      if (!track) return;
      const index = Math.max(0, tracks.findIndex((item) => item.id === trackId));
      player.play(tracks, index, context);
      return;
    }

    if (action === 'favorite') {
      event.preventDefault();
      event.stopPropagation();
      if (!track) return;
      const changed = await toggleFavorite(trackId);
      if (changed) {
        button.classList.toggle('is-active', state.favoriteIds.has(trackId));
        onChange?.(track);
      }
      return;
    }

    if (action === 'more') {
      event.preventDefault();
      event.stopPropagation();
      if (!track) return;
      openTrackMenu(button, track, { onChange, context });
    }
  });
}

/** 单曲的更多菜单；权限不同显示不同项。 */
export function openTrackMenu(anchor, track, options = {}) {
  const { onChange, context = '' } = options;
  const owned = canManage(track.album?.owner_id ?? track.owner_id);

  const items = [];
  if (isLoggedIn()) {
    items.push({
      label: state.favoriteIds.has(track.id) ? '取消收藏' : '加入收藏',
      icon: 'heart',
      onClick: async () => {
        await toggleFavorite(track.id);
        onChange?.(track);
      },
    });
  }
  items.push({
    label: '查看歌词',
    icon: 'lyrics',
    onClick: () => openLyricsEditor({ track, onDone: () => onChange?.(track) }),
  });
  items.push({
    label: '查看评论',
    icon: 'comment',
    onClick: () => openComments(track),
  });
  if (owned) {
    items.push({ divider: true });
    items.push({
      label: '编辑歌曲',
      icon: 'edit',
      onClick: () => openTrackEditor({ track, onDone: () => onChange?.(track) }),
    });
    items.push({
      label: '更换音源',
      icon: 'upload',
      onClick: () => openReplaceAudio({ track, onDone: () => onChange?.(track) }),
    });
    items.push({
      label: '删除歌曲',
      icon: 'trash',
      danger: true,
      onClick: async () => {
        const confirmed = await confirmDialog({
          title: '删除歌曲',
          message: '确定要删除「' + (track.title || '这首歌') + '」吗？评论、收藏与播放历史会一并删除。',
          confirmText: '删除',
          danger: true,
        });
        if (!confirmed) return;
        try {
          await api.tracks.remove(track.id);
          toast('歌曲已删除');
          onChange?.(track);
        } catch (error) {
          handleError(error);
        }
      },
    });
  }

  showMenu(anchor, items);
}
