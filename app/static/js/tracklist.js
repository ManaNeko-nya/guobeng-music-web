// 列表交互：曲目行的播放/收藏/更多菜单，以及专辑卡的更多菜单。
// 各页面共用这一份实现，页面只负责把列表渲染出来。

import { api } from './api.js';
import { openComments } from './comments.js';
import { openAlbumEditor, openLyricsEditor, openReplaceAudio, openTrackEditor } from './dialogs.js';
import { canManage, isLoggedIn } from './store.js';
import { player } from './player.js';
import { openFavoritePicker } from './favorites.js';
import { confirmDialog, handleError, showMenu, toast } from './ui.js';

/**
 * 给容器里的曲目列表接上交互。
 * @param {HTMLElement} container
 * @param {{getTracks: () => Array, onChange?: (track) => void, context?: string}} options
 */
export function attachTrackList(container, options = {}) {
  const { getTracks, onChange, context = '', menuItems = null } = options;

  container.addEventListener('click', async (event) => {
    // 轨道里的歌曲卡片（trackTile）整块可点：直接播放；点卡片上的按钮走按钮动作。
    const tileBtn = event.target.closest('.track-tile [data-action]');
    const tile = event.target.closest('.track-tile[data-track-id]');
    if (tile && !tileBtn && container.contains(tile)) {
      const tid = Number(tile.dataset.trackId);
      const list = getTracks() || [];
      const idx = Math.max(0, list.findIndex((item) => item.id === tid));
      if (idx >= 0) player.play(list, idx, context);
      return;
    }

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
      // 打开歌单勾选弹窗；不再一键加入/取消收藏。
      openFavoritePicker(track, { onChange: () => { onChange?.(track); } });
      return;
    }

    if (action === 'more') {
      event.preventDefault();
      event.stopPropagation();
      if (!track) return;
      const extra = typeof menuItems === 'function' ? menuItems(track) : menuItems;
      openTrackMenu(button, track, { onChange, context, extraItems: extra || [] });
    }
  });
}

/** 单曲的更多菜单；只要出现「更多」按钮，就一定带编辑入口（有权限时可见可点）。 */
export function openTrackMenu(anchor, track, options = {}) {
  const { onChange, context = '', extraItems = [] } = options;
  const owned = canManage(track.album?.owner_id ?? track.owner_id);
  const refresh = () => onChange?.(track);

  const items = [];
  if (isLoggedIn()) {
    // 收藏入口统一打开歌单勾选弹窗；不存在"取消收藏"这种一键移除路径。
    items.push({
      label: '收藏到歌单',
      icon: 'star',
      onClick: () => openFavoritePicker(track, { onChange: () => refresh() }),
    });
  }
  items.push({
    label: '查看歌词',
    icon: 'lyrics',
    onClick: () => openLyricsEditor({ track, onDone: refresh }),
  });
  items.push({
    label: '查看评论',
    icon: 'comment',
    onClick: () => openComments(track),
  });
  if (extraItems.length) {
    items.push({ divider: true });
    items.push(...extraItems);
  }
  items.push({ divider: true });
  // 编辑入口对所有歌曲列表都常显；非所有者/管理员点开由后端拒绝并提示，不在此隐藏。
  items.push({
    label: '编辑歌曲',
    icon: 'edit',
    hint: owned ? '' : '需要是歌曲创建者或管理员',
    onClick: () => openTrackEditor({ track, onDone: refresh }),
  });
  if (owned) {
    items.push({
      label: '更换音源',
      icon: 'upload',
      onClick: () => openReplaceAudio({ track, onDone: refresh }),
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
          refresh();
        } catch (error) {
          handleError(error);
        }
      },
    });
  }

  showMenu(anchor, items);
}

/**
 * 给专辑卡片接上「更多」菜单（由 albumCard 里的 data-album-action 触发）。
 * @param {HTMLElement} container
 * @param {{getAlbums: () => Array, onChange?: (album) => void}} options
 */
export function attachAlbumList(container, options = {}) {
  const { getAlbums, onChange } = options;
  if (!container) return;

  container.addEventListener('click', (event) => {
    const button = event.target.closest('[data-album-action="more"]');
    if (!button) return;
    event.preventDefault();
    event.stopPropagation();
    const card = button.closest('[data-album-id]');
    const albumId = Number(card?.dataset.albumId || button.dataset.albumId);
    const album = (getAlbums() || []).find((item) => Number(item.id) === albumId);
    if (album) openAlbumMenu(button, album, onChange);
  });
}

/** 专辑的更多菜单：编辑专辑（所有者/管理员）+ 在管理页打开。 */
export function openAlbumMenu(anchor, album, onChange) {
  const owned = canManage(album.owner_id);
  const refresh = () => onChange?.(album);

  const items = [];
  items.push({
    label: '编辑专辑',
    icon: 'edit',
    hint: owned ? '' : '需要是专辑创建者或管理员',
    onClick: () => openAlbumEditor({ album, onDone: refresh }),
  });
  items.push({
    label: '在管理页打开',
    icon: 'upload',
    onClick: () => { location.hash = '#/manage/album/' + album.id; },
  });
  showMenu(anchor, items);
}
