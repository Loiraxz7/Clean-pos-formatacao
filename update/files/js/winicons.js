// Ícones coloridos estilo Windows 11 (vidro azul) usados na barra de tarefas e no menu Iniciar.
// Uso: winIcon('explorer', 34) -> string SVG.
const EDGE_PATH = 'M21.86 17.86q.14 0 .25.12.1.13.1.25t-.11.33l-.32.46-.43.53-.44.5q-.21.25-.38.42l-.22.23q-.58.53-1.34 1.04-.76.51-1.6.91-.86.4-1.74.64t-1.67.24q-.9 0-1.69-.28-.8-.28-1.48-.78-.68-.5-1.22-1.17-.53-.66-.92-1.44-.38-.77-.58-1.6-.2-.83-.2-1.67 0-1 .32-1.96.33-.97.87-1.8.14.95.55 1.77.41.82 1.02 1.5.6.68 1.38 1.21.78.54 1.64.9.86.36 1.77.56.92.2 1.8.2 1.12 0 2.18-.24 1.06-.23 2.06-.72l.2-.1.2-.05zm-15.5-1.27q0 1.1.27 2.15.27 1.06.78 2.03.51.96 1.24 1.77.74.82 1.66 1.4-1.47-.2-2.8-.74-1.33-.55-2.48-1.37-1.15-.83-2.08-1.9-.92-1.07-1.58-2.33T.36 14.94Q0 13.54 0 12.06q0-.81.32-1.49.31-.68.83-1.23.53-.55 1.2-.96.66-.4 1.35-.66.74-.27 1.5-.39.78-.12 1.55-.12.7 0 1.42.1.72.12 1.4.35.68.23 1.32.57.63.35 1.16.83-.35 0-.7.07-.33.07-.65.23v-.02q-.63.28-1.2.74-.57.46-1.05 1.04-.48.58-.87 1.26-.38.67-.65 1.39-.27.71-.42 1.44-.15.72-.15 1.38zM11.96.06q1.7 0 3.33.39 1.63.38 3.07 1.15 1.43.77 2.62 1.93 1.18 1.16 1.98 2.7.49.94.76 1.96.28 1 .28 2.08 0 .89-.23 1.7-.24.8-.69 1.48-.45.68-1.1 1.22-.64.53-1.45.88-.54.24-1.11.36-.58.13-1.16.13-.42 0-.97-.03-.54-.03-1.1-.12-.55-.1-1.05-.28-.5-.19-.84-.5-.12-.09-.23-.24-.1-.16-.1-.33 0-.15.16-.35.16-.2.35-.5.2-.28.36-.68.16-.4.16-.95 0-1.06-.4-1.96-.4-.91-1.06-1.64-.66-.74-1.52-1.28-.86-.55-1.79-.89-.84-.3-1.72-.44-.87-.14-1.76-.14-1.55 0-3.06.45T.94 7.55q.71-1.74 1.81-3.13 1.1-1.38 2.52-2.35Q6.68 1.1 8.37.58q1.7-.52 3.58-.52Z';

