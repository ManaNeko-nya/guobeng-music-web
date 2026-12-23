// 控制台：媒体空引用检测与清理（后端 2.14.0，仅管理员）。

import { api } from '../api.js';
import { emptyState, errorState, listRow, sectionHead } from '../components.js';
import { esc } from '../dom.js';
import { formatSize } from '../format.js';
import { icon } from '../icons.js';
import { confirmDialog, handleError, toast } from '../ui.js';

const KIND_LABELS = { cover: '封面', avatar: '头像', audio: '音频' };

/** 媒体清理区块的初始 HTML（数据由 bindAdminMedia 加载）。 */
export function adminMediaSectionHtml() {
  return (
    '<div class="section" data-admin-media>' +
      sectionHead('媒体清理') +
      '<div class="panel">' +
        '<div class="panel-head">' +
          '<div class="grow"><div class="section-title">媒体空引用</div>' +
          '<div class="page-sub">没有被专辑封面、艺人封面、用户头像或歌曲音源引用的媒体文件</div></div>' +
          '<button class="btn btn-sm" type="button" data-orphan-rescan>' +
            icon('refresh') + '重新扫描</button>' +
          '<button class="btn btn-sm btn-danger" type="button" data-orphan-clean disabled>' +
            icon('trash') + '清理空引用</button>' +
        '</div>' +
        '<div class="panel-body tight" data-orphans-body>' +
          '<div class="comments-state">扫描中…</div>' +
        '</div>' +
      '</div>' +
    '</div>'
  );
}

/** 绑定媒体清理区块：扫描、展示、确认后清理并重新扫描。 */
export function bindAdminMedia(root) {
  const box = root.querySelector('[data-admin-media]');
  if (!box) return;
  const body = box.querySelector('[data-orphans-body]');
  const rescanBtn = box.querySelector('[data-orphan-rescan]');
  const cleanBtn = box.querySelector('[data-orphan-clean]');

  let items = [];
  let dangling = [];
  let totalSize = 0;

  function render() {
    cleanBtn.disabled = items.length === 0;
    const parts = [
      '<div class="inline u-mb-2">' +
        '<span class="badge ' + (items.length ? 'badge-warn' : 'badge-ok') + '">' +
          items.length + ' 个空引用</span>' +
        (totalSize > 0 ? '<span class="faint">占用 ' + esc(formatSize(totalSize)) + '</span>' : '') +
        (dangling.length
          ? '<span class="badge badge-danger">' + dangling.length + ' 个引用缺失</span>'
          : '') +
      '</div>',
    ];

    if (!items.length) {
      parts.push(emptyState('check', '没有空引用媒体', '所有媒体文件都被内容引用或已清理'));
    } else {
      parts.push(items.map((item) => {
        const kind = KIND_LABELS[item.kind] || item.kind || '媒体';
        const flags = [
          item.exists ? '磁盘存在' : '文件缺失',
          item.registered ? '已登记' : '未登记',
        ];
        if (item.exists) flags.push(formatSize(item.size));
        return listRow({
          cover: '<span class="chip">' + esc(kind) + '</span>',
          title: esc(item.url),
          sub: esc(flags.join(' · ')),
        });
      }).join(''));
    }

    if (dangling.length) {
      parts.push(
        '<div class="section-title u-mt-4">引用缺失（仅报告，不清理）</div>' +
        dangling.map((url) => listRow({
          cover: '<span class="chip">缺失</span>',
          title: esc(url),
          sub: '被内容引用但磁盘文件不存在',
        })).join(''),
      );
    }
    body.innerHTML = parts.join('');
  }

  async function load() {
    body.innerHTML = '<div class="comments-state">扫描中…</div>';
    cleanBtn.disabled = true;
    try {
      const data = await api.media.orphans();
      items = data.items || [];
      dangling = data.dangling || [];
      totalSize = Number(data.total_size || 0);
      render();
    } catch (error) {
      const message = handleError(error, { silent: true });
      body.innerHTML = errorState(message || '扫描失败');
    }
  }

  body.addEventListener('click', (event) => {
    if (event.target.closest('[data-retry]')) load();
  });
  rescanBtn?.addEventListener('click', load);
  cleanBtn?.addEventListener('click', async () => {
    if (!items.length) return;
    const sizeText = totalSize > 0 ? '，约 ' + formatSize(totalSize) : '';
    const confirmed = await confirmDialog({
      title: '清理空引用媒体',
      message: '将永久删除 ' + items.length + ' 个无引用媒体文件' + sizeText +
        '及其登记行，不可恢复；被内容引用的媒体不受影响。',
      confirmText: '清理',
      danger: true,
    });
    if (!confirmed) return;
    cleanBtn.disabled = true;
    try {
      const result = await api.media.cleanOrphans();
      const failed = (result.failed || []).length;
      const freed = result.freed_bytes > 0 ? '，释放 ' + formatSize(result.freed_bytes) : '';
      const summary = '已删除 ' + result.deleted_files + ' 个文件、' +
        result.deleted_records + ' 条登记' + freed;
      toast(failed ? summary + '，' + failed + ' 项失败' : summary, failed ? 'warn' : 'ok');
      await load();
    } catch (error) {
      handleError(error);
      await load();
    }
  });

  load();
}
