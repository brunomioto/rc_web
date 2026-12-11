// Step plumbing: every step renders its controls into a panel and, once run,
// keeps a summary and a map redraw function so that going back to the step
// shows the result again.
import { type Check, checkKey, isBlocking } from '../geo/pipeline';
import type { Ctx } from './ctx';
import { button, fmtCount, h, type WaButton } from './dom';

export interface StepResult {
  summary: HTMLElement;
  /** Redraws the map layers of the step. */
  redraw: () => Promise<void>;
}

export interface Step {
  id: string;
  title: string;
  /** Steps that must be done before this one can run. */
  needs: number[];
  render(ctx: Ctx, root: HTMLElement, index: number): void | Promise<void>;
}

export const stepResults = new Map<number, StepResult>();

/** Appends the stored summary of step `i` (if it is done) and redraws its map layers. */
export async function showStored(ctx: Ctx, root: HTMLElement, i: number): Promise<void> {
  const r = stepResults.get(i);
  if (!r || !ctx.done[i]) return;
  root.append(r.summary);
  await r.redraw();
}

/** The latest action started from a step, so that "run all" can wait for it. */
let pending: Promise<unknown> = Promise.resolve();
export const track = <T>(p: Promise<T>): Promise<T> => ((pending = p), p);
export const pendingRun = (): Promise<unknown> => pending;

export function runButton(label: string, onClick: () => unknown): WaButton {
  return button(label, () => void track(Promise.resolve(onClick())), { primary: true, attrs: { 'data-run': '' } });
}

/** Blocking checks the user has not accepted yet. */
export function pendingBlockers(ctx: Ctx, checks: Check[]): Check[] {
  // the bundled Ebro example is known: it has several outlets and one gap, and its results are checked against R
  if (ctx.cfg.data.isExample) return [];
  return checks.filter((c) => isBlocking(c) && !ctx.accepted.has(checkKey(c)));
}

/**
 * A run gives a result, never "done": the user confirms it with Next. A blocking check open at that
 * point stays in the way (see `nextButton`), so the state is the same either way.
 */
export function resultReady(ctx: Ctx, i: number): void {
  ctx.invalidate(i);
}

/**
 * "Next: <step>" button: confirms step `i` and opens the following one. With a blocking check open
 * (`checks`), the button is disabled and the only way on is "Continue anyway", which records the choice.
 */
export function nextButton(ctx: Ctx, i: number, checks: Check[] = []): HTMLElement {
  const blockers = pendingBlockers(ctx, checks);
  const go = () => { ctx.completed(i); ctx.goto(i + 1); };
  const label = `Next: ${ctx.stepTitle(i + 1)}`;
  if (!blockers.length) return h('div', { class: 'next' }, button(label, go, { primary: true }));
  // `.next` is hidden in the content and mirrored in the footer; the note and "Continue anyway" stay visible
  return h(
    'div',
    { class: 'gate' },
    h('p', { class: 'note stop', role: 'alert' }, h('b', {}, 'Stopped. '), 'Fix the data and read it again, or continue anyway; the export records the choice.'),
    button('Continue anyway', () => { for (const c of blockers) ctx.accepted.add(checkKey(c)); go(); }),
    h('div', { class: 'next' }, button(label, null, { primary: true, attrs: { disabled: true, title: 'Fix the problem above first' } })),
  );
}

export function kv(rows: [string, string | number][]): HTMLElement {
  return h(
    'dl',
    { class: 'kv' },
    rows.flatMap(([k, v]) => [h('dt', {}, k), h('dd', {}, typeof v === 'number' && Number.isInteger(v) ? fmtCount(v) : String(v))]),
  );
}

export function note(text: string, kind: 'info' | 'warn' | 'ok' = 'info'): HTMLElement {
  return h('p', { class: `note ${kind}` }, text);
}
