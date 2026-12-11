// Header controls: the "about" facts (version, parity, privacy, citation) and "start over",
// as icon buttons that open small popovers, so they are always one click away.
import pkg from '../../package.json';
import { button, h } from './dom';
import { kv } from './step';

/** Line icons on a 24 px grid, drawn with the current text colour. */
const ICONS = {
  info: '<circle cx="12" cy="12" r="9"/><path d="M12 11v5.5"/><circle cx="12" cy="7.75" r="0.6" fill="currentColor"/>',
  restart: '<path d="M4 5v4.5h4.5"/><path d="M4.6 9.5A8 8 0 1 1 4 13"/>',
  lock: '<rect x="5" y="11" width="14" height="9" rx="2"/><path d="M8 11V8a4 4 0 0 1 8 0v3"/>',
};

export function icon(name: keyof typeof ICONS): HTMLElement {
  const el = h('span', { class: 'icon', 'aria-hidden': 'true' });
  el.innerHTML = `<svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" stroke-width="1.75" stroke-linecap="round" stroke-linejoin="round">${ICONS[name]}</svg>`;
  return el;
}

/** An icon button that toggles a popover panel under the header. */
function iconPopover(id: string, name: keyof typeof ICONS, label: string, content: HTMLElement): { button: HTMLButtonElement; pop: HTMLElement } {
  const pop = h('div', { id, class: 'hdr-pop', popover: 'auto', role: 'dialog', 'aria-label': label }, content);
  const button = h('button', { type: 'button', class: 'icon-btn', popovertarget: id, title: label, 'aria-label': label }, icon(name));
  return { button, pop };
}

export function aboutControl(): { button: HTMLButtonElement; pop: HTMLElement } {
  return iconPopover('about', 'info', 'About rc-web', h('div', {},
    h('h3', {}, `rc-web ${pkg.version}`),
    kv([
      ['Parity', 'Equal to rc2 and the original R package, relative tolerance 1e-10.'],
      ['Files', 'Stay in this tab. Nothing is uploaded.'],
      ['Cite', `rc-web ${pkg.version}, and the original R package for the method.`],
    ]),
  ));
}

/** "Start over": a confirmation in a popover, since it discards everything. */
export function startOverControl(): { button: HTMLButtonElement; pop: HTMLElement } {
  const keep = button('Keep working', () => r.pop.hidePopover());
  const r = iconPopover('start-over', 'restart', 'Start over', h('div', {},
    h('p', {}, 'Discard the data and every result?'),
    h('div', { class: 'buttons' }, keep, button('Discard', () => location.reload(), { danger: true })),
  ));
  r.pop.addEventListener('toggle', (e) => { if ((e as ToggleEvent).newState === 'open') keep.focus(); });
  return r;
}

/** "Local": the privacy promise, always visible. */
export function localBadge(): HTMLElement {
  return h('span', { class: 'local', title: 'Files stay in this tab; nothing is uploaded' }, icon('lock'), h('span', {}, 'local'));
}
