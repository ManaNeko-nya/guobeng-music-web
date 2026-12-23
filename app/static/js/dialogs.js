// 业务弹窗：艺人选择、专辑/歌曲编辑、上传、歌词。
// 所有弹窗只在这里实现，页面通过调用这些函数复用，不重复写表单。

import { api } from './api.js';
import { esc } from './dom.js';
import { icon } from './icons.js';
import { ALBUM_TYPES, formatDuration } from './format.js';
import { coverHtml } from './components.js';
import { clearFormError, confirmDialog, handleError, openModal, setFormError, toast } from './ui.js';

/* ------------------------------ 艺人选择 ------------------------------ */

/**
 * 打开艺人选择弹窗。
 * @returns Promise<Array<{id:number,name:string}>> 选中的艺人；取消返回 null
 */
export function pickArtists(options = {}) {
  const { selected = [], title = '选择艺人', single = false } = options;

  return new Promise((resolve) => {
    let done = false;
    const chosen = new Map();
    for (const item of selected) {
      if (item?.id) chosen.set(Number(item.id), item);
    }

    const content = document.createElement('div');
    content.innerHTML =
      '<div class="field"><label class="label">搜索艺人</label>' +
      '<input class="input" data-search placeholder="输入艺人名称"></div>' +
      '<div data-chosen class="hero-tags u-mb-3"></div>' +
      '<div class="panel"><div class="panel-body tight" data-results></div></div>';

    const foot = document.createElement('div');
    foot.className = 'inline';
    foot.style.gap = '9px';
    foot.innerHTML =
      '<button class="btn" data-cancel type="button">取消</button>' +
      '<button class="btn btn-primary" data-ok type="button">确定</button>';

    const modal = openModal({
      title,
      content,
      footer: foot,
      onClose: () => { if (!done) resolve(null); },
    });

    const resultsEl = content.querySelector('[data-results]');
    const chosenEl = content.querySelector('[data-chosen]');
    const searchEl = content.querySelector('[data-search]');

    const renderChosen = () => {
      chosenEl.innerHTML = [...chosen.values()].map((item) =>
        '<span class="chip is-active" data-chip="' + item.id + '">' + esc(item.name) +
        ' <span class=\"u-cursor" data-remove="' + item.id + '">×</span></span>'
      ).join('');
    };

    const load = async () => {
      resultsEl.innerHTML = '<div class="empty"><span class="spinner"></span></div>';
      try {
        const data = await api.artists.list({ q: searchEl.value.trim(), page_size: 20 });
        const items = data.items || [];
        resultsEl.innerHTML = items.length
          ? items.map((artist) =>
              '<button class="list-row u-w-full" type="button" data-artist="' + artist.id + '">' +
              coverHtml(artist.cover_url, artist.name, { round: true, size: 'cover-sm' }) +
              '<div class="grow"><div class="list-row-title">' + esc(artist.name) + '</div>' +
              '<div class="list-row-sub">' + artist.album_count + ' 张专辑 · ' + artist.track_count + ' 首</div></div>' +
              '</button>').join('')
          : '<div class="empty"><div class="empty-text">没有匹配的艺人</div></div>';
      } catch (error) {
        resultsEl.innerHTML = '<div class="empty"><div class="empty-text">' + esc(error.message) + '</div></div>';
      }
    };

    let timer = 0;
    searchEl.addEventListener('input', () => {
      clearTimeout(timer);
      timer = setTimeout(load, 260);
    });

    resultsEl.addEventListener('click', (event) => {
      const button = event.target.closest('[data-artist]');
      if (!button) return;
      const id = Number(button.dataset.artist);
      if (chosen.has(id)) {
        chosen.delete(id);
      } else {
        if (single) chosen.clear();
        const name = button.querySelector('.list-row-title')?.textContent || '';
        chosen.set(id, { id, name });
      }
      renderChosen();
    });

    chosenEl.addEventListener('click', (event) => {
      const remove = event.target.closest('[data-remove]');
      if (!remove) return;
      chosen.delete(Number(remove.dataset.remove));
      renderChosen();
    });

    foot.querySelector('[data-cancel]').addEventListener('click', () => {
      done = true;
      modal.close();
      resolve(null);
    });
    foot.querySelector('[data-ok]').addEventListener('click', () => {
      if (!chosen.size) {
        toast('请至少选择一位', 'warn');
        return;
      }
      done = true;
      modal.close();
      resolve([...chosen.values()]);
    });

    renderChosen();
    load();
  });
}

