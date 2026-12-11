// Wizard shell: step navigation, busy overlay, error banner, map.
import { getCore } from '../engine/core';
import { createBrowserDb } from '../geo/db-browser';
import { GeoPipeline } from '../geo/pipeline';
import { startEngine } from '../worker/client';
import { type Ctx, defaultCfg } from './ctx';
import { aboutControl, localBadge, startOverControl } from './about';
import { button, clear, h, setPrimary, type WaButton } from './dom';
import { errorNote } from './errors';
import { MapView } from './map';
import { RIVER_MUTED } from './palette';
import { type Step, stepResults } from './step';
import { indexStep, priorityStep, exportStep } from './steps-analysis';
import { dataStep } from './steps-data';
import { barriersStep, buildStep, pruneStep, riversStep } from './steps-geo';

const STEPS: Step[] = [dataStep, riversStep, pruneStep, barriersStep, buildStep, indexStep, priorityStep, exportStep];
/** Steps that "run all" goes through, in order. */
/** From this step on the network exists: anything before it invalidates it. */
const BUILD = STEPS.findIndex((s) => s.id === 'build');

export async function startApp(root: HTMLElement): Promise<void> {
  const debug = new URLSearchParams(location.search).has('debug');
  const status = h('span', { class: 'status' }, 'Starting…');
  const nav = h('nav', { class: 'steps', 'aria-label': 'Steps' });
  const title = h('h2');
  const msg = h('div', { class: 'msg', role: 'alert' });
  const body = h('div', { class: 'step-body' });
  const mapEl = h('div', { class: 'map', role: 'region', 'aria-label': 'Map' });
  const emptyTitle = h('strong', {}, 'No river network loaded');
  const emptyText = h('span', {}, 'Load the example or your own layers in step 1.');
  const mapEmpty = h('div', { class: 'map-empty' }, emptyTitle, emptyText);
  mapEl.append(mapEmpty);
  const busy = h('div', { class: 'busy', hidden: true }, h('div', { class: 'spinner' }), h('span', { class: 'busy-text' }));
  // persistent live region: a hidden-to-visible overlay is not reliably announced
  const live = h('div', { class: 'sr-only', role: 'status', 'aria-live': 'polite' });
  const boot = h('p', { class: 'boot', role: 'status' }, h('span', { class: 'spinner small', 'aria-hidden': 'true' }), h('span', { class: 'boot-text' }, 'Loading the engine…'));
  const about = aboutControl();
  const startOver = startOverControl();
  // start over only means something once data is loaded
  const drawStartOver = () => { startOver.button.hidden = !ctx.done[0]; };
  const deskNote = h('p', { class: 'desk-note' }, 'Best on screens wider than 900 px.');
  // where this step stands: not run, a result waiting for the user's Next, or done
  const stateEl = h('p', { class: 'stepstate', role: 'status', hidden: true });
  // the confirm button of a step stays fixed under the scrolling content
  const foot = h('div', { class: 'panel-foot', hidden: true });
  const runProxy = button('', () => body.querySelector<WaButton>('[data-run]')?.click());
  const nextProxy = button('', () => body.querySelector<WaButton>('.next wa-button')?.click());
  const scroller = h('div', { class: 'panel-scroll' }, deskNote, title, stateEl, msg, body);
  // the loading line sits under the content: when it goes, nothing above it moves
  const panel = h('main', { class: 'panel' }, scroller, boot, foot);
  const syncPhase = () => {
    const i = current;
    const phase = ctx.done[i] ? 'done' : stepResults.has(i) ? 'result' : 'ready';
    const runs = body.querySelectorAll<WaButton>('[data-run]');
    panel.dataset.phase = phase;
    // an empty map says why: no data yet, or this step has nothing to draw until it is run
    const emptyMap = i === 0 ? !ctx.done[0] : !stepResults.has(i) && !map.hasBase;
    mapEmpty.hidden = !emptyMap;
    emptyTitle.textContent = i === 0 ? 'No river network loaded' : 'Nothing to draw yet';
    emptyText.textContent = i === 0 ? 'Load the example or your own layers in step 1.' : 'Run this step to see it on the map.';
    const next = ctx.stepTitle(i + 1);
    const text =
      phase === 'done' ? 'Done' : phase === 'result' ? 'Result ready'
      : i === 0 ? 'No data loaded' : 'Not run';
    stateEl.hidden = STEPS[i].id === 'export' || (phase === 'ready' && !runs.length);
    if (stateEl.textContent !== text) stateEl.textContent = text;
    // the step's own action buttons are hidden in the content; the footer holds the ones the user presses
    const origin = body.querySelector<WaButton>('.next wa-button');
    const runBtns = current === 0 ? [] : [...runs];
    const run = runBtns.length === 1 ? runBtns[0] : null;
    panel.toggleAttribute('data-proxy', !!run);
    // a run button stays the main action until it has a result; then "Next" takes over
    // (the Data step sets its own: the example or the user's files, whichever is ready)
    if (current !== 0) for (const b of runs) setPrimary(b, phase === 'ready');
    const mirror = (proxy: WaButton, src: WaButton | null, primary: boolean) => {
      if (!src) return;
      if (proxy.textContent !== src.textContent) proxy.textContent = src.textContent;
      proxy.disabled = src.disabled;
      setPrimary(proxy, primary);
    };
    mirror(runProxy, run, phase === 'ready');
    mirror(nextProxy, origin, true);
    const shown = [run ? runProxy : null, origin ? nextProxy : null].filter((x): x is WaButton => !!x);
    if (shown.length !== foot.children.length || shown.some((x, k) => foot.children[k] !== x)) foot.replaceChildren(...shown);
    foot.hidden = !shown.length;
  };
  new MutationObserver(syncPhase).observe(body, { childList: true, subtree: true, attributes: true, attributeFilter: ['disabled'] });
  root.append(
    h('header', {}, h('h1', {}, 'rc', h('span', {}, '-web')), h('span', { class: 'tag' }, 'river connectivity in your browser'), status, h('div', { class: 'hdr-tools' }, localBadge(), startOver.button, about.button)),
    about.pop,
    startOver.pop,
    h('div', { class: 'layout' }, nav, panel, mapEl),
    busy,
    live,
  );

  const loader = (m: string) => {
    status.textContent = m;
    (boot.querySelector('.boot-text') as HTMLElement).textContent = m;
  };
  const map = new MapView(mapEl);
  // The engine loads in the background; step 1 is on screen at once, inert until it is ready.
  const booting = Promise.all([createBrowserDb(loader), getCore(), startEngine()]);

  let current = -1;
  const outputs: (string | undefined)[] = STEPS.map(() => undefined);
  const ctx: Ctx = {
    // db, geo and engine are filled in once `booting` resolves; nothing reads them before that
    ...({} as Pick<Ctx, 'db' | 'geo' | 'engine'>),
    map,
    cfg: defaultCfg(),
    results: {},
    done: STEPS.map(() => false),
    accepted: new Set(),
    debug,
    goto: (i) => void render(i),
    completed(i) {
      ctx.done[i] = true;
      queueMicrotask(syncPhase);
      if (i === 0) {
        void map.setBase(null); // new data: the old network no longer applies
        ctx.accepted.clear();
      }
      dropAfter(i);
    },
    setOutput(i, text) {
      outputs[i] = text;
      syncPhase();
      drawNav();
    },
    setBase: (data) => map.setBase(data, RIVER_MUTED),
    invalidate(i) {
      ctx.done[i] = false;
      queueMicrotask(syncPhase);
      dropAfter(i);
    },
    stepTitle: (i) => STEPS[i]?.title ?? '',
    async run(label, fn) {
      msg.replaceChildren();
      (busy.querySelector('.busy-text') as HTMLElement).textContent = `${label}…`;
      live.textContent = `${label}…`;
      busy.hidden = false;
      await new Promise((r) => requestAnimationFrame(() => setTimeout(r, 0)));
      try {
        return await fn();
      } catch (e) {
        console.error(e);
        msg.replaceChildren(errorNote(e, label));
        msg.scrollIntoView({ block: 'nearest' });
        return undefined;
      } finally {
        busy.hidden = true;
        live.textContent = '';
      }
    },
    setStatus: loader,
  };

  function dropAfter(i: number): void {
    for (let j = i + 1; j < STEPS.length; j++) {
      ctx.done[j] = false;
      outputs[j] = undefined;
      stepResults.delete(j);
    }
    if (i < BUILD) {
      ctx.net = undefined;
      ctx.results = { snap: ctx.results.snap, damsInFile: ctx.results.damsInFile };
    }
    drawNav();
  }

  const unlocked = (i: number) => STEPS[i].needs.every((n) => ctx.done[n]);
  const lockedReason = (i: number) => `Finish ${STEPS[STEPS[i].needs.find((n) => !ctx.done[n]) ?? 0].title} first`;
  function drawNav(): void {
    clear(nav);
    STEPS.forEach((s, i) => {
      const b = h(
        'button',
        {
          type: 'button',
          class: ['step', i === current ? 'current' : '', ctx.done[i] ? 'done' : '', unlocked(i) ? '' : 'locked'].join(' ').trim(),
          'aria-disabled': unlocked(i) ? undefined : 'true',
          'aria-current': i === current ? 'step' : undefined,
          onClick: () => void render(i),
        },
        h('span', { class: 'n' }, String(i + 1)),
        h(
          'span',
          { class: 'lbl' },
          h('span', { class: 'name' }, s.title, ctx.done[i] ? h('span', { class: 'sr-only' }, ' (done)') : null),
          unlocked(i) ? (outputs[i] ? h('span', { class: 'out', title: outputs[i] }, outputs[i]) : null) : h('span', { class: 'out' }, lockedReason(i)),
        ),
      );
      nav.append(b);
    });
    nav.querySelector('.current')?.scrollIntoView({ inline: 'center', block: 'nearest' });
    drawStartOver();
  }

  async function render(i: number): Promise<void> {
    if (!unlocked(i)) {
      msg.replaceChildren(h('div', { class: 'note warn' }, lockedReason(i) + '.'));
      return;
    }
    current = i;
    drawNav();
    title.textContent = `${i + 1}. ${STEPS[i].title}`;
    msg.replaceChildren();
    mapEl.setAttribute('aria-label', `Map, step ${i + 1}: ${STEPS[i].title}. The panel lists the same results.`);
    deskNote.hidden = i !== 0; // said once, on the first step
    clear(body);
    scroller.scrollTop = 0;
    // a step's map layers belong to that step
    await map.clear();
    map.setLegend(null);
    try {
      await STEPS[i].render(ctx, body, i);
    } catch (e) {
      console.error(e);
      msg.replaceChildren(errorNote(e));
    }
    syncPhase();
    map.resize();
  }

  if (debug) (window as any).__rc = ctx;
  drawNav();
  body.inert = true;
  body.setAttribute('aria-busy', 'true');
  await render(0);
  const [db, core, engine] = await booting;
  ctx.db = db;
  ctx.geo = GeoPipeline.create(db, core);
  ctx.engine = engine;
  body.inert = false;
  body.removeAttribute('aria-busy');
  boot.remove();
  status.textContent = 'Ready';
}
