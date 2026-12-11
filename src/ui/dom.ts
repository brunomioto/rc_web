// Tiny DOM helpers (no framework).
import type { Table } from '../engine/types';

type Child = Node | string | number | null | undefined | false;

export function h<K extends keyof HTMLElementTagNameMap>(
  tag: K,
  attrs: Record<string, any> = {},
  ...children: (Child | Child[])[]
): HTMLElementTagNameMap[K] {
  const el = document.createElement(tag);
  for (const [k, v] of Object.entries(attrs)) {
    if (v === undefined || v === null || v === false) continue;
    if (k === 'class') el.className = v;
    else if (k === 'style' && typeof v === 'object') Object.assign(el.style, v);
    else if (k.startsWith('on') && typeof v === 'function') el.addEventListener(k.slice(2).toLowerCase(), v);
    else if (k in el && k !== 'list') (el as any)[k] = v;
    else el.setAttribute(k, v === true ? '' : String(v));
  }
  for (const c of children.flat()) {
    if (c === null || c === undefined || c === false) continue;
    el.append(c instanceof Node ? c : String(c));
  }
  return el;
}

export function clear(el: Element): void {
  while (el.firstChild) el.removeChild(el.firstChild);
}

export function fmt(x: unknown, digits = 6): string {
  if (x === null || x === undefined) return '';
  if (typeof x === 'number') {
    if (Number.isNaN(x)) return 'NA';
    if (Number.isInteger(x)) return String(x);
    const a = Math.abs(x);
    return a !== 0 && (a < 1e-3 || a >= 1e7) ? x.toExponential(digits - 1) : Number(x.toPrecision(digits)).toString();
  }
  return String(x);
}

/** Like fmt, but never scientific notation: for numbers a reader compares at a glance (percentages, legends). */
export function fmtPlain(x: unknown, digits = 3): string {
  if (typeof x !== 'number' || !Number.isFinite(x) || Number.isInteger(x) || x === 0) return fmt(x, digits);
  const dec = Math.min(12, Math.max(0, digits - 1 - Math.floor(Math.log10(Math.abs(x)))));
  return x.toFixed(dec).replace(/\.?0+$/, '');
}

/** Whole numbers with a thin space between thousands (4 985): the one count format of the UI (non-breaking space). */
export function fmtCount(n: number): string {
  return Math.round(n).toLocaleString('en-US').replace(/,/g, '\u00a0');
}

/** Lengths for reading, not for checking: one decimal and the same thousands space (12 345.6). */
export function fmtLen(x: number): string {
  return x.toLocaleString('en-US', { maximumFractionDigits: 1 }).replace(/,/g, '\u00a0');
}

export interface TableOptions {
  limit?: number;
  /** Header text per column; columns without an entry show their name. */
  labels?: Record<string, string>;
  digits?: number;
  /** Optional per-cell class (for example a severity colour). */
  cellClass?: (col: string, value: unknown, row: number) => string | undefined;
  onRowClick?: (row: number) => void;
  /** Columns holding fractions, shown as percentages (the header says so). */
  percent?: string[];
  /** Do not print the "Showing N of M rows" note. */
  quiet?: boolean;
}

/** Renders rows of a columnar table (first `limit` rows). */
export function tableEl(t: Table, columns: string[], o: TableOptions = {}): HTMLElement {
  const n = columns.length ? t[columns[0]].length : 0;
  const limit = Math.min(n, o.limit ?? 200);
  const thead = h('thead', {}, h('tr', {}, columns.map((c) => h('th', {}, `${o.labels?.[c] ?? c}${o.percent?.includes(c) ? ' (%)' : ''}`))));
  const tbody = h('tbody');
  for (let i = 0; i < limit; i++) {
    tbody.append(
      h(
        'tr',
        { onClick: o.onRowClick ? () => o.onRowClick!(i) : undefined, class: o.onRowClick ? 'clickable' : '' },
        columns.map((c) => {
          const v = (t[c] as any)[i];
          return h('td', { class: [typeof v === 'number' ? 'num' : '', o.cellClass?.(c, v, i) ?? ''].join(' ').trim() }, o.percent?.includes(c) && typeof v === 'number' ? fmtPlain(v * 100, o.digits ?? 4) : fmt(v, o.digits));
        }),
      ),
    );
  }
  const wrap = h('div', { class: 'table-wrap' }, h('table', {}, thead, tbody));
  if (n > limit && !o.quiet) wrap.append(h('p', { class: 'muted' }, `Showing ${limit} of ${n} rows. Export the CSV for all of them.`));
  return wrap;
}