/* ------------------------------ 专辑选择 ------------------------------ */

export function pickAlbum(options = {}) {
  const { selected = [], title = '选择专辑' } = options;

  return new Promise((resolve) => {
    let done = false;
    let picked = selected?.id ? { id: selected.id, title: selected.title } : null;

    const content = document.createElement('div');
    content.innerHTML =
      '<div class="field"><label class="label">搜索专辑</label>' +
      '<input class="input" data-search placeholder="输入专辑名称"></div>' +
      '<div class="panel"><div class="panel-body tight" data-results></div></div>';

    const foot = document.createElement('div');
    foot.className = 'inline';
    foot.style.gap = '9px';
    foot.innerHTML =
      '<button class="btn" data-cancel type="button">取消</button>' +
      '<button class="btn btn-primary" data-ok type="button">确定</button>';

    const modal = openModal({
      title,
      content,
      footer: foot,
      onClose: () => { if (!done) resolve(null); },
    });

    const resultsEl = content.querySelector('[data-results]');
    const searchEl = content.querySelector('[data-search]');

    const load = async () => {
      resultsEl.innerHTML = '<div class="empty"><span class="spinner"></span></div>';
      try {
        const data = await api.albums.list({ q: searchEl.value.trim(), page_size: 20 });
        const items = data.items || [];
        resultsEl.innerHTML = items.length
          ? items.map((album) =>
              '<button class="list-row u-w-full" type="button" data-album="' + album.id + '">' +
              coverHtml(album.cover_url, album.title, { size: 'cover-sm' }) +
              '<div class="grow"><div class="list-row-title">' + esc(album.title) + '</div>' +
              '<div class="list-row-sub">' + esc((album.artists || []).map((a) => a.name).join(' / ')) + '</div></div>' +
              '</button>').join('')
          : '<div class="empty"><div class="empty-text">没有匹配的专辑</div></div>';
      } catch (error) {
        resultsEl.innerHTML = '<div class="empty"><div class="empty-text">' + esc(error.message) + '</div></div>';
      }
    };

    let timer = 0;
    searchEl.addEventListener('input', () => {
      clearTimeout(timer);
      timer = setTimeout(load, 260);
    });

    resultsEl.addEventListener('click', (event) => {
      const button = event.target.closest('[data-album]');
      if (!button) return;
      picked = {
        id: Number(button.dataset.album),
        title: button.querySelector('.list-row-title')?.textContent || '',
      };
      resultsEl.querySelectorAll('[data-album]').forEach((node) => {
        node.classList.remove('is-picked');
      });
      button.classList.add('is-picked');
    });

    foot.querySelector('[data-cancel]').addEventListener('click', () => {
      done = true;
      modal.close();
      resolve(null);
    });
    foot.querySelector('[data-ok]').addEventListener('click', () => {
      if (!picked) {
        toast('请选择一个专辑', 'warn');
        return;
      }
      done = true;
      modal.close();
      resolve(picked);
    });

    load();
  });
}

/* ------------------------------ 图片上传 ------------------------------ */

