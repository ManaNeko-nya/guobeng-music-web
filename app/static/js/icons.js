// 图标集：所有图标只在这里定义一份。

const PATHS = {
  logo: '<circle cx="12" cy="12" r="8.4"/><circle cx="12" cy="12" r="3.2"/>',
  home: '<path d="M3.6 10.9 12 3.7l8.4 7.2"/><path d="M5.6 9.7V20a.8.8 0 0 0 .8.8h11.2a.8.8 0 0 0 .8-.8V9.7"/><path d="M9.8 20.8v-5.5h4.4v5.5"/>',
  search: '<circle cx="11" cy="11" r="6.6"/><path d="m16 16 4.4 4.4"/>',
  disc: '<circle cx="12" cy="12" r="8.6"/><circle cx="12" cy="12" r="2.4"/>',
  mic: '<rect x="9" y="3" width="6" height="10" rx="3"/><path d="M5.5 11.5a6.5 6.5 0 0 0 13 0"/><path d="M12 18v3.2"/><path d="M8.8 21.2h6.4"/>',
  music: '<path d="M9 18.2V5.4l10-2v12.8"/><circle cx="6.4" cy="18.2" r="2.6"/><circle cx="16.4" cy="16.2" r="2.6"/>',
  heart: '<path d="M12 20.4 4.6 13.2a4.7 4.7 0 0 1 0-6.7 4.7 4.7 0 0 1 6.6 0l.8.8.8-.8a4.7 4.7 0 0 1 6.6 0 4.7 4.7 0 0 1 0 6.7Z"/>',
  clock: '<circle cx="12" cy="12" r="8.6"/><path d="M12 7.2V12l3.4 2"/>',
  upload: '<path d="M12 16V4.6"/><path d="m7.4 9 4.6-4.4L16.6 9"/><path d="M4.6 15.4v3.2a1.6 1.6 0 0 0 1.6 1.6h11.6a1.6 1.6 0 0 0 1.6-1.6v-3.2"/>',
  shield: '<path d="M12 3.2 5 5.8v5.4c0 4.4 2.9 7.6 7 9.6 4.1-2 7-5.2 7-9.6V5.8Z"/><path d="m9.2 11.8 2 2 3.7-4"/>',
  user: '<circle cx="12" cy="8" r="3.8"/><path d="M4.8 20.4c.6-3.7 3.6-5.9 7.2-5.9s6.6 2.2 7.2 5.9"/>',
  play: '<path d="M8 5.2v13.6L19 12Z" fill="currentColor" stroke="none"/>',
  pause: '<path d="M8 5h2.8v14H8zM13.2 5H16v14h-2.8z" fill="currentColor" stroke="none"/>',
  prev: '<path d="M6.4 5.4v13.2"/><path d="M18.4 6.2 9.6 12l8.8 5.8Z" fill="currentColor" stroke="none"/>',
  next: '<path d="M17.6 5.4v13.2"/><path d="M5.6 6.2 14.4 12l-8.8 5.8Z" fill="currentColor" stroke="none"/>',
  shuffle: '<path d="M4 6.8h2.6c1.3 0 2.2.6 2.9 1.6l5 7.2c.7 1 1.6 1.6 2.9 1.6H20"/><path d="m17.4 4.4 2.8 2.4-2.8 2.4"/><path d="M4 17.2h2.6c1.3 0 2.2-.6 2.9-1.6l.8-1.2"/><path d="m17.4 14.8 2.8 2.4-2.8 2.4"/><path d="M14.2 8.4c.7-1 1.6-1.6 2.9-1.6H20"/>',
  repeat: '<path d="M5.6 8.4A3.6 3.6 0 0 1 9.2 4.8h8.2"/><path d="m14.8 2.4 2.6 2.4-2.6 2.4"/><path d="M18.4 15.6a3.6 3.6 0 0 1-3.6 3.6H6.6"/><path d="m9.2 21.6-2.6-2.4 2.6-2.4"/>',
  repeatOne: '<path d="M5.6 8.4A3.6 3.6 0 0 1 9.2 4.8h8.2"/><path d="m14.8 2.4 2.6 2.4-2.6 2.4"/><path d="M18.4 15.6a3.6 3.6 0 0 1-3.6 3.6H6.6"/><path d="m9.2 21.6-2.6-2.4 2.6-2.4"/><path d="M11.4 9.6 12.6 9v6"/>',
  volume: '<path d="M4.4 9.4h3l4-3.4v12l-4-3.4h-3Z"/><path d="M15 9a4.2 4.2 0 0 1 0 6"/><path d="M17.6 6.8a7.4 7.4 0 0 1 0 10.4"/>',
  volumeOff: '<path d="M4.4 9.4h3l4-3.4v12l-4-3.4h-3Z"/><path d="m15.4 9.8 4.4 4.4"/><path d="m19.8 9.8-4.4 4.4"/>',
  queue: '<path d="M4 6.4h11"/><path d="M4 11.2h11"/><path d="M4 16h7"/><path d="m16.4 14.6 3.6 2.1-3.6 2.1Z" fill="currentColor" stroke="none"/>',
  lyrics: '<path d="M5 5.4h14"/><path d="M5 10h9"/><path d="M5 14.6h11"/><path d="M5 19.2h7"/>',
  expand: '<path d="m8.4 9.6 3.6-3.6 3.6 3.6"/><path d="m8.4 14.4 3.6 3.6 3.6-3.6"/>',
  close: '<path d="m6.4 6.4 11.2 11.2"/><path d="m17.6 6.4-11.2 11.2"/>',
  edit: '<path d="M4.6 19.4h4l10-10a2.1 2.1 0 0 0-3-3l-10 10Z"/><path d="m14 7.6 2.4 2.4"/>',
  trash: '<path d="M5.6 7.2h12.8"/><path d="M9.2 7.2V5.4h5.6v1.8"/><path d="M7.2 7.2 8 19.6a1 1 0 0 0 1 .8h6a1 1 0 0 0 1-.8l.8-12.4"/><path d="M10.4 10.8v5.8"/><path d="M13.6 10.8v5.8"/>',
  plus: '<path d="M12 5.4v13.2"/><path d="M5.4 12h13.2"/>',
  check: '<path d="m5.4 12.6 4.2 4.2 9-9.2"/>',
  more: '<circle cx="6" cy="12" r="1.1" fill="currentColor" stroke="none"/><circle cx="12" cy="12" r="1.1" fill="currentColor" stroke="none"/><circle cx="18" cy="12" r="1.1" fill="currentColor" stroke="none"/>',
  logout: '<path d="M14.4 4.8H6.2a1.4 1.4 0 0 0-1.4 1.4v11.6a1.4 1.4 0 0 0 1.4 1.4h8.2"/><path d="M16.4 8.4 20 12l-3.6 3.6"/><path d="M20 12H10"/>',
  lock: '<rect x="5.2" y="10.4" width="13.6" height="9.6" rx="2"/><path d="M8.4 10.4V7.8a3.6 3.6 0 0 1 7.2 0v2.6"/>',
  comment: '<path d="M20.4 12.2a7.8 7.8 0 0 1-8.2 7.8 9.2 9.2 0 0 1-3.8-.8L4 20.6l1.4-3.8a7.6 7.6 0 0 1-1.6-4.6 7.8 7.8 0 0 1 8.2-7.8 7.8 7.8 0 0 1 8.4 7.8Z"/>',
  chevronRight: '<path d="m9.6 5.6 6.4 6.4-6.4 6.4"/>',
  chevronLeft: '<path d="m14.4 5.6-6.4 6.4 6.4 6.4"/>',
  chevronDown: '<path d="m5.6 9.2 6.4 6.4 6.4-6.4"/>',
  arrowLeft: '<path d="M19 12H5.4"/><path d="m10.4 6.8-5 5.2 5 5.2"/>',
  arrowUp: '<path d="M12 19.6V6"/><path d="m6.8 10.4 5.2-5 5.2 5"/>',
  arrowDown: '<path d="M12 4.4V18"/><path d="m17.6 13.6-5.2 5-5.2-5"/>',
  refresh: '<path d="M19.2 12a7.2 7.2 0 1 1-2.1-5.1"/><path d="M19.6 4.4v4.8h-4.8"/>',
  alert: '<path d="M12 4.4 3.6 19.2h16.8Z"/><path d="M12 9.6v4"/><path d="M12 16.8h.1"/>',
  info: '<circle cx="12" cy="12" r="8.6"/><path d="M12 11v5.4"/><path d="M12 7.8h.1"/>',
  folder: '<path d="M4 7.4a1.4 1.4 0 0 1 1.4-1.4h4l2 2.2h7.2A1.4 1.4 0 0 1 20 9.6v8.4a1.4 1.4 0 0 1-1.4 1.4H5.4A1.4 1.4 0 0 1 4 18Z"/>',
  list: '<path d="M8.4 6.4H20"/><path d="M8.4 12H20"/><path d="M8.4 17.6H20"/><path d="M4 6.4h.1"/><path d="M4 12h.1"/><path d="M4 17.6h.1"/>',
  download: '<path d="M12 4.4v10.8"/><path d="m7.6 11 4.4 4.4 4.4-4.4"/><path d="M4.6 19.4h14.8"/>',
  link: '<path d="M10 14a4 4 0 0 0 5.7 0l2.6-2.6a4 4 0 0 0-5.7-5.7L11.4 6.9"/><path d="M14 10a4 4 0 0 0-5.7 0l-2.6 2.6a4 4 0 0 0 5.7 5.7l1.2-1.2"/>',
  eye: '<path d="M2.8 12S6 6.4 12 6.4 21.2 12 21.2 12 18 17.6 12 17.6 2.8 12 2.8 12Z"/><circle cx="12" cy="12" r="2.8"/>',
  sparkle: '<path d="M12 3.6 13.7 9l5.5 1.7-5.5 1.7L12 18l-1.7-5.6L4.8 10.7 10.3 9Z"/>',
  activity: '<path d="M3.6 12h3.8l2.2-6 4 12 2.2-6h4.6"/>',
  menu: '<path d="M4 7h16"/><path d="M4 12h16"/><path d="M4 17h16"/>',
  palette: '<path d="M12 3.6a8.4 8.4 0 1 0 0 16.8c1.4 0 2-.8 2-1.8 0-1.4-1-1.6-1-2.8 0-1 .8-1.8 2-1.8h1.4a4.2 4.2 0 0 0 4.2-4.2c0-3.5-3.8-6.2-8.6-6.2Z"/>',
  sun: '<circle cx="12" cy="12" r="4"/><path d="M12 2.6v2.6"/><path d="M12 18.8v2.6"/><path d="m5.4 5.4 1.9 1.9"/><path d="m16.7 16.7 1.9 1.9"/><path d="M2.6 12h2.6"/><path d="M18.8 12h2.6"/><path d="m5.4 18.6 1.9-1.9"/><path d="m16.7 7.3 1.9-1.9"/>',
  moon: '<path d="M20.2 14.6A8.6 8.6 0 0 1 9.4 3.8a8.6 8.6 0 1 0 10.8 10.8Z"/>',
};

export function icon(name, cls = '') {
  const body = PATHS[name] || PATHS.info;
  return '<svg class="' + cls + '" viewBox="0 0 24 24" fill="none" stroke="currentColor" ' +
    'stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">' +
    body + '</svg>';
}

export const iconNames = Object.keys(PATHS);
