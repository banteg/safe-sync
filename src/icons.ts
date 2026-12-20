import { html, svg } from 'lit-html'

const paths = {
  owners: 'M13 8a3.75 3.75 0 1 0-7.5 0 3.75 3.75 0 0 0 7.5 0ZM2.5 20v-1.4c0-3 3-4.6 6.75-4.6S16 15.6 16 18.6V20M16 4.6a3.5 3.5 0 0 1 0 6.8m2 3.3c2.3.9 3.5 2 3.5 4.1V20',
  proposers: 'M13 7.75A3.75 3.75 0 1 1 5.5 7.75 3.75 3.75 0 0 1 13 7.75ZM2.5 20v-1.4c0-3 3-4.6 6.75-4.6h1.25m1.5 6.5 1-3.75 6-6 2.75 2.75-6 6-3.75 1Z',
  braces: 'M9 3H7.5C6 3 5.5 4 5.5 5.5V9c0 1.5-1 2.5-3 3 2 .5 3 1.5 3 3v3.5C5.5 20 6 21 7.5 21H9M15 3h1.5C18 3 18.5 4 18.5 5.5V9c0 1.5 1 2.5 3 3-2 .5-3 1.5-3 3v3.5C18.5 20 18 21 16.5 21H15',
  cloud: 'M7 18.5h11a4.5 4.5 0 1 0-.5-9A6.25 6.25 0 0 0 5.25 9 4.85 4.85 0 0 0 7 18.5Z',
  lock: 'M6 10h12a2 2 0 0 1 2 2v7a2 2 0 0 1-2 2H6a2 2 0 0 1-2-2v-7a2 2 0 0 1 2-2Zm1.5 0V7a4.5 4.5 0 0 1 9 0v3M12 14v3',
  cube: 'm12 2 9 5v10l-9 5-9-5V7l9-5ZM3 7l9 5 9-5m-9 5v10',
  link: 'M10 13a4 4 0 0 0 6 0l3-3a4 4 0 0 0-6-6l-2 2 M14 11a4 4 0 0 0-6 0l-3 3a4 4 0 0 0 6 6l2-2',
  signature: 'm21 17-2.156-1.868A.5.5 0 0 0 18 15.5v.5a1 1 0 0 1-1 1h-2a1 1 0 0 1-1-1c0-2.545-3.991-3.97-8.5-4a1 1 0 0 0 0 5c4.153 0 4.745-11.295 5.708-13.5a2.5 2.5 0 1 1 3.31 3.284 M3 21h18',
  paste: 'M9 5H6a2 2 0 0 0-2 2v13h15V7a2 2 0 0 0-2-2h-2 M9 3h6v4H9z M8 12h7 M8 16h5',
  submit: 'M4 12h15 M13 6l6 6-6 6',
  info: 'M12 3a9 9 0 1 1 0 18 9 9 0 0 1 0-18z M12 11v5 M12 8h.01',
  check: 'm4 12 5 5L20 6',
  refresh: 'M20 5v5h-5 M19 10a7.5 7.5 0 1 0 .4 5',
  chain: 'm12 3 8 4-8 4-8-4z M4 12l8 4 8-4 M4 17l8 4 8-4',
  download: 'M12 4v11 M7 11l5 5 5-5 M5 20h14',
  plus: 'M12 5v14 M5 12h14',
  more: 'M5 11.5v1m7-1v1m7-1v1',
  down: 'm6 9 6 6 6-6',
  next: 'm9 6 6 6-6 6',
  back: 'M20 12H4m6-6-6 6 6 6',
  close: 'm6 6 12 12M6 18 18 6',
  minus: 'M5 12h14',
  swap: 'M3 7h17l-4-4M21 17H4l4 4',
  undo: 'M3 9h11a6 6 0 0 1 0 12h-2M8 4 3 9l5 5',
  trash: 'M3 6h18M9 6V3h6v3M5 6l1 13a2 2 0 0 0 2 2h8a2 2 0 0 0 2-2l1-13M10 10v7m4-7v7',
  upload: 'M12 16V4m-5 5 5-5 5 5M4 15v3a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2v-3',
  wallet: 'M20 8V6a2 2 0 0 0-2-2H5.5a2.5 2.5 0 0 0 0 5H20a1 1 0 0 1 1 1v8a2 2 0 0 1-2 2H6a3 3 0 0 1-3-3V6.5M21 13h-4a1.5 1.5 0 0 0 0 3h4',
  disconnect: 'M9 4H5a2 2 0 0 0-2 2v12a2 2 0 0 0 2 2h4m-1-8h13l-4-4m4 4-4 4',
  settings: 'M9.3 4.5 10 2h4l.7 2.5 2 .9 2.4-.8 2 3.5-1.9 1.8v4.2l1.9 1.8-2 3.5-2.4-.8-2 .9L14 22h-4l-.7-2.5-2-.9-2.4.8-2-3.5 1.9-1.8V9.9L2.9 8.1l2-3.5 2.4.8z M15.3 12a3.3 3.3 0 1 1-6.6 0 3.3 3.3 0 1 1 6.6 0',
  search: 'M18 10.5a7.5 7.5 0 1 1-15 0 7.5 7.5 0 0 1 15 0M16 16l5 5',
  edit: 'm15 5 4 4M4 20l4.4-.9 12-12a2.85 2.85 0 0 0-4-4l-12 12L4 20z',
  alert: 'm10.23 4.3-8.1 14A1.8 1.8 0 0 0 3.7 21h16.6a1.8 1.8 0 0 0 1.57-2.7l-8.1-14a2.04 2.04 0 0 0-3.54 0M12 9v4m0 4v.1',
  sun: 'M17 12a5 5 0 1 1-10 0 5 5 0 1 1 10 0M12 2v2m0 16v2M2 12h2m16 0h2M5 5l1.5 1.5m11 11L19 19M5 19l1.5-1.5m11-11L19 5',
  moon: 'M20.7 14A9 9 0 0 1 10 3.3 9 9 0 1 0 20.7 14Z',
  system: 'M3 5a1 1 0 0 1 1-1h16a1 1 0 0 1 1 1v11a1 1 0 0 1-1 1H4a1 1 0 0 1-1-1zM12 17v3m-4 0h8',
  eye: 'M2 12s4-7 10-7 10 7 10 7-4 7-10 7S2 12 2 12ZM15 12a3 3 0 1 1-6 0 3 3 0 1 1 6 0',
  hidden: 'm3 3 18 18M9 5.5q7-2.5 13 6.5a19 19 0 0 1-3 4M6 6.9a16 16 0 0 0-4 5.1s4 7 10 7q3 0 5-1.6M10 10a3 3 0 0 0 4 4',
  fingerprint: 'M3 10a9 9 0 0 1 17.6-.7M3 16l.5-1.5M6 19c1.8-3 1-6 1.6-8.2a4.6 4.6 0 0 1 9 1c0 3.4-.4 6.5-1.6 9.2M10 21c1.6-3 2-6.5 2-9M21 13c0 2-.3 4-.8 5',
  external: 'M6 18 18 6M7 6h11v11',
  clock: 'M21 12a9 9 0 1 1-18 0 9 9 0 1 1 18 0M12 7v5l3 2',
  copy: 'M10 8h9q2 0 2 2v9q0 2-2 2h-9q-2 0-2-2v-9q0-2 2-2ZM16 8V5q0-2-2-2H5q-2 0-2 2v9q0 2 2 2h3',
}
export function icon(name: keyof typeof paths) {
  return html`<svg class="icon" viewBox="0 0 24 24" aria-hidden="true"><path d=${paths[name]}/></svg>`
}
/** A small, stable visual cue for distinguishing addresses. Always paired with the address itself. */
export function avatar(address: string) {
  const seed = address.toLowerCase().slice(2)
  const tone = parseInt(seed.slice(-3), 16) % 360
  let d = ''
  for (let y = 0; y < 5; y++) for (let x = 0; x < 5; x++) {
    const v = parseInt(seed[y * 3 + Math.min(x, 4 - x)], 16)
    if (v & 1) d += `M${x + 1} ${y + 1}h1v1h-1Z`
  }
  return svg`<svg class="avatar" aria-hidden="true" viewBox="0 0 7 7" style=${`--hue:${tone}`}><path d=${d}/></svg>`
}