/** 选择并上传图片，返回后端给出的媒体地址。 */
export function pickImage(options = {}) {
  const { kind = 'cover', title = '上传图片' } = options;

  return new Promise((resolve) => {
    let done = false;
    const content = document.createElement('div');
    content.innerHTML =
      '<div class="field"><label class="label">选择图片（jpg / png / webp / gif / bmp，不超过 10MB）</label>' +
      '<input class="input" type="file" accept="image/*" data-file></div>' +
      '<div class="progress" data-progress hidden><div class="progress-bar" data-bar></div></div>' +
      '<div class="hint" data-hint></div>';

    const foot = document.createElement('div');
    foot.className = 'inline';
    foot.style.gap = '9px';
    foot.innerHTML =
      '<button class="btn" data-cancel type="button">取消</button>' +
      '<button class="btn btn-primary" data-ok type="button" disabled>上传</button>';

    const modal = openModal({
      title,
      content,
      footer: foot,
      size: 'narrow',
      onClose: () => { if (!done) resolve(null); },
    });

    const fileEl = content.querySelector('[data-file]');
    const progress = content.querySelector('[data-progress]');
    const bar = content.querySelector('[data-bar]');
    const hint = content.querySelector('[data-hint]');
    const okBtn = foot.querySelector('[data-ok]');

    fileEl.addEventListener('change', () => {
      const file = fileEl.files?.[0];
      okBtn.disabled = !file;
      hint.textContent = file ? file.name + ' · ' + Math.round(file.size / 1024) + ' KB' : '';
    });

    foot.querySelector('[data-cancel]').addEventListener('click', () => {
      done = true;
      modal.close();
      resolve(null);
    });
    okBtn.addEventListener('click', async () => {
      const file = fileEl.files?.[0];
      if (!file) return;
      okBtn.disabled = true;
      progress.hidden = false;
      try {
        const data = await api.uploads.image(kind, file, (ratio) => {
          bar.style.width = Math.round(ratio * 100) + '%';
        });
        done = true;
        modal.close();
        resolve(data?.url || null);
      } catch (error) {
        okBtn.disabled = false;
        handleError(error);
      }
    });
  });
}

/* ------------------------------ 专辑编辑 ------------------------------ */

