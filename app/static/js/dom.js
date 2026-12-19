// DOM 基础工具：模板默认转义，避免到处手写 esc()。

export function esc(value) {
  return String(value ?? '')
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;')
    .replaceAll('"', '&quot;')
    .replaceAll("'", '&#39;');
}

/** 标记一段字符串为可信 HTML，跳过转义。 */
export function raw(value) {
  return { __html: String(value ?? '') };
}

function stringify(value) {
  if (value === null || value === undefined || value === false) return '';
  if (Array.isArray(value)) return value.map(stringify).join('');
  if (typeof value === 'object' && value.__html !== undefined) return value.__html;
  return esc(value);
}

/** 带默认转义的模板：插值默认转义，可信片段用 raw() 显式标记。 */
export function html(strings, ...values) {
  let out = strings[0];
  for (let i = 0; i < values.length; i += 1) {
    out += stringify(values[i]) + strings[i + 1];
  }
  return out;
}

export function qs(selector, root = document) {
  return root.querySelector(selector);
}

export function qsa(selector, root = document) {
  return Array.from(root.querySelectorAll(selector));
}

/** 事件委托：只在父节点上挂一次监听。 */
export function delegate(root, type, selector, handler) {
  root.addEventListener(type, (event) => {
    const target = event.target.closest(selector);
    if (target && root.contains(target)) handler(event, target);
  });
}

export function clear(node) {
  if (node) node.replaceChildren();
}