export function toCsv(t: Table, columns = Object.keys(t)): string {
  const n = columns.length ? t[columns[0]].length : 0;
  const esc = (v: unknown) => {
    if (v === null || v === undefined || (typeof v === 'number' && Number.isNaN(v))) return '';
    const s = typeof v === 'number' ? String(v) : String(v);
    return /[",\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
  };
  const lines = [columns.join(',')];
  for (let i = 0; i < n; i++) lines.push(columns.map((c) => esc((t[c] as any)[i])).join(','));
  return lines.join('\n') + '\n';
}

export function download(filename: string, content: string | Uint8Array, mime = 'text/csv'): void {
  const url = URL.createObjectURL(new Blob([content as BlobPart], { type: typeof content === 'string' ? `${mime};charset=utf-8` : mime }));
  const a = h('a', { href: url, download: filename });
  document.body.append(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

export type WaButton = HTMLElementTagNameMap['wa-button'];
export type WaSelect = HTMLElementTagNameMap['wa-select'];
export type WaInput = HTMLElementTagNameMap['wa-input'];

/**
 * A labelled form row. A Web Awesome control takes the label and hint itself (it wires them for
 * screen readers); anything else gets them around it.
 */
export function field(label: string, input: HTMLElement, hint?: string): HTMLElement {
  if (['wa-input', 'wa-select', 'wa-textarea'].includes(input.localName)) {
    Object.assign(input, { label, hint: hint ?? '' });
    return h('div', { class: 'field' }, input);
  }
  // a <label> would forward its clicks to the first control inside it: only a native one may sit there
  const tag = input instanceof HTMLInputElement || input instanceof HTMLTextAreaElement ? 'label' : 'div';
  return h(tag, { class: 'field' }, h('span', { class: 'label' }, label), input, hint ? h('small', { class: 'muted' }, hint) : null);
}

/** A button: `primary` is the one action of its block (brand fill), `danger` a destructive one (outlined, error colour), the others are outlined. */
export function button(label: string, onClick: (() => unknown) | null, o: { primary?: boolean; danger?: boolean; attrs?: Record<string, any> } = {}): WaButton {
  return h(
    'wa-button',
    { variant: o.danger ? 'danger' : o.primary ? 'brand' : 'neutral', appearance: o.primary ? 'accent' : 'outlined', size: 's', ...o.attrs, onClick: onClick ?? undefined },
    label,
  );
}

/**
 * A file picker: the native input stays hidden (its button cannot take our type), a Web Awesome
 * button opens it, and a muted line names the chosen files.
 */
export function fileInput(label: string, accept: string, onPick: (files: FileList) => void): { el: HTMLElement; input: HTMLInputElement; reset: () => void } {
  const input = h('input', { type: 'file', multiple: true, hidden: true, accept, tabIndex: -1 });
  const name = h('span', { class: 'muted file-name' }, 'No file chosen');
  const pick = button('Choose files…', () => input.click(), { attrs: { 'aria-label': label } });
  input.addEventListener('change', () => {
    const files = input.files;
    name.textContent = files?.length ? [...files].map((f) => f.name).join(', ') : 'No file chosen';
    if (files?.length) onPick(files);
  });
  return { el: h('div', { class: 'file-pick' }, pick, name, input), input, reset: () => { input.value = ''; name.textContent = 'No file chosen'; } };
}

export function setPrimary(b: WaButton, primary: boolean): void {
  if (b.variant !== (primary ? 'brand' : 'neutral')) b.variant = primary ? 'brand' : 'neutral';
  if (b.appearance !== (primary ? 'accent' : 'outlined')) b.appearance = primary ? 'accent' : 'outlined';
}

export function option(value: string, text = value): HTMLElementTagNameMap['wa-option'] {
  return h('wa-option', { value }, text);
}

export function select(values: [string, string][] | string[], selected?: string, onChange?: (v: string) => void): WaSelect {
  const pairs = values.map((v) => (Array.isArray(v) ? v : [v, v]));
  // like a native select, nothing chosen means the first option
  const value = selected !== undefined && pairs.some(([v]) => v === selected) ? selected : pairs[0]?.[0];
  const el = h('wa-select', { size: 's' }, pairs.map(([v, t]) => option(v, t)));
  if (value !== undefined) el.value = value;
  if (onChange) el.addEventListener('change', () => onChange(String(el.value ?? '')));
  return el;
}

/** Parses a typed number, accepting a decimal comma or point; NaN when it is not a number. */
export function parseNum(text: string): number {
  const t = text.trim().replace(/\s/g, '').replace(',', '.');
  return t === '' || !/^[+-]?(\d+\.?\d*|\.\d+)(e[+-]?\d+)?$/i.test(t) ? NaN : Number(t);
}

/**
 * A text field for one number. It accepts "0,5" and "0.5" whatever the browser language is
 * (a native number field rejects the separator the locale does not use), keeps the arrow-key
 * stepping, and exposes `valueAsNumber` like a native one (NaN when empty or invalid).
 */
export function numberInput(value: number, o: { min?: number; max?: number; step?: number } = {}): WaInput & { readonly valueAsNumber: number } {
  const el = h('wa-input', { type: 'text', size: 's', inputmode: 'decimal', autocomplete: 'off', value: Number.isFinite(value) ? String(value) : '' }) as WaInput & { readonly valueAsNumber: number };
  Object.defineProperty(el, 'valueAsNumber', { get: () => parseNum(el.value ?? '') });
  const txt = () => el.value ?? '';
  const range = (n: number) => Math.min(o.max ?? Infinity, Math.max(o.min ?? -Infinity, n));
  const flag = () => {
    const n = parseNum(txt());
    const bad = txt().trim() !== '' && (!Number.isFinite(n) || n < (o.min ?? -Infinity) || n > (o.max ?? Infinity));
    el.setAttribute('aria-invalid', String(bad));
    el.title = bad ? `Enter a number${o.min !== undefined ? ` from ${o.min}` : ''}${o.max !== undefined ? ` to ${o.max}` : ''}.` : '';
  };
  el.addEventListener('input', flag);
  el.addEventListener('change', () => {
    // a finished edit: out-of-range values snap to the limit, text that is not a number is cleared
    const n = parseNum(txt());
    if (txt().trim() !== '' && !Number.isFinite(n)) el.value = '';
    else if (Number.isFinite(n) && range(n) !== n) {
      el.value = String(range(n));
      el.dispatchEvent(new Event('input', { bubbles: true }));
    }
    flag();
  });
  el.addEventListener('keydown', (e) => {
    if (e.key !== 'ArrowUp' && e.key !== 'ArrowDown') return;
    e.preventDefault();
    const step = o.step ?? 1;
    const cur = parseNum(txt());
    const next = range(+((Number.isFinite(cur) ? cur : (o.min ?? 0)) + (e.key === 'ArrowUp' ? step : -step)).toPrecision(12));
    el.value = String(next);
    el.dispatchEvent(new Event('input', { bubbles: true }));
    el.dispatchEvent(new Event('change', { bubbles: true }));
  });
  return el;
}