export function openAlbumEditor(options = {}) {
  const { album = null, onDone } = options;
  const isEdit = Boolean(album?.id);
  let artists = (album?.artists || []).slice();

  const content = document.createElement('div');
  content.innerHTML =
    '<div class="field"><label class="label">专辑名称</label>' +
    '<input class="input" data-title value="' + esc(album?.title || '') + '" placeholder="例如：潮汐来信"></div>' +
    '<div class="field"><label class="label">艺人</label>' +
    '<button class="btn btn-ghost btn-block" type="button" data-artists>选择艺人</button>' +
    '<div class="hero-tags u-mt-2" data-artist-list></div></div>' +
    '<div class="grid-2 u-grid-2">' +
      '<div class="field"><label class="label">类型</label><select class="select" data-type>' +
      ALBUM_TYPES.map((item) =>
        '<option value="' + item.value + '"' +
        ((album?.album_type || 'album') === item.value ? ' selected' : '') + '>' + item.label + '</option>'
      ).join('') + '</select></div>' +
      '<div class="field"><label class="label">发行日期</label>' +
      '<input class="input" type="date" data-date value="' + esc(album?.release_date || '') + '"></div>' +
    '</div>' +
    '<div class="field"><label class="label">评分（0-10）</label>' +
    '<input class="input" type="number" min="0" max="10" step="0.1" data-score value="' +
    esc(album?.score ?? '') + '"></div>' +
    '<div class="field"><label class="label">标签（逗号分隔，最多 20 个）</label>' +
    '<input class="input" data-tags value="' + esc((album?.tags || []).join('，')) + '" placeholder="流行，独立"></div>' +
    '<div class="field"><label class="label">简介</label>' +
    '<textarea class="textarea u-min-h-80" data-desc placeholder="可选">' +
    esc(album?.description || '') + '</textarea></div>' +
    '<div class="field"><label class="label">封面</label>' +
    '<div class="inline" data-cover-row>' +
    '<div class=\"u-w-64" data-cover-preview>' + coverHtml(album?.cover_url, album?.title || '封面', { size: 'cover-md' }) + '</div>' +
    '<button class="btn btn-ghost" type="button" data-cover>上传封面</button>' +
    (album?.cover_url ? '<button class="btn btn-ghost" type="button" data-cover-clear>清除</button>' : '') +
    '</div></div>' +
    '<div class="field"><label class="label">可见性</label>' +
    '<button class="inline" type="button" data-public>' +
    '<span class="switch' + (album?.is_public === false ? '' : ' is-on') + '" data-switch></span>' +
    '<span data-public-text>' + (album?.is_public === false ? '私有（仅管理员可见）' : '公开') + '</span>' +
    '</button></div>';

  const foot = document.createElement('div');
  foot.className = 'inline';
  foot.style.gap = '9px';
  foot.innerHTML =
    '<button class="btn" data-cancel type="button">取消</button>' +
    '<button class="btn btn-primary" data-ok type="button">' + (isEdit ? '保存' : '创建') + '</button>';

  const modal = openModal({
    title: isEdit ? '编辑专辑' : '新建专辑',
    content,
    footer: foot,
    onClose: () => onDone?.(null),
  });

  let coverUrl = album?.cover_url || '';
  let isPublic = album?.is_public !== false;

  const artistListEl = content.querySelector('[data-artist-list]');
  const renderArtists = () => {
    artistListEl.innerHTML = artists.length
      ? artists.map((item) => '<span class="chip is-active">' + esc(item.name) + '</span>').join('')
      : '<span class="hint">还没有选择艺人</span>';
  };
  renderArtists();

  content.querySelector('[data-artists]').addEventListener('click', async () => {
    const picked = await pickArtists({ selected: artists, title: '选择艺人' });
    if (!picked) return;
    artists = picked;
    renderArtists();
  });

  content.querySelector('[data-cover]').addEventListener('click', async () => {
    const url = await pickImage({ kind: 'cover', title: '上传封面' });
    if (!url) return;
    coverUrl = url;
    content.querySelector('[data-cover-preview]').innerHTML = coverHtml(url, '封面', { size: 'cover-md' });
  });
  content.querySelector('[data-cover-clear]')?.addEventListener('click', () => {
    coverUrl = '';
    content.querySelector('[data-cover-preview]').innerHTML = coverHtml('', '封面', { size: 'cover-md' });
  });

  const publicBtn = content.querySelector('[data-public]');
  publicBtn.addEventListener('click', () => {
    isPublic = !isPublic;
    content.querySelector('[data-switch]').classList.toggle('is-on', isPublic);
    content.querySelector('[data-public-text]').textContent = isPublic
      ? '公开'
      : '私有（仅管理员可见）';
  });

  foot.querySelector('[data-cancel]').addEventListener('click', () => modal.close());
  foot.querySelector('[data-ok]').addEventListener('click', async () => {
    const title = content.querySelector('[data-title]').value.trim();
    if (!title) {
      setFormError(content, '请填写专辑名称');
      return;
    }
    if (!artists.length) {
      setFormError(content, '请至少选择一位艺人');
      return;
    }
    const score = content.querySelector('[data-score]').value;
    const payload = {
      title,
      artist_ids: artists.map((item) => item.id),
      album_type: content.querySelector('[data-type]').value,
      release_date: content.querySelector('[data-date]').value || null,
      score: score === '' ? null : Number(score),
      tags: content.querySelector('[data-tags]').value,
      description: content.querySelector('[data-desc]').value,
      cover_url: coverUrl || null,
      is_public: isPublic,
    };
    clearFormError(content);
    const okBtn = foot.querySelector('[data-ok]');
    okBtn.disabled = true;
    try {
      const saved = isEdit
        ? await api.albums.update(album.id, payload)
        : await api.albums.create(payload);
      modal.close();
      toast(isEdit ? '专辑已保存' : '专辑已创建');
      onDone?.(saved);
    } catch (error) {
      okBtn.disabled = false;
      setFormError(content, handleError(error, { silent: true }));
    }
  });
}

/* ------------------------------ 歌曲编辑 ------------------------------ */