const ICONS = {
  start: `<defs>
      <linearGradient id="wi-start-a" x1="3" y1="3" x2="15" y2="15" gradientUnits="userSpaceOnUse"><stop stop-color="#8fd2ff"/><stop offset="1" stop-color="#3b8ef5"/></linearGradient>
      <linearGradient id="wi-start-b" x1="17" y1="3" x2="29" y2="29" gradientUnits="userSpaceOnUse"><stop stop-color="#5fb2ff"/><stop offset="1" stop-color="#1f63e0"/></linearGradient>
    </defs>
    <rect x="3" y="3" width="12" height="12" rx="2.6" fill="url(#wi-start-a)"/>
    <rect x="17" y="3" width="12" height="12" rx="2.6" fill="url(#wi-start-b)"/>
    <rect x="3" y="17" width="12" height="12" rx="2.6" fill="url(#wi-start-b)"/>
    <rect x="17" y="17" width="12" height="12" rx="2.6" fill="url(#wi-start-a)"/>`,

  search: `<circle cx="14" cy="14" r="7.6" fill="none" stroke="currentColor" stroke-width="2.7"/>
    <path d="M19.9 19.9 26.4 26.4" fill="none" stroke="currentColor" stroke-width="2.8" stroke-linecap="round"/>`,

  taskview: `<rect x="3.6" y="6.4" width="15.8" height="15" rx="3.5" fill="none" stroke="#eaf3ff" stroke-width="2.2"/>
    <rect x="11.8" y="10.8" width="16.6" height="15" rx="3.5" fill="#163166" stroke="#eaf3ff" stroke-width="2.2"/>`,

  explorer: `<defs>
      <linearGradient id="wi-ex-a" x1="6" y1="5" x2="26" y2="26" gradientUnits="userSpaceOnUse"><stop stop-color="#ffe58a"/><stop offset="1" stop-color="#f5a623"/></linearGradient>
      <linearGradient id="wi-ex-b" x1="6" y1="15" x2="26" y2="29" gradientUnits="userSpaceOnUse"><stop stop-color="#63baff"/><stop offset="1" stop-color="#1f6fe8"/></linearGradient>
    </defs>
    <path d="M2.8 8.3a3 3 0 0 1 3-3h6.4l3.1 3.2h10.9a3 3 0 0 1 3 3v13.2a3.3 3.3 0 0 1-3.3 3.3H6.1a3.3 3.3 0 0 1-3.3-3.3V8.3Z" fill="url(#wi-ex-a)"/>
    <path d="M2.8 13.6h26.4v1.8H2.8z" fill="#fff" opacity=".24"/>
    <path d="M2.8 15.4h26.4v9.3a3.3 3.3 0 0 1-3.3 3.3H6.1a3.3 3.3 0 0 1-3.3-3.3v-9.3Z" fill="url(#wi-ex-b)"/>
    <path d="M2.8 15.4h26.4v1.4H2.8z" fill="#d3ebff" opacity=".7"/>`,

  edge: `<defs>
      <linearGradient id="wi-edge-g" x1="2" y1="1" x2="20" y2="23" gradientUnits="userSpaceOnUse"><stop stop-color="#3ec0ff"/><stop offset=".42" stop-color="#1b86f0"/><stop offset=".72" stop-color="#1aa9c9"/><stop offset="1" stop-color="#3fe08f"/></linearGradient>
    </defs>
    <g transform="scale(1.33333)"><path fill="url(#wi-edge-g)" d="${EDGE_PATH}"/></g>`,

  store: `<defs>
      <linearGradient id="wi-store-a" x1="16" y1="8" x2="16" y2="29" gradientUnits="userSpaceOnUse"><stop stop-color="#5dbcff"/><stop offset="1" stop-color="#1c66e0"/></linearGradient>
    </defs>
    <path d="M10 11.4V9.3a6 6 0 0 1 12 0v2.1" fill="none" stroke="#9bd8ff" stroke-width="2.6" stroke-linecap="round"/>
    <path d="M5.2 11.2a2.8 2.8 0 0 1 2.8-2.6h16a2.8 2.8 0 0 1 2.8 3l-1.2 12.6a3.2 3.2 0 0 1-3.2 2.9H9.6a3.2 3.2 0 0 1-3.2-2.9L5.2 11.2Z" fill="url(#wi-store-a)"/>
    <path d="M5.4 8.9h21.2a2.8 2.8 0 0 1 2.7 2.8l-.2 1.7H5.4V8.9Z" fill="#a9dcff" opacity=".5"/>
    <g fill="#fff"><rect x="11.3" y="15.6" width="4.1" height="4.1" rx=".8"/><rect x="16.6" y="15.6" width="4.1" height="4.1" rx=".8"/><rect x="11.3" y="20.8" width="4.1" height="4.1" rx=".8"/><rect x="16.6" y="20.8" width="4.1" height="4.1" rx=".8"/></g>`,

  photos: `<defs>
      <linearGradient id="wi-photos-a" x1="4" y1="4" x2="28" y2="29" gradientUnits="userSpaceOnUse"><stop stop-color="#66c2ff"/><stop offset="1" stop-color="#1e6fe8"/></linearGradient>
      <clipPath id="wi-photos-c"><rect x="3" y="4.5" width="26" height="23" rx="5"/></clipPath>
    </defs>
    <rect x="3" y="4.5" width="26" height="23" rx="5" fill="url(#wi-photos-a)"/>
    <circle cx="10.4" cy="11.4" r="2.6" fill="#ffe27a"/>
    <g clip-path="url(#wi-photos-c)">
      <path d="M4 25.4 12.6 15.6l4.8 5.6 3.4-3.7 7 8.2H4Z" fill="#fff"/>
      <path d="M13.8 25.4 19 19l5.2 6.4H13.8Z" fill="#cfe7ff" opacity=".72"/>
    </g>`,

  settings: `<defs>
      <linearGradient id="wi-set-a" x1="6" y1="3" x2="26" y2="29" gradientUnits="userSpaceOnUse"><stop stop-color="#74caff"/><stop offset="1" stop-color="#1c6be6"/></linearGradient>
    </defs>
    <circle cx="16" cy="16" r="10.6" fill="none" stroke="url(#wi-set-a)" stroke-width="5.2" stroke-dasharray="4.05 4.28"/>
    <circle cx="16" cy="16" r="9.3" fill="url(#wi-set-a)"/>
    <circle cx="16" cy="16" r="4.4" fill="#0c2352"/>
    <circle cx="16" cy="16" r="4.3" fill="none" stroke="#d9eeff" stroke-width="1.7" opacity=".92"/>`,

  notepad: `<defs>
      <linearGradient id="wi-note-a" x1="7" y1="4" x2="25" y2="29" gradientUnits="userSpaceOnUse"><stop stop-color="#63bcff"/><stop offset="1" stop-color="#2170e6"/></linearGradient>
    </defs>
    <rect x="6.5" y="4" width="19" height="24.5" rx="3.4" fill="url(#wi-note-a)"/>
    <path d="M6.5 7.4A3.4 3.4 0 0 1 9.9 4h12.2a3.4 3.4 0 0 1 3.4 3.4v2.6h-19V7.4Z" fill="#9ce6ff" opacity=".72"/>
    <g fill="none" stroke="#fff" stroke-width="1.9" stroke-linecap="round" opacity=".94"><path d="M10.8 14.2h10.4M10.8 18.2h10.4M10.8 22.2h6.6"/></g>
    <g fill="#e9f7ff"><circle cx="10.6" cy="6.6" r=".95"/><circle cx="14.1" cy="6.6" r=".95"/><circle cx="17.6" cy="6.6" r=".95"/><circle cx="21.1" cy="6.6" r=".95"/></g>`,

  calc: `<defs>
      <linearGradient id="wi-calc-a" x1="7" y1="3" x2="25" y2="29" gradientUnits="userSpaceOnUse"><stop stop-color="#62b9ff"/><stop offset="1" stop-color="#1e6be4"/></linearGradient>
    </defs>
    <rect x="6" y="3" width="20" height="26" rx="4" fill="url(#wi-calc-a)"/>
    <rect x="9.4" y="6.6" width="13.2" height="5.2" rx="1.6" fill="#eef8ff"/>
    <g fill="#fff" opacity=".95"><rect x="9.6" y="14.4" width="3.6" height="3.1" rx=".9"/><rect x="14.2" y="14.4" width="3.6" height="3.1" rx=".9"/><rect x="18.8" y="14.4" width="3.6" height="3.1" rx=".9"/><rect x="9.6" y="18.8" width="3.6" height="3.1" rx=".9"/><rect x="14.2" y="18.8" width="3.6" height="3.1" rx=".9"/><rect x="18.8" y="18.8" width="3.6" height="3.1" rx=".9"/><rect x="9.6" y="23.2" width="8.2" height="3.1" rx=".9"/><rect x="18.8" y="23.2" width="3.6" height="3.1" rx=".9"/></g>`,

  terminal: `<rect x="3.5" y="5" width="25" height="22" rx="4.6" fill="#0f1b36"/>
    <rect x="4" y="5.5" width="24" height="21" rx="4.1" fill="none" stroke="#4b78cc" stroke-opacity=".55"/>
    <path d="M9 11.4 13.8 15.7 9 20" fill="none" stroke="#fff" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round"/>
    <path d="M16.6 20.4h6.2" fill="none" stroke="#7fe3ff" stroke-width="2.4" stroke-linecap="round"/>`,

  music: `<defs>
      <linearGradient id="wi-music-a" x1="6" y1="4" x2="26" y2="28" gradientUnits="userSpaceOnUse"><stop stop-color="#52f0ab"/><stop offset="1" stop-color="#10a877"/></linearGradient>
    </defs>
    <circle cx="16" cy="16" r="12.8" fill="url(#wi-music-a)"/>
    <path d="M13.4 21.8V11.2l8.4-2.1v10.6" fill="none" stroke="#fff" stroke-width="2.3" stroke-linejoin="round"/>
    <circle cx="11.1" cy="21.9" r="2.7" fill="#fff"/><circle cx="19.5" cy="19.8" r="2.7" fill="#fff"/>`,

  security: `<defs>
      <linearGradient id="wi-sec-a" x1="16" y1="3" x2="16" y2="29" gradientUnits="userSpaceOnUse"><stop stop-color="#68c2ff"/><stop offset="1" stop-color="#1e66e2"/></linearGradient>
    </defs>
    <path d="M16 3 5.8 6.9v8.4c0 5.9 4.1 10.4 10.2 13.6 6.1-3.2 10.2-7.7 10.2-13.6V6.9L16 3Z" fill="url(#wi-sec-a)"/>
    <path d="m10.8 15.8 3.6 3.6 6.8-7.2" fill="none" stroke="#fff" stroke-width="2.8" stroke-linecap="round" stroke-linejoin="round"/>`,

  user: `<defs>
      <linearGradient id="wi-user-a" x1="5" y1="4" x2="27" y2="28" gradientUnits="userSpaceOnUse"><stop stop-color="#86d3ff"/><stop offset="1" stop-color="#2f7bf2"/></linearGradient>
    </defs>
    <circle cx="16" cy="16" r="13" fill="url(#wi-user-a)"/>
    <circle cx="16" cy="12.6" r="4.3" fill="#eef7ff"/>
    <path d="M7.4 25.6c1.7-4.3 5-6.5 8.6-6.5s6.9 2.2 8.6 6.5A12.6 12.6 0 0 1 16 28.8a12.6 12.6 0 0 1-8.6-3.2Z" fill="#eef7ff"/>`,

  power: `<path d="M16 4.2v11.2" fill="none" stroke="currentColor" stroke-width="2.6" stroke-linecap="round"/>
    <path d="M9.8 8.2a9.6 9.6 0 1 0 12.4 0" fill="none" stroke="currentColor" stroke-width="2.6" stroke-linecap="round"/>`,

  chevronUp: `<path d="m7 18.5 9-8.5 9 8.5" fill="none" stroke="currentColor" stroke-width="2.6" stroke-linecap="round" stroke-linejoin="round"/>`,
  chevronDown: `<path d="m7 13.5 9 8.5 9-8.5" fill="none" stroke="currentColor" stroke-width="2.6" stroke-linecap="round" stroke-linejoin="round"/>`,
  chevronRight: `<path d="m12 6.5 8.5 9-8.5 9" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round"/>`,
  back: `<path d="M19.5 6.5 11 15.5l8.5 9" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round"/>`,

  wifi: `<g fill="none" stroke="currentColor" stroke-width="2.5" stroke-linecap="round">
      <path d="M4.4 12.2a16.4 16.4 0 0 1 23.2 0"/>
      <path d="M8.6 16.7a10.5 10.5 0 0 1 14.8 0"/>
      <path d="M12.8 21.1a4.6 4.6 0 0 1 6.4 0"/>
    </g>
    <circle cx="16" cy="25.3" r="1.8" fill="currentColor"/>`,

  volume: `<path d="M5 12.6h4.4l5.6-4.8v16.4l-5.6-4.8H5a1.2 1.2 0 0 1-1.2-1.2v-4.4A1.2 1.2 0 0 1 5 12.6Z" fill="currentColor"/>
    <path d="M19.4 11.2a6.6 6.6 0 0 1 0 9.6M22.8 8a11.2 11.2 0 0 1 0 16" fill="none" stroke="currentColor" stroke-width="2.3" stroke-linecap="round"/>`,

  bell: `<path d="M16 4.4c-4.6 0-8 3.4-8 8.2v4.2l-2.4 3.4a.9.9 0 0 0 .7 1.4h19.4a.9.9 0 0 0 .7-1.4L24 16.8v-4.2c0-4.8-3.4-8.2-8-8.2Z" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linejoin="round"/>
    <path d="M13 24.6a3.2 3.2 0 0 0 6 0" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round"/>`,

  lock: `<rect x="7.5" y="14" width="17" height="13" rx="3" fill="none" stroke="currentColor" stroke-width="2.3"/>
    <path d="M11 14v-3.4a5 5 0 0 1 10 0V14" fill="none" stroke="currentColor" stroke-width="2.3"/>`,
  restart: `<path d="M25 16a9 9 0 1 1-2.6-6.4" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round"/>
    <path d="M23.6 4.6v6h-6" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round"/>`,
  signout: `<path d="M14 6H8.4A2.4 2.4 0 0 0 6 8.4v15.2A2.4 2.4 0 0 0 8.4 26H14" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round"/>
    <path d="M13 16h13M21.5 11.5 26 16l-4.5 4.5" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round"/>`,
  close: `<path d="M8 8l16 16M24 8 8 24" fill="none" stroke="currentColor" stroke-width="2.6" stroke-linecap="round"/>`,

  paint: `<defs>
      <linearGradient id="wi-paint-a" x1="16" y1="3" x2="16" y2="29" gradientUnits="userSpaceOnUse"><stop stop-color="#7fd0ff"/><stop offset="1" stop-color="#2368e6"/></linearGradient>
    </defs>
    <path d="M16 3.6C8.8 3.6 3.4 8.6 3.4 15c0 6.1 5 11 11.3 11 1.9 0 3.2-1.2 3.2-2.8 0-.8-.3-1.4-.6-2-.3-.6-.5-1.1-.5-1.7 0-1.4 1.1-2.4 2.7-2.4h2.2c3.1 0 5.4-2.2 5.4-5.4 0-4.5-4.8-8.1-11.7-8.1Z" fill="url(#wi-paint-a)"/>
    <circle cx="9.4" cy="13.2" r="1.9" fill="#ffe27a"/><circle cx="13.6" cy="8.9" r="1.9" fill="#ff9bb5"/><circle cx="19.4" cy="9.4" r="1.9" fill="#9df0cf"/><circle cx="21.4" cy="13.8" r="1.7" fill="#fff"/>`,

  apps: `<rect x="4" y="4" width="10.5" height="10.5" rx="2.6" fill="#63baff"/><rect x="17.5" y="4" width="10.5" height="10.5" rx="2.6" fill="#3b8ef5"/><rect x="4" y="17.5" width="10.5" height="10.5" rx="2.6" fill="#3b8ef5"/><rect x="17.5" y="17.5" width="10.5" height="10.5" rx="2.6" fill="#63baff"/>`,

  // Selos dos cartões de documentos recomendados (estilo Office / Galeria)
  word: `<rect x="3" y="5" width="26" height="22" rx="5" fill="#1a5fd0"/><rect x="3" y="5" width="14.5" height="22" rx="5" fill="#2b79ec"/><path d="m7.6 11.4 2.2 9.2 2.5-6.8 2.5 6.8 2.2-9.2" fill="none" stroke="#fff" stroke-width="2.1" stroke-linecap="round" stroke-linejoin="round"/><g fill="#cfe2ff" opacity=".9"><rect x="19.6" y="10.4" width="6.6" height="1.9" rx=".9"/><rect x="19.6" y="15" width="6.6" height="1.9" rx=".9"/><rect x="19.6" y="19.6" width="6.6" height="1.9" rx=".9"/></g>`,
  powerpoint: `<rect x="3" y="5" width="26" height="22" rx="5" fill="#c43a17"/><rect x="3" y="5" width="14.5" height="22" rx="5" fill="#e8512a"/><path d="M8 11h4.4a3.6 3.6 0 0 1 0 7.2H10V22" fill="none" stroke="#fff" stroke-width="2.3" stroke-linecap="round" stroke-linejoin="round"/><circle cx="22.6" cy="16" r="4.2" fill="#ffd2c4" opacity=".9"/>`,
  excel: `<rect x="3" y="5" width="26" height="22" rx="5" fill="#0f7a44"/><rect x="3" y="5" width="14.5" height="22" rx="5" fill="#19a45c"/><path d="m8 11.2 6.4 9.6M14.4 11.2 8 20.8" fill="none" stroke="#fff" stroke-width="2.3" stroke-linecap="round"/><g fill="#c8f5dc" opacity=".9"><rect x="19.4" y="10.4" width="7" height="3.1" rx=".8"/><rect x="19.4" y="14.6" width="7" height="3.1" rx=".8"/><rect x="19.4" y="18.8" width="7" height="3.1" rx=".8"/></g>`,
  folder: `<defs>
      <linearGradient id="wi-fld-a" x1="6" y1="5" x2="26" y2="27" gradientUnits="userSpaceOnUse"><stop stop-color="#ffe58a"/><stop offset="1" stop-color="#f5a623"/></linearGradient>
    </defs>
    <path d="M2.8 8.3a3 3 0 0 1 3-3h6.4l3.1 3.2h10.9a3 3 0 0 1 3 3v13.2a3.3 3.3 0 0 1-3.3 3.3H6.1a3.3 3.3 0 0 1-3.3-3.3V8.3Z" fill="url(#wi-fld-a)"/>
    <path d="M2.8 13.4h26.4v10.9a3.3 3.3 0 0 1-3.3 3.3H6.1a3.3 3.3 0 0 1-3.3-3.3V13.4Z" fill="#f7b944" opacity=".55"/>`,
  file: `<defs><linearGradient id="wi-file-a" x1="8" y1="3" x2="24" y2="29" gradientUnits="userSpaceOnUse"><stop stop-color="#7fb9ff"/><stop offset="1" stop-color="#2f6fe0"/></linearGradient></defs>
    <path d="M8.4 3.6h10.2l7 7v14.6a3.2 3.2 0 0 1-3.2 3.2H9.6a3.2 3.2 0 0 1-3.2-3.2V6.8a3.2 3.2 0 0 1 2-3.2Z" fill="url(#wi-file-a)"/>
    <path d="M18.6 3.6v4.6a2.4 2.4 0 0 0 2.4 2.4H25.6" fill="#bcdcff"/>
    <g fill="none" stroke="#eaf4ff" stroke-width="1.9" stroke-linecap="round"><path d="M11.4 15.6h8.4M11.4 19.4h8.4M11.4 23.2h5.2"/></g>`,
  pdf: `<rect x="4" y="3.6" width="24" height="24.8" rx="5.5" fill="#d63a2f"/><rect x="4" y="3.6" width="24" height="24.8" rx="5.5" fill="none" stroke="#ff9a8f" stroke-opacity=".55"/><text x="16" y="20.4" text-anchor="middle" font-family="Segoe UI, Arial, sans-serif" font-size="8.6" font-weight="700" fill="#fff">PDF</text>`,
  archive: `<defs><linearGradient id="wi-arc-a" x1="6" y1="6" x2="26" y2="27" gradientUnits="userSpaceOnUse"><stop stop-color="#ffd985"/><stop offset="1" stop-color="#dd8f1e"/></linearGradient></defs>
    <rect x="4" y="11" width="24" height="16" rx="3.4" fill="url(#wi-arc-a)"/>
    <rect x="3" y="7" width="26" height="6.2" rx="2.4" fill="#ffe7a8"/>
    <rect x="13.2" y="14.6" width="5.6" height="8.4" rx="1.8" fill="#fff" opacity=".92"/>`,
};

export function hasWinIcon(name) {
  return Object.prototype.hasOwnProperty.call(ICONS, name);
}

let _wiSeq = 0;

export function winIcon(name, size = 24, extraClass = '') {
  let body = ICONS[name] || ICONS.apps || '';
  if (body.indexOf('id="wi-') >= 0) {
    // Cada instância recebe ids próprios para os gradientes (evita ids duplicados no DOM).
    _wiSeq += 1;
    const suffix = `-${_wiSeq}`;
    body = body
      .replace(/id="(wi-[a-z0-9-]+)"/g, (m, id) => `id="${id}${suffix}"`)
      .replace(/url\(#(wi-[a-z0-9-]+)\)/g, (m, id) => `url(#${id}${suffix})`);
  }
  const cls = `wi wi-${name}${extraClass ? ` ${extraClass}` : ''}`;
  return `<svg class="${cls}" viewBox="0 0 32 32" width="${size}" height="${size}" aria-hidden="true" focusable="false">${body}</svg>`;
}