export function openTrackEditor(options = {}) {
  const { track = null, albumId = null, onDone } = options;
  const isEdit = Boolean(track?.id);
  let artists = (track?.artists || []).slice();
  let targetAlbum = track?.album ? { id: track.album.id, title: track.album.title } : null;

  const content = document.createElement('div');
  content.innerHTML =
    '<div class="field"><label class="label">歌曲标题</label>' +
    '<input class="input" data-title value="' + esc(track?.title || '') + '"></div>' +
    '<div class="field"><label class="label">参与艺人</label>' +
    '<button class="btn btn-ghost btn-block" type="button" data-artists>选择艺人</button>' +
    '<div class="hero-tags u-mt-2" data-artist-list></div></div>' +
    '<div class="field"><label class="label">所属专辑</label>' +
    '<button class="btn btn-ghost btn-block" type="button" data-album>选择专辑</button>' +
    '<div class="hint u-mt-1" data-album-text>' +
    esc(targetAlbum?.title || '未选择') + '</div></div>' +
    '<div class="field"><label class="label">时长（秒）</label>' +
    '<input class="input" type="number" min="0" step="0.1" data-duration value="' +
    esc(track?.duration_sec ?? '') + '"></div>' +
    '<div class="field"><label class="label">歌曲标签（逗号分隔，最多 20 个）</label>' +
    '<input class="input" data-tags value="' + esc((track?.tags || []).join('，')) + '"></div>';

  const foot = document.createElement('div');
  foot.className = 'inline';
  foot.style.gap = '9px';
  foot.innerHTML =
    '<button class="btn" data-cancel type="button">取消</button>' +
    '<button class="btn btn-primary" data-ok type="button">' + (isEdit ? '保存' : '添加') + '</button>';

  const modal = openModal({
    title: isEdit ? '编辑歌曲' : '添加歌曲',
    content,
    footer: foot,
    onClose: () => onDone?.(null),
  });

  const artistListEl = content.querySelector('[data-artist-list]');
  const renderArtists = () => {
    artistListEl.innerHTML = artists.length
      ? artists.map((item) => '<span class="chip is-active">' + esc(item.name) + '</span>').join('')
      : '<span class="hint">还没有选择艺人</span>';
  };
  renderArtists();

  content.querySelector('[data-artists]').addEventListener('click', async () => {
    const picked = await pickArtists({ selected: artists, title: '选择艺人' });
    if (!picked) return;
    artists = picked;
    renderArtists();
  });

  content.querySelector('[data-album]').addEventListener('click', async () => {
    const picked = await pickAlbum({ selected: targetAlbum, title: '选择专辑' });
    if (!picked) return;
    targetAlbum = picked;
    content.querySelector('[data-album-text]').textContent = picked.title;
  });

  foot.querySelector('[data-cancel]').addEventListener('click', () => modal.close());
  foot.querySelector('[data-ok]').addEventListener('click', async () => {
    const title = content.querySelector('[data-title]').value.trim();
    if (!title) {
      setFormError(content, '请填写歌曲标题');
      return;
    }
    if (!artists.length) {
      setFormError(content, '请至少选择一位艺人');
      return;
    }
    const duration = content.querySelector('[data-duration]').value;
    const payload = {
      title,
      artist_ids: artists.map((item) => item.id),
      tags: content.querySelector('[data-tags]').value,
    };
    if (duration !== '') payload.duration_sec = Number(duration);
    if (isEdit) {
      if (targetAlbum && targetAlbum.id !== track.album?.id) payload.album_id = targetAlbum.id;
    } else {
      if (!targetAlbum) {
        setFormError(content, '请选择所属专辑');
        return;
      }
      payload.album_id = targetAlbum.id;
    }

    clearFormError(content);
    const okBtn = foot.querySelector('[data-ok]');
    okBtn.disabled = true;
    try {
      const saved = isEdit
        ? await api.tracks.update(track.id, payload)
        : await api.albums.addTrack(albumId, payload);
      modal.close();
      toast(isEdit ? '歌曲已保存' : '歌曲已添加');
      onDone?.(saved);
    } catch (error) {
      okBtn.disabled = false;
      setFormError(content, handleError(error, { silent: true }));
    }
  });
}

/* ------------------------------ 上传歌曲 ------------------------------ */

export function openUploadTrack(options = {}) {
  const { album, onDone } = options;
  let artists = (album?.artists || []).slice();
  let duration = null;

  const content = document.createElement('div');
  content.innerHTML =
    '<div class="field"><label class="label">音频文件（mp3 / flac / wav / m4a / aac / ogg / opus）</label>' +
    '<input class="input" type="file" accept="audio/*" data-file></div>' +
    '<div class="hint" data-file-info></div>' +
    '<div class="field"><label class="label">歌曲标题（留空则用文件名）</label>' +
    '<input class="input" data-title></div>' +
    '<div class="field"><label class="label">参与艺人</label>' +
    '<button class="btn btn-ghost btn-block" type="button" data-artists>选择艺人</button>' +
    '<div class="hero-tags u-mt-2" data-artist-list></div></div>' +
    '<div class="field"><label class="label">歌曲标签（逗号分隔）</label>' +
    '<input class="input" data-tags></div>' +
    '<div class="progress" data-progress hidden><div class="progress-bar" data-bar></div></div>' +
    '<div class="hint" data-status></div>';

  const foot = document.createElement('div');
  foot.className = 'inline';
  foot.style.gap = '9px';
  foot.innerHTML =
    '<button class="btn" data-cancel type="button">取消</button>' +
    '<button class="btn btn-primary" data-ok type="button" disabled>上传</button>';

  const modal = openModal({
    title: '上传音频',
    subtitle: album?.title ? '到专辑「' + album.title + '」' : '',
    content,
    footer: foot,
    onClose: () => onDone?.(null),
  });

  const fileEl = content.querySelector('[data-file]');
  const infoEl = content.querySelector('[data-file-info]');
  const progress = content.querySelector('[data-progress]');
  const bar = content.querySelector('[data-bar]');
  const statusEl = content.querySelector('[data-status]');
  const okBtn = foot.querySelector('[data-ok]');
  const artistListEl = content.querySelector('[data-artist-list]');

  const renderArtists = () => {
    artistListEl.innerHTML = artists.length
      ? artists.map((item) => '<span class="chip is-active">' + esc(item.name) + '</span>').join('')
      : '<span class="hint">还没有选择艺人</span>';
  };
  renderArtists();

  content.querySelector('[data-artists]').addEventListener('click', async () => {
    const picked = await pickArtists({ selected: artists, title: '选择艺人' });
    if (!picked) return;
    artists = picked;
    renderArtists();
  });

  fileEl.addEventListener('change', async () => {
    const file = fileEl.files?.[0];
    okBtn.disabled = !file;
    if (!file) {
      infoEl.textContent = '';
      return;
    }
    infoEl.textContent = file.name + ' · ' + (file.size / 1024 / 1024).toFixed(1) + ' MB';
    if (!content.querySelector('[data-title]').value) {
      content.querySelector('[data-title]').value = file.name.replace(/\.[^.]+$/, '');
    }
    const { probeDuration } = await import('./api.js');
    duration = await probeDuration(file);
    if (duration) statusEl.textContent = '读取到时长 ' + formatDuration(duration) + ' 秒';
  });

  foot.querySelector('[data-cancel]').addEventListener('click', () => modal.close());
  okBtn.addEventListener('click', async () => {
    const file = fileEl.files?.[0];
    if (!file) return;
    if (!artists.length) {
      setFormError(content, '请至少选择一位艺人');
      return;
    }
    okBtn.disabled = true;
    progress.hidden = false;
    statusEl.textContent = '正在上传…';
    try {
      const saved = await api.uploads.albumTrack(
        album.id,
        file,
        {
          title: content.querySelector('[data-title]').value.trim(),
          artist_ids: artists.map((item) => item.id).join(','),
          tags: content.querySelector('[data-tags]').value,
          duration_sec: duration ?? '',
        },
        (ratio) => {
          bar.style.width = Math.round(ratio * 100) + '%';
          statusEl.textContent = '上传中 ' + Math.round(ratio * 100) + '%';
        },
      );
      modal.close();
      toast('上传完成');
      onDone?.(saved);
    } catch (error) {
      okBtn.disabled = false;
      statusEl.textContent = '';
      setFormError(content, handleError(error, { silent: true }));
    }
  });
}

/* ------------------------------ 更换音源 ------------------------------ */

export function openReplaceAudio(options = {}) {
  const { track, onDone } = options;

  return new Promise((resolve) => {
    let done = false;
    const content = document.createElement('div');
    content.innerHTML =
      '<div class="field"><label class="label">新的音频文件</label>' +
      '<input class="input" type="file" accept="audio/*" data-file></div>' +
      '<div class="hint" data-info>歌曲 ID、歌词、评论、收藏与播放历史都会保留</div>' +
      '<div class="progress" data-progress hidden><div class="progress-bar" data-bar></div></div>';

    const foot = document.createElement('div');
    foot.className = 'inline';
    foot.style.gap = '9px';
    foot.innerHTML =
      '<button class="btn" data-cancel type="button">取消</button>' +
      '<button class="btn btn-primary" data-ok type="button" disabled>替换</button>';

    const modal = openModal({
      title: '更换音源',
      subtitle: track?.title || '',
      content,
      footer: foot,
      onClose: () => { if (!done) resolve(null); },
    });

    const fileEl = content.querySelector('[data-file]');
    const progress = content.querySelector('[data-progress]');
    const bar = content.querySelector('[data-bar]');
    const okBtn = foot.querySelector('[data-ok]');

    fileEl.addEventListener('change', () => {
      const file = fileEl.files?.[0];
      okBtn.disabled = !file;
      content.querySelector('[data-info]').textContent = file
        ? file.name + ' · ' + (file.size / 1024 / 1024).toFixed(1) + ' MB'
        : '歌曲 ID、歌词、评论、收藏与播放历史都会保留';
    });

    foot.querySelector('[data-cancel]').addEventListener('click', () => {
      done = true;
      modal.close();
      resolve(null);
    });
    okBtn.addEventListener('click', async () => {
      const file = fileEl.files?.[0];
      if (!file) return;
      okBtn.disabled = true;
      progress.hidden = false;
      try {
        const saved = await api.uploads.trackAudio(track.id, file, {}, (ratio) => {
          bar.style.width = Math.round(ratio * 100) + '%';
        });
        done = true;
        modal.close();
        toast('音源已替换');
        resolve(saved);
        onDone?.(saved);
      } catch (error) {
        okBtn.disabled = false;
        handleError(error);
      }
    });
  });
}

/* ------------------------------ 歌词编辑 ------------------------------ */

export function openLyricsEditor(options = {}) {
  const { track, onDone } = options;

  const content = document.createElement('div');
  content.innerHTML =
    '<div class="field"><label class="label">LRC 歌词（每行需要 [mm:ss] 时间戳）</label>' +
    '<textarea class="textarea u-min-h-320" data-lyrics spellcheck="false"></textarea></div>' +
    '<div class="hint">支持一行多个时间戳、[offset:±毫秒] 偏移与 [ti:]、[ar:] 等元数据标签</div>';

  const foot = document.createElement('div');
  foot.className = 'inline';
  foot.style.gap = '9px';
  foot.innerHTML =
    (track?.has_lyrics ? '<button class="btn btn-danger" data-clear type="button">清空歌词</button>' : '') +
    '<button class="btn" data-cancel type="button">取消</button>' +
    '<button class="btn btn-primary" data-ok type="button">保存</button>';

  const modal = openModal({
    title: '编辑歌词',
    subtitle: track?.title || '',
    content,
    footer: foot,
    size: 'wide',
    onClose: () => onDone?.(null),
  });

  const textarea = content.querySelector('[data-lyrics]');
  api.tracks.lyrics(track.id)
    .then((data) => { textarea.value = data?.lyrics || ''; })
    .catch((error) => handleError(error));

  foot.querySelector('[data-cancel]').addEventListener('click', () => modal.close());
  foot.querySelector('[data-clear]')?.addEventListener('click', async () => {
    const confirmed = await confirmDialog({
      title: '清空歌词',
      message: '确定要删除这首歌的全部歌词吗？',
      confirmText: '清空',
      danger: true,
    });
    if (!confirmed) return;
    try {
      await api.tracks.clearLyrics(track.id);
      modal.close();
      toast('歌词已清空');
      onDone?.(null);
    } catch (error) {
      handleError(error);
    }
  });
  foot.querySelector('[data-ok]').addEventListener('click', async () => {
    const text = textarea.value;
    if (!text.trim()) {
      setFormError(content, '歌词不能为空，清空请使用「清空歌词」');
      return;
    }
    const okBtn = foot.querySelector('[data-ok]');
    okBtn.disabled = true;
    try {
      await api.tracks.saveLyrics(track.id, text);
      modal.close();
      toast('歌词已保存');
      onDone?.(null);
    } catch (error) {
      okBtn.disabled = false;
      setFormError(content, handleError(error, { silent: true }));
    }
  });
}

/* ------------------------------ 艺人编辑 ------------------------------ */

export function openArtistEditor(options = {}) {
  const { artist = null, onDone } = options;
  const isEdit = Boolean(artist?.id);
  let coverUrl = artist?.cover_url || '';
  let settled = false;

  const content = document.createElement('div');
  content.innerHTML =
    '<div class="field"><label class="label">艺人名称</label>' +
    '<input class="input" data-name value="' + esc(artist?.name || '') + '"></div>' +
    '<div class="field"><label class="label">简介</label>' +
    '<textarea class="textarea u-min-h-100" data-bio>' + esc(artist?.bio || '') + '</textarea></div>' +
    '<div class="field"><label class="label">封面</label>' +
    '<div class="inline" data-cover-row>' +
    '<div class=\"u-w-64" data-cover-preview>' + coverHtml(coverUrl, artist?.name || '封面', { round: true, size: 'cover-md' }) + '</div>' +
    '<button class="btn btn-ghost" type="button" data-cover>上传封面</button>' +
    '</div></div>';

  const foot = document.createElement('div');
  foot.className = 'inline';
  foot.style.gap = '9px';
  foot.innerHTML =
    (isEdit ? '<button class="btn btn-danger" data-delete type="button">删除艺人</button>' : '') +
    '<button class="btn" data-cancel type="button">取消</button>' +
    '<button class="btn btn-primary" data-ok type="button">' + (isEdit ? '保存' : '创建') + '</button>';

  const modal = openModal({
    title: isEdit ? '编辑艺人' : '新建艺人',
    content,
    footer: foot,
    // 已回调过保存/删除就不再重复通知；取消或关闭时才刷新。
    onClose: () => { if (!settled) onDone?.(null); },
  });

  content.querySelector('[data-cover]').addEventListener('click', async () => {
    const url = await pickImage({ kind: 'cover', title: '上传艺人封面' });
    if (!url) return;
    coverUrl = url;
    content.querySelector('[data-cover-preview]').innerHTML = coverHtml(url, '封面', { round: true, size: 'cover-md' });
  });

  foot.querySelector('[data-cancel]').addEventListener('click', () => modal.close());
  foot.querySelector('[data-delete]')?.addEventListener('click', async () => {
    const confirmed = await confirmDialog({
      title: '删除艺人',
      message: '确定要删除艺人「' + (artist.name || '') + '」吗？' +
        '仍有专辑以该艺人为主艺人时无法删除（请先把这些专辑改挂其他主艺人）；仅合作关联会被解除。',
      confirmText: '删除',
      danger: true,
    });
    if (!confirmed) return;
    try {
      await api.artists.remove(artist.id);
      settled = true;
      modal.close();
      toast('艺人已删除');
      onDone?.({ deleted: true, id: artist.id });
    } catch (error) {
      setFormError(content, handleError(error, { silent: true }));
    }
  });
  foot.querySelector('[data-ok]').addEventListener('click', async () => {
    const name = content.querySelector('[data-name]').value.trim();
    if (!name) {
      setFormError(content, '请填写艺人名称');
      return;
    }
    const payload = {
      name,
      bio: content.querySelector('[data-bio]').value,
      cover_url: coverUrl || null,
    };
    const okBtn = foot.querySelector('[data-ok]');
    okBtn.disabled = true;
    try {
      const saved = isEdit
        ? await api.artists.update(artist.id, payload)
        : await api.artists.create(payload);
      settled = true;
      modal.close();
      toast(isEdit ? '艺人已保存' : '艺人已创建');
      onDone?.(saved);
    } catch (error) {
      okBtn.disabled = false;
      setFormError(content, handleError(error, { silent: true }));
    }
  });
}
