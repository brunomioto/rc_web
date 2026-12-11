// Steps 8-10: indices, barrier prioritisation and export.
import type { Barriers } from '../engine/dindex';
import type { IndexOptions } from '../engine/index';
import { NATURAL_PASS } from '../engine/network';
import { strCol, type Table } from '../engine/types';
import { hbars, histogram, percentileOf } from './charts';
import type { Ctx, IndexCfg } from './ctx';
import pkg from '../../package.json';
import { makeZip, type ZipEntry } from './zip';
import { button, download, field, fmt, fmtCount, fmtPlain, h, numberInput, select, tableEl, toCsv } from './dom';
import { errorNote } from './errors';
import { checkGolden } from './golden';
import { describeOptions, indexForm, toOptions } from './indexForm';
import { type Step, kv, nextButton, runButton, stepResults } from './step';
import { DAM, NATURAL, RIVER, RIVER_MUTED } from './palette';
import { parseWktPoint } from './steps-geo';

const ms = (t0: number) => Math.round(performance.now() - t0);
const pct = (x: number, digits = 3) => fmtPlain(x * 100, digits);

function colRange(a: ArrayLike<number>): [number, number] {
  let lo = Infinity;
  let hi = -Infinity;
  for (const x of Array.from(a)) {
    if (Number.isFinite(x)) {
      if (x < lo) lo = x;
      if (x > hi) hi = x;
    }
  }
  return lo <= hi ? [lo, hi] : [0, 1];
}

/** Names of the columns defined in the derived-weights box. */
function derivedNames(ctx: Ctx): string[] {
  return ctx.cfg.derived.split('\n').flatMap((l) => {
    const m = /^\s*([A-Za-z_][A-Za-z0-9_]*)\s*=/.exec(l);
    return m ? [m[1]] : [];
  });
}

/** Plain network on the map, so the map is never blank while a result is a table. */
async function drawNetwork(ctx: Ctx, color = RIVER): Promise<void> {
  const fc = ctx.results.nodesGeo;
  if (!fc) return;
  await ctx.map.clear();
  ctx.map.setLegend(null);
  await ctx.map.setData('nodes', 'line', fc, { color, width: 1.5 });
  await ctx.map.fitTo(fc);
}

function needNet(ctx: Ctx): NonNullable<Ctx['net']> {
  if (!ctx.net) throw new Error('Build the network first (step 5).');
  return ctx.net;
}

// ---- 8. indices -------------------------------------------------------------

interface Preset {
  id: string;
  label: string;
  /** One clause: what the index tells. */
  desc: string;
  apply(c: IndexCfg): void;
}

const PRESETS: Preset[] = [
  {
    id: 'dci',
    label: 'DCI',
    desc: 'Chance that a fish can swim between two random points of the river, past every dam.',
    apply: (c) => Object.assign(c, { type: 'full', useBarriers: true, direction: 'symmetric', kernel: 'none' }),
  },
  {
    id: 'dci-asym',
    label: 'DCI, direction-aware',
    desc: 'Like DCI, but a dam can block going up and going down by different amounts.',
    apply: (c) => Object.assign(c, { type: 'full', useBarriers: true, direction: 'asymmetric', kernel: 'none' }),
  },
  {
    id: 'pci',
    label: 'PCI (distance decay)',
    desc: 'Like DCI, but the chance of reaching a point falls with the distance to it.',
    apply: (c) => Object.assign(c, { type: 'full', useBarriers: true, direction: 'symmetric', kernel: 'exponential', kernelDirection: 'symmetric', param: 0.95 }),
  },
  {
    id: 'iic',
    label: 'Threshold (IIC-like)',
    desc: 'Two points count as connected only if they are closer than a set distance.',
    apply: (c) => Object.assign(c, { type: 'full', useBarriers: true, direction: 'symmetric', kernel: 'threshold', kernelDirection: 'symmetric', param: 25 }),
  },
];

/** What the chosen specification means, in plain words. */
function explain(c: IndexCfg): { name: string; what: string; barriers: string } {
  const w = c.weight.length === 1 && c.weight[0] === 'length' ? 'river length' : `the weight${c.weight.length > 1 ? 's' : ''} ${c.weight.join(', ')}`;
  const barriers = !c.useBarriers && c.type !== 'sum'
    ? 'Barriers are ignored. Only distance counts.'
    : c.direction === 'symmetric'
      ? 'Each barrier counts as ↑ × ↓ in both directions.'
      : 'Fish moving upstream face ↑; fish moving downstream face ↓.';
  if (c.type === 'sum') {
    return {
      name: 'Fragmentation sum (CAFI-like)',
      what: `Each dam cuts off a share of the habitat upstream, in ${w}: (1 − passability) × upstream weight ÷ largest weight. The index sums these shares, so higher means more fragmented. Natural barriers do not count.`,
      barriers,
    };
  }
  const base = `Pick two points of the river at random, in proportion to ${w}. `;
  if (c.kernel === 'exponential') {
    return { name: 'PCI', what: `${base}The index is the chance that one reaches the other. Each barrier on the way lowers it, and each unit of length multiplies it by ${fmt(c.kernelDirection === 'symmetric' ? c.param : c.paramU)}.`, barriers };
  }
  if (c.kernel === 'threshold') {
    return { name: 'Threshold index', what: `${base}They count as connected only if they are closer than ${fmt(c.kernelDirection === 'symmetric' ? c.param : c.paramD)} length units and no barrier blocks the way.`, barriers };
  }
  if (c.kernel === 'leptokurtic') {
    return { name: 'Leptokurtic dispersal index', what: `${base}The chance of reaching each other follows two Gaussians, one for stationary fish (scale ${fmt(c.sigmaStat)}, ${pct(c.p, 2)} % of fish) and one for mobile fish (scale ${fmt(c.sigmaMob)}).`, barriers };
  }
  return { name: 'DCI (Dendritic Connectivity Index)', what: `${base}The index is the chance that a fish swims from one to the other past every barrier between them. 100 % means no barrier blocks the way.`, barriers };
}

export const indexStep: Step = {
  id: 'index',
  title: 'Indices',
  needs: [4],
  async render(ctx, root, i) {
    const cfg = ctx.cfg.index;
    cfg.type = cfg.type === 'sum' ? 'sum' : 'full'; // per-reach values are always computed, for the map
    const presetRow = h('div', { class: 'presets', role: 'group', 'aria-label': 'Index presets' });
    const desc = h('p', { class: 'preset-desc' });
    const out = h('div', { class: 'results' });
    const adv = h('div');

    const drawPresets = () => {
      presetRow.replaceChildren(
        ...PRESETS.map((p) =>
          h('button', { type: 'button', class: `chip-btn${ctx.cfg.indexPreset === p.id ? ' on' : ''}`, 'aria-pressed': ctx.cfg.indexPreset === p.id, onClick: () => choose(p) }, p.label),
        ),
        ...(ctx.cfg.indexPreset === 'custom' ? [h('span', { class: 'badge' }, 'Custom settings')] : []),
        h('button', { type: 'button', class: 'link', onClick: () => openAdvanced() }, 'Adjust settings…'),
      );
      const p = PRESETS.find((x) => x.id === ctx.cfg.indexPreset);
      desc.textContent = p?.desc ?? 'Your own settings.';
    };
    const advDetails = h('details', { class: 'advanced' }, h('summary', {}, 'Advanced settings'), adv);
    // a changed setting recomputes, like pruning: the number on screen always matches the form
    let timer: ReturnType<typeof setTimeout> | undefined;
    const drawAdvanced = () =>
      adv.replaceChildren(
        indexForm(cfg, ctx.net, () => {
          ctx.cfg.indexPreset = 'custom';
          drawPresets();
          markStale();
          clearTimeout(timer);
          timer = setTimeout(() => void compute(), 400);
        }, { types: ['full', 'sum'], featured: derivedNames(ctx), showMode: true }),
      );
    // only opens the form: the preset becomes Custom when a setting really changes
    const openAdvanced = () => {
      advDetails.open = true;
      advDetails.scrollIntoView({ block: 'nearest' });
    };
    const choose = (p: Preset) => {
      p.apply(cfg);
      ctx.cfg.indexPreset = p.id;
      drawPresets();
      drawAdvanced();
      void compute();
    };

    // while a new result is on its way the old one stays, dimmed and labelled, never shown as current
    const markStale = () => {
      if (!ctx.results.index) return;
      out.classList.add('stale');
      out.setAttribute('aria-busy', 'true');
    };
    let run = 0;
    // `auto`: the first result, computed on opening; the step counts as done once the user acts on it
    const compute = async (auto = false) => {
      const mine = ++run;
      if (ctx.results.index && out.firstChild) markStale();
      else out.replaceChildren(h('p', { class: 'muted' }, 'Computing…'));
      try {
        needNet(ctx);
        const snap = structuredClone(cfg);
        const opts = toOptions(snap);
        const sum = cfg.type === 'sum';
        const main: IndexOptions = { ...opts, type: sum ? 'sum' : 'full' };
        const t0 = performance.now();
        // the reference state: dams open, natural barriers kept (when there are any)
        const natural = strCol(ctx.net!.edges, 'type').includes('natural');
        const [table, reach, baseline] = await Promise.all([
          ctx.engine.index(main),
          sum ? undefined : ctx.engine.index({ ...opts, type: 'reach', mode: cfg.mode }),
          // with no dispersal and no natural barrier the reference is exactly 1; otherwise compute it
          sum || !opts.connectivity
            ? Promise.resolve(null)
            : natural
              ? ctx.engine.index({ ...opts, type: 'full', connectivity: { ...opts.connectivity, ...NATURAL_PASS } })
              : opts.dispersal
                ? ctx.engine.index({ ...opts, type: 'full', connectivity: null })
                : Promise.resolve(null),
        ]);
        if (mine !== run) return; // a later change already asked for another result
        ctx.results.index = { opts: main, cfg: snap, table, reach, baseline, natural: natural && !sum && !!opts.connectivity, ms: ms(t0) };
        stepResults.set(i, { summary: out, redraw: show });
        if (!auto) ctx.invalidate(i); // a new result: the user confirms it with Next
        await show();
      } catch (e) {
        if (mine !== run) return;
        out.replaceChildren(errorNote(e, 'Computing the index'));
      } finally {
        if (mine === run) {
          out.classList.remove('stale');
          out.removeAttribute('aria-busy');
        }
      }
    };

    const show = async () => {
      const r = ctx.results.index;
      if (!r) return;
      const net = needNet(ctx);
      const sum = r.opts.type === 'sum';
      const ex = explain(r.cfg);
      const nets = r.table.network as string[];
      const wcol = r.table.weight as string[];
      const idx = r.table.index as Float64Array;
      const short = ex.name.replace(/ \(.*\)$/, ''); // the long name stays in the result card
      ctx.setOutput(i, idx.length === 1 && !sum ? `${short}: ${pct(idx[0], 3)} %` : short);
      const weights = [...new Set(wcol)];
      const baseOf = new Map<string, number>();
      if (r.baseline) (r.baseline.network as string[]).forEach((n, k) => baseOf.set(`${n}|${(r.baseline!.weight as string[])[k]}`, (r.baseline!.index as Float64Array)[k]));

      const box = h('div', {});

      // answer cards: one per network and weight (the first few)
      const cards = h('div', { class: 'cards' });
      const shown = Math.min(idx.length, 4);
      for (let k = 0; k < shown; k++) {
        const v = idx[k];
        const base = r.baseline ? baseOf.get(`${nets[k]}|${wcol[k]}`) : sum ? undefined : 1;
        const head = h('div', { class: 'answer-head' }, h('span', { class: 'answer-name' }, ex.name), h('span', { class: 'chip' }, wcol[k]), net.netNames.length > 1 ? h('span', { class: 'muted' }, `network ${nets[k]}`) : null);
        if (sum) {
          cards.append(h('div', { class: 'answer' }, head, h('div', { class: 'answer-value' }, fmt(v, 4))));
          continue;
        }
        const loss = base && base > 0 ? 1 - v / base : NaN;
        cards.append(
          h(
            'div',
            { class: 'answer' },
            head,
            h('div', { class: 'answer-value' }, pct(v), h('small', {}, ' %')),
            h('div', { class: 'answer-bar', role: 'img', 'aria-label': `${pct(v)} percent${base !== undefined ? `, ${pct(base)} percent ${r.natural ? 'with natural barriers only' : 'without barriers'}` : ''}` },
              h('span', { class: 'answer-fill', style: { width: `${Math.min(100, v * 100)}%` } }),
              base !== undefined ? h('span', { class: 'answer-mark', style: { left: `${Math.min(100, base * 100)}%` }, title: `${r.natural ? 'Natural barriers only' : 'Without barriers'}: ${pct(base)} %` }) : null),
            h('p', { class: 'answer-text' },
              base === undefined
                ? ''
                : r.natural
                  ? `Natural barriers only ${pct(base)} %; dams remove ${Number.isFinite(loss) ? pct(loss) : '–'} % of it.`
                  : base >= 0.99999
                    ? `Barriers remove ${pct(1 - v)} %.`
                    : `Without barriers ${pct(base)} %; barriers remove ${Number.isFinite(loss) ? pct(loss) : '–'} % of it.`),
          ),
        );
      }
      box.append(cards);
      box.append(h('details', { class: 'explain-fold' }, h('summary', {}, `What ${ex.name} measures`), h('div', { class: 'explain' }, ex.what, h('br'), h('span', { class: 'muted' }, ex.barriers))));
      if (idx.length > shown) box.append(h('p', { class: 'muted' }, `+${idx.length - shown} rows in the table.`));

      // per-reach map and distribution
      if (r.reach) {
        const reach = r.reach;
        const wSel = select(weights, weights[0]);
        const mapNote = h('p', { class: 'muted' });
        const histBox = h('div');
        const paint = async () => {
          const w = wSel.value;
          const idc = strCol(reach, net.id) as string[];
          const rv = reach.index as Float64Array;
          const rw = reach.weight as string[];
          const by = new Map<string, number>();
          idc.forEach((id, k) => {
            if (rw[k] === w) by.set(id!, rv[k]);
          });
          const fc = ctx.results.nodesGeo;
          if (!fc) return;
          const vals = Float64Array.from(by.values());
          const sorted = Float64Array.from(vals).sort();
          const feats = fc.features.map((f) => {
            const v = by.get(String(f.properties?.node_id));
            return { ...f, properties: { ...f.properties, pct: v === undefined ? null : v * 100, pctile: v === undefined ? null : percentileOf(sorted, v) } };
          });
          const [lo, hi] = colRange(vals.map((x) => x * 100));
          await ctx.map.clear();
          await ctx.map.setData('nodes', 'line', { type: 'FeatureCollection', features: feats }, { colorBy: { prop: 'pct', min: lo, max: hi }, width: 2 }, (p) => ({
            title: `Reach ${p.node_id}`,
            rows: [
              ['Length', `${fmt(p.length_km, 4)} km`],
              ['Reach index', p.pct === null ? 'NA' : `${fmtPlain(p.pct, 3)} %`],
              ['Rank', p.pctile === null ? 'NA' : `better connected than ${Math.round(p.pctile * 100)} % of reaches`],
            ],
          }));
          ctx.map.setLegend({ prop: 'pct', min: lo, max: hi, label: `Reach index, ${w}`, unit: ' %' });
          await ctx.map.fitTo(fc);
          histBox.replaceChildren(
            histogram(vals, { scale: 100, unit: '%' }),
          );
        };
        wSel.addEventListener('change', () => void paint());
        mapNote.textContent =
          r.cfg.mode === 'from'
            ? 'Colour: share of the network that can get to each reach.'
            : 'Colour: share of the network each reach can get to.';
        box.append(h('h3', {}, 'Reach by reach'), weights.length > 1 ? field('Weight shown', wSel) : h('span'), mapNote, histBox);
        await paint();
      } else {
        await drawNetwork(ctx);
      }

      const details = h('details', { class: 'fold' }, h('summary', {}, 'Show the numbers'));
      details.append(
        tableEl(r.table, sum ? ['network', 'weight', 'index'] : ['network', 'weight', 'num', 'den', 'index'], { limit: 100, percent: ['index'], labels: { network: 'Network', weight: 'Weight', num: 'Numerator', den: 'Denominator', index: 'Index' } }),
        ...(r.reach ? [h('p', { class: 'muted' }, 'Per reach:'), tableEl(r.reach, [net.id, 'weight', 'index'], { limit: 200, percent: ['index'], labels: { weight: 'Weight', index: 'Index' } })] : []),
        h('p', { class: 'muted' }, `Computed in ${r.ms} ms.`),
        h('div', { class: 'buttons' },
          button('Network CSV', () => download('index.csv', toCsv(r.table))),
          r.reach ? button('Per-reach CSV', () => download('index_by_reach.csv', toCsv(r.reach!))) : null,
        ),
      );
      box.append(details, h('p', { class: 'muted' }, describeOptions(r.cfg)));
      if (ctx.debug && ctx.cfg.data.isExample) {
        const verdict = await checkGolden('index', r.opts, r.table, net.id);
        if (verdict) box.append(h('p', { class: `note ${verdict.includes('OK') ? 'ok' : 'warn'}` }, `Debug: ${verdict}`));
      }
      box.append(nextButton(ctx, i));
      out.replaceChildren(box);
    };
    stepResults.delete(i); // set again once a result exists

    drawPresets();
    drawAdvanced();
    root.append(
      presetRow,
      desc,
      advDetails,
      out,
    );
    await drawNetwork(ctx);
    await compute(true);
  },
};

// ---- 9. prioritisation ------------------------------------------------------

export const priorityStep: Step = {
  id: 'priority',
  title: 'Prioritisation',
  needs: [4],
  async render(ctx, root, i) {
    const pc = ctx.cfg.priority;
    // the ranking improves the index the user just read, unless they set another one here
    const fromIndices = () => structuredClone(ctx.results.index?.cfg ?? ctx.cfg.index);
    if (pc.inherit) pc.index = fromIndices();
    const cfg = pc.index;
    cfg.type = cfg.type === 'sum' ? 'sum' : 'full';
    const out = h('div');
    const improves = h('p', { class: 'improves' });
    const advDetails = h('details', { class: 'advanced' }, h('summary', {}, 'Index to improve'));
    // a ranking on screen that no longer matches the settings is dimmed until it is run again
    const staleNote = h('p', { class: 'note warn', role: 'status', hidden: true }, 'Settings changed since this ranking. Rank the dams again to update it.');
    const markStale = () => {
      const r = ctx.results.dindex;
      const same = r && JSON.stringify(r.cfg) === JSON.stringify(cfg) && r.passU === pc.passU && r.passD === pc.passD;
      staleNote.hidden = !r || !!same;
      out.classList.toggle('stale', !!r && !same);
    };
    const drawImproves = () => {
      improves.replaceChildren(
        h('span', { class: 'muted' }, 'Improves: '),
        describeOptions(cfg),
        pc.inherit ? h('span', { class: 'muted' }, ' (from Indices)') : '',
        ' ',
        pc.inherit
          ? h('button', { type: 'button', class: 'link', onClick: () => { advDetails.open = true; advDetails.scrollIntoView({ block: 'nearest' }); } }, 'Change')
          : h('button', { type: 'button', class: 'link', onClick: () => { pc.inherit = true; Object.assign(cfg, fromIndices()); drawForm(); drawImproves(); markStale(); } }, 'Use the Indices settings'),
      );
    };
    const drawForm = () => {
      advDetails.replaceChildren(
        advDetails.firstElementChild!,
        indexForm(cfg, ctx.net, () => { pc.inherit = false; drawImproves(); markStale(); }, { types: ['full', 'sum'], featured: derivedNames(ctx) }),
      );
    };
    drawForm();
    drawImproves();
    const pu = numberInput(pc.passU, { min: 0, max: 1, step: 0.05 });
    const pd = numberInput(pc.passD, { min: 0, max: 1, step: 0.05 });
    pu.addEventListener('input', () => { pc.passU = Number.isFinite(pu.valueAsNumber) ? pu.valueAsNumber : 0; markStale(); });
    pd.addEventListener('input', () => { pc.passD = Number.isFinite(pd.valueAsNumber) ? pd.valueAsNumber : 0; markStale(); });
    const progress = h('progress', { max: 1, value: 0, hidden: true });
    const progressText = h('span', { class: 'muted' });

    const draw = async () => {
      const r = ctx.results.dindex;
      if (!r) return;
      const net = needNet(ctx);
      const t = r.table;
      const ids = t.id_barrier as string[];
      const wc = t.weight as string[];
      const di = t.d_index as Float64Array;
      const weights = [...new Set(wc)];
      const n = ids.length;
      const order = [...Array(n).keys()].sort((a, b) => weights.indexOf(wc[a]) - weights.indexOf(wc[b]) || (di[b] - di[a] || 0));
      const rankOf = new Map<string, number>(); // `${weight}|${id}` -> rank
      const seen = new Map<string, number>();
      const ranked: Record<string, any[]> = { rank: [], id_barrier: [], weight: [], index_bl: [], index: [], d_index: [] };
      for (const k of order) {
        const rk = (seen.get(wc[k]) ?? 0) + 1;
        seen.set(wc[k], rk);
        rankOf.set(`${wc[k]}|${ids[k]}`, rk);
        ranked.rank.push(rk);
        ranked.id_barrier.push(ids[k]);
        ranked.weight.push(wc[k]);
        ranked.index_bl.push((t.index_bl as Float64Array)[k]);
        ranked.index.push((t.index as Float64Array)[k]);
        ranked.d_index.push(di[k]);
      }
      const rt: Table = { rank: Float64Array.from(ranked.rank), id_barrier: ranked.id_barrier, weight: ranked.weight, index_bl: Float64Array.from(ranked.index_bl), index: Float64Array.from(ranked.index), d_index: Float64Array.from(ranked.d_index) };
      const total = ids.length / weights.length;
      const nRanked = (r.barriers.id as string[]).length;
      const inFile = ctx.results.damsInFile;
      const summary = h('div', {},
        kv([['Dams ranked', inFile && inFile > nRanked ? `${fmtCount(nRanked)} of ${fmtCount(inFile)}` : nRanked], ['Index', describeOptions(r.cfg)], ['Once fixed ↑ / ↓', `${fmt(r.passU)} / ${fmt(r.passD)}`]]));

      const wSel = select(weights, weights[0]);
      const bars = h('div');
      const paint = async () => {
        const w = wSel.value;
        const d = new Map<string, number>();
        const before = new Map<string, number>();
        const after = new Map<string, number>();
        ids.forEach((id, k) => {
          if (wc[k] !== w) return;
          d.set(id, di[k]);
          before.set(id, (t.index_bl as Float64Array)[k]);
          after.set(id, (t.index as Float64Array)[k]);
        });
        // absolute gain: percentage points of the index (the relative gain goes in the tooltip)
        const points = (now: number, fixed: number) => (r.opts.type === 'full' ? `+${fmtPlain((fixed - now) * 100, 2)} points` : `+${fmt(fixed - now, 3)}`);
        const shown = (x: number) => (r.opts.type === 'full' ? `${(x * 100).toFixed(3)} %` : fmt(x, 4));
        const passOf = new Map<string, [number, number]>();
        (net.edges.id_barrier as (string | null)[]).forEach((b, e) => {
          if (b !== null) passOf.set(b, [(net.edges.pass_u as Float64Array)[e], (net.edges.pass_d as Float64Array)[e]]);
        });
        const feats: GeoJSON.Feature[] = (net.barrierGeometry ?? [])
          .filter((b) => d.has(b.id_barrier))
          .map((b) => {
            const geometry = parseWktPoint(b.wkt);
            const [lon, lat] = geometry.coordinates;
            return {
              type: 'Feature' as const,
              properties: { id_barrier: b.id_barrier, d_index: d.get(b.id_barrier)!, now: before.get(b.id_barrier), fixed: after.get(b.id_barrier), rank: rankOf.get(`${w}|${b.id_barrier}`), pu: passOf.get(b.id_barrier)?.[0], pd: passOf.get(b.id_barrier)?.[1], lon, lat },
              geometry,
            };
          });
        const tipOf = (p: Record<string, any>) => ({
          title: `Dam ${p.id_barrier}`,
          rows: [
            ['Rank', `#${p.rank} of ${fmtCount(total)}`],
            ['Index now → if fixed', `${shown(p.now)} → ${shown(p.fixed)}`],
            ['Gain', points(p.now, p.fixed)],
            ['Relative gain', `+${fmtPlain(p.d_index, 3)} % of the current index`],
            ['Passability now ↑ / ↓', `${fmt(p.pu, 3)} / ${fmt(p.pd, 3)}`],
            ['Location (lat, lon)', `${Number(p.lat).toFixed(4)}, ${Number(p.lon).toFixed(4)}`],
          ] as [string, string][],
        });
        const [lo, hi] = colRange(feats.map((f) => f.properties!.d_index as number));
        await ctx.map.clear();
        const naturals = (net.barrierGeometry ?? []).filter((b) => b.type === 'natural');
        if (naturals.length) {
          await ctx.map.setData('naturals', 'point', { type: 'FeatureCollection', features: naturals.map((b) => ({ type: 'Feature', properties: { id_barrier: b.id_barrier }, geometry: parseWktPoint(b.wkt) })) }, { color: NATURAL, radius: 3.5, opacity: 0.85, ring: true }, (p) => ({ title: `Natural barrier ${String(p.id_barrier).replace(/^nat_/, '')}`, rows: [['Not ranked', 'it cannot be removed']] }));
        }
        await ctx.map.setData(
          'dindex',
          'point',
          { type: 'FeatureCollection', features: feats.sort((a, b) => (a.properties!.d_index as number) - (b.properties!.d_index as number)) },
          { color: DAM, radiusBy: ['d_index', Math.max(0, lo), hi, 3, 11] },
          tipOf,
        );
        // size key: the radius scale of the dots, from the smallest to the largest gain
        ctx.map.setKeyLegend(`Dam size: gain if fixed, % of the index now (${w})`, [
          { label: Math.max(0, lo) < 0.01 ? '< 0.01 %' : `${fmtPlain(Math.max(0, lo), 2)} %`, color: DAM, size: 7 },
          { label: `${fmtPlain(hi, 2)} % (largest)`, color: DAM, size: 20 },
          ...(naturals.length ? [{ label: 'natural barrier (not ranked)', color: NATURAL, size: 8, ring: true }] : []),
        ]);
        if (ctx.results.nodesGeo) await ctx.map.fitTo(ctx.results.nodesGeo);
        const top = [...d.entries()].sort((a, b) => b[1] - a[1]).slice(0, 10);
        if (top.length) ctx.setOutput(i, `Top dam: ${top[0][0]}`);
        bars.replaceChildren(
          h('h3', {}, 'Top 10 dams'),
          hbars(top.map(([id, v], k) => ({ label: `#${k + 1}  dam ${id}`, value: Math.max(0, v), text: `${shown(before.get(id)!)} → ${shown(after.get(id)!)}`, onClick: () => { const f = feats.find((x) => x.properties!.id_barrier === id); if (f) ctx.map.showTip(f.properties!.lon, f.properties!.lat, tipOf(f.properties!)); }, title: `Fixing dam ${id} alone adds ${points(before.get(id)!, after.get(id)!)} (+${fmtPlain(v, 3)} % of its current value)` })), { color: DAM }),
          h('p', { class: 'muted' }, 'Bars: index now → with that dam alone fixed. Gains do not add up. Click a row to find the dam on the map.'),
        );
      };
      wSel.addEventListener('change', () => void paint());
      summary.append(weights.length > 1 ? field('Weight shown', wSel) : h('span'), bars, h('details', { class: 'fold' }, h('summary', {}, 'Show the full ranking'), tableEl(rt, ['rank', 'id_barrier', 'weight', 'index_bl', 'index', 'd_index'], { limit: 200, percent: ['index_bl', 'index'], labels: { rank: 'Rank', id_barrier: 'Dam', weight: 'Weight', index_bl: 'Index now', index: 'Index if fixed', d_index: 'Gain (% of index now)' } }), h('p', { class: 'muted' }, `Computed in ${r.ms} ms.`)));
      if (ctx.debug && ctx.cfg.data.isExample) {
        const verdict = await checkGolden('dindex', r.opts, t, net.id, { passU: r.passU, passD: r.passD });
        if (verdict) summary.append(h('p', { class: `note ${verdict.includes('OK') ? 'ok' : 'warn'}` }, `Debug: ${verdict}`));
      }
      summary.append(button('Download the ranking (CSV)', () => download('prioritisation.csv', toCsv(rt))), nextButton(ctx, i));
      out.replaceChildren(summary);
      stepResults.set(i, { summary: out, redraw: draw });
      markStale();
      await paint();
      // bring the result into view only when it starts below the visible part of the panel
      const panel = out.closest('.panel-scroll');
      if (panel && out.getBoundingClientRect().top > panel.getBoundingClientRect().bottom - 120) {
        out.scrollIntoView({ behavior: window.matchMedia('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth', block: 'start' });
      }
    };
    stepResults.delete(i); // set by draw(), once a ranking exists

    const run = () =>
      ctx.run('Prioritising dams', async () => {
        const net = needNet(ctx);
        const type = net.edges.type as string[];
        const bar = strCol(net.edges, 'id_barrier') as (string | null)[];
        // only dams are candidates: a waterfall cannot be removed
        const ids = [...new Set(bar.filter((b, e): b is string => b !== null && type[e] === 'dam'))];
        if (!ids.length) throw new Error('The network has no dams to rank.');
        const barriers: Barriers = { id: ids, passU: new Float64Array(ids.length).fill(pc.passU), passD: new Float64Array(ids.length).fill(pc.passD) };
        const snap = structuredClone(cfg);
        const opts = toOptions(snap);
        const passU = pc.passU;
        const passD = pc.passD;
        progress.hidden = false;
        progress.value = 0;
        const t0 = performance.now();
        const { weight, type: itype, mode, connectivity, dispersal } = opts;
        const table = await ctx.engine.dindex(barriers, { weight, type: itype, mode, connectivity, dispersal }, (done: number, tot: number) => {
          progress.value = done / tot;
          progressText.textContent = `${done} / ${tot} dams`;
        });
        progressText.textContent = '';
        ctx.results.dindex = { opts, cfg: snap, passU, passD, barriers, table, ms: ms(t0) };
        ctx.invalidate(i); // a new result: the user confirms it with Next
        await draw();
      }).finally(() => {
        progress.hidden = true;
      });

    root.append(
      h('h3', {}, 'Passability once fixed'),
      h('p', { class: 'muted' }, '1 / 1 removes the dam; lower values model a fish pass.'),
      h('div', { class: 'two' }, field('↑ Upstream', pu), field('↓ Downstream', pd)),
      improves,
      advDetails,
      runButton('Rank the dams', run),
      h('div', { class: 'row' }, progress, progressText),
      staleNote,
      out,
    );
    if (ctx.done[i] && ctx.results.dindex) await draw();
    else await drawNetwork(ctx, RIVER_MUTED);
  },
};

// ---- 10. export -------------------------------------------------------------

interface ExportCard {
  title: string;
  blurb: string;
  /** Map layers this card puts on disk (highlighted on hover). */
  layers: string[];
  table: Table | null;
  columns: string[];
  /** Columns shown in the preview (default: the first ones). */
  previewColumns?: string[];
  empty?: string;
  buttons: { label: string; run: () => void }[];
}

function previewTable(t: Table, columns: string[], fraction: boolean, rows = 3): HTMLElement {
  // the files hold fractions (0.5 = 50 %) and relative gains in %: say which in the header
  const labels: Record<string, string> = {};
  for (const c of columns) {
    if (/^d_index/.test(c)) labels[c] = `${c} (%)`;
    else if (fraction && /^index(_bl)?$/.test(c)) labels[c] = `${c} (fraction)`;
  }
  return tableEl(t, columns.slice(0, 5), { limit: rows, digits: 4, quiet: true, labels });
}

export const exportStep: Step = {
  id: 'export',
  title: 'Export',
  needs: [4],
  async render(ctx, root, i) {
    const net = needNet(ctx);
    const nodeCols = Object.keys(net.nodes);
    const r = ctx.results;

    // ---- data behind the cards ----
    const passOf = new Map<string, [number, number]>();
    (net.edges.id_barrier as (string | null)[]).forEach((b, e) => {
      if (b !== null) passOf.set(b, [(net.edges.pass_u as Float64Array)[e], (net.edges.pass_d as Float64Array)[e]]);
    });
    const dIndexOf = new Map<string, Record<string, number>>();
    const dTable = r.dindex?.table;
    if (dTable) {
      (dTable.id_barrier as string[]).forEach((id, k) => {
        const rec = dIndexOf.get(id) ?? {};
        rec[`d_index_${(dTable.weight as string[])[k]}`] = (dTable.d_index as Float64Array)[k];
        dIndexOf.set(id, rec);
      });
    }
    const reachT = r.index?.reach;
    const reachExtra = new Map<string, Record<string, number>>();
    if (reachT) {
      (strCol(reachT, net.id) as string[]).forEach((id, k) => {
        const rec = reachExtra.get(id!) ?? {};
        rec[`index_${(reachT.weight as string[])[k]}`] = (reachT.index as Float64Array)[k];
        reachExtra.set(id!, rec);
      });
    }
    const dIndexCols = [...new Set([...dIndexOf.values()].flatMap((x) => Object.keys(x)))];
    const indexCols = [...new Set([...reachExtra.values()].flatMap((x) => Object.keys(x)))];

    const reachesTable = (): Table => {
      const t: Table = { ...net.nodes };
      for (const c of indexCols) t[c] = Float64Array.from(net.ids, (id) => reachExtra.get(id)?.[c] ?? NaN);
      return t;
    };
    const barrierRows = (net.barrierGeometry ?? []).map((b) => {
      const p = parseWktPoint(b.wkt).coordinates;
      return { b, lon: p[0], lat: p[1] };
    });
    const barriersTable = (): Table => {
      const t: Table = {
        id_barrier: barrierRows.map((x) => x.b.id_barrier),
        type: barrierRows.map((x) => x.b.type),
        lon: Float64Array.from(barrierRows, (x) => x.lon),
        lat: Float64Array.from(barrierRows, (x) => x.lat),
        pass_u: Float64Array.from(barrierRows, (x) => passOf.get(x.b.id_barrier)?.[0] ?? NaN),
        pass_d: Float64Array.from(barrierRows, (x) => passOf.get(x.b.id_barrier)?.[1] ?? NaN),
      };
      for (const c of dIndexCols) t[c] = Float64Array.from(barrierRows, (x) => dIndexOf.get(x.b.id_barrier)?.[c] ?? NaN);
      return t;
    };
    const reachesGeoJson = (): string => {
      const fc = ctx.results.nodesGeo!;
      const at = new Map(net.ids.map((id, v) => [id, v]));
      return JSON.stringify({
        type: 'FeatureCollection',
        features: fc.features.map((f) => {
          const id = String(f.properties?.node_id);
          const v = at.get(id)!;
          const props: Record<string, unknown> = { node_id: id };
          for (const c of nodeCols) {
            if (c === net.id) continue;
            const col = net.nodes[c];
            props[c] = col instanceof Float64Array ? (Number.isNaN(col[v]) ? null : col[v]) : col[v];
          }
          return { type: 'Feature', geometry: f.geometry, properties: { ...props, ...(reachExtra.get(id) ?? {}) } };
        }),
      });
    };
    const barriersGeoJson = (): string => {
      const t = barriersTable();
      return JSON.stringify({
        type: 'FeatureCollection',
        features: barrierRows.map((x, k) => ({
          type: 'Feature',
          geometry: { type: 'Point', coordinates: [x.lon, x.lat] },
          properties: Object.fromEntries(['id_barrier', 'type', 'pass_u', 'pass_d', ...dIndexCols].map((c) => {
            const v = (t[c] as any)[k];
            return [c, typeof v === 'number' && Number.isNaN(v) ? null : v];
          })),
        })),
      });
    };

    const cards: ExportCard[] = [
      {
        title: 'Reaches',
        blurb: '',
        layers: ['reaches'],
        table: reachesTable(),
        columns: [...nodeCols, ...indexCols],
        previewColumns: [net.id, 'length', ...indexCols.slice(0, 1), ...(nodeCols.includes('rc_upland') ? ['rc_upland'] : [])],
        buttons: [
          { label: 'CSV', run: () => download('reaches.csv', toCsv(reachesTable())) },
          { label: 'GeoJSON', run: () => download('reaches.geojson', reachesGeoJson(), 'application/geo+json') },
        ],
      },
      {
        title: 'Links',
        blurb: '',
        layers: ['reaches', 'dams', 'naturals'],
        table: net.edges,
        columns: ['from', 'to', 'type', 'id_barrier', 'pass_u', 'pass_d'],
        buttons: [{ label: 'CSV', run: () => download('links.csv', toCsv(net.edges, ['from', 'to', 'type', 'id_barrier', 'pass_u', 'pass_d'])) }],
      },
      {
        title: 'Barriers',
        blurb: '',
        layers: ['dams', 'naturals'],
        table: barriersTable(),
        columns: ['id_barrier', 'type', 'lon', 'lat', 'pass_u', 'pass_d', ...dIndexCols],
        buttons: [
          { label: 'CSV', run: () => download('barriers.csv', toCsv(barriersTable())) },
          { label: 'GeoJSON', run: () => download('barriers.geojson', barriersGeoJson(), 'application/geo+json') },
        ],
      },
      {
        title: 'Index results',
        blurb: '',
        layers: ['reaches'],
        table: r.index?.table ?? null,
        columns: r.index ? Object.keys(r.index.table) : [],
        empty: 'Run the Indices step first.',
        buttons: r.index
          ? [
              { label: 'Network CSV', run: () => download('index.csv', toCsv(r.index!.table)) },
              ...(r.index.reach ? [{ label: 'Per-reach CSV', run: () => download('index_by_reach.csv', toCsv(r.index!.reach!)) }] : []),
            ]
          : [],
      },
      {
        title: 'Prioritisation',
        blurb: '',
        layers: ['dams'],
        table: r.dindex?.table ?? null,
        columns: r.dindex ? Object.keys(r.dindex.table) : [],
        empty: 'Run the Prioritisation step first.',
        buttons: r.dindex ? [{ label: 'CSV', run: () => download('prioritisation.csv', toCsv(r.dindex!.table)) }] : [],
      },
    ];

    const grid = h('div', { class: 'export-grid' });
    for (const c of cards) {
      const ready = c.table !== null;
      const nRows = c.table && c.columns.length ? (c.table[c.columns[0]] as ArrayLike<unknown>).length : 0;
      const chips = h('details', { class: 'columns' }, h('summary', {}, `${c.columns.length} columns`), h('p', { class: 'col-list' }, c.columns.join(', ')));
      const card = h(
        'section',
        { class: `card export-card${ready ? '' : ' empty'}` },
        h('div', { class: 'export-head' }, h('h3', {}, c.title), h('span', { class: `badge ${ready ? 'ok' : ''}` }, ready ? `${fmtCount(nRows)} ${nRows === 1 ? 'row' : 'rows'}` : 'not computed')),
        !ready && c.empty ? h('p', { class: 'muted' }, c.empty) : null,
        ready ? chips : null,
        ready && c.columns.length ? previewTable(c.table!, c.previewColumns ?? c.columns, (c.title === 'Index results' ? r.index?.opts.type : c.title === 'Prioritisation' ? r.dindex?.opts.type : 'sum') !== 'sum') : null,
        h('div', { class: 'buttons' }, c.buttons.map((b) => button(b.label, () => { b.run(); ctx.completed(i); }))),
      );
      const on = () => ctx.map.emphasize(c.layers);
      const off = () => ctx.map.emphasize(null);
      card.addEventListener('mouseenter', on);
      card.addEventListener('mouseleave', off);
      card.addEventListener('focusin', on);
      card.addEventListener('focusout', off);
      grid.append(card);
    }
    // everything that exists, in one file
    const bundle = (): ZipEntry[] => {
      const files: ZipEntry[] = [
        { name: 'reaches.csv', text: toCsv(reachesTable()) },
        { name: 'links.csv', text: toCsv(net.edges, ['from', 'to', 'type', 'id_barrier', 'pass_u', 'pass_d']) },
        { name: 'barriers.csv', text: toCsv(barriersTable()) },
      ];
      if (ctx.results.nodesGeo) files.push({ name: 'reaches.geojson', text: reachesGeoJson() });
      files.push({ name: 'barriers.geojson', text: barriersGeoJson() });
      if (r.index) files.push({ name: 'index.csv', text: toCsv(r.index.table) });
      if (r.index?.reach) files.push({ name: 'index_by_reach.csv', text: toCsv(r.index.reach) });
      if (r.dindex) files.push({ name: 'prioritisation.csv', text: toCsv(r.dindex.table) });
      const c = ctx.cfg;
      // the index settings are those of the results in this file, not whatever the forms hold now
      files.push({
        name: 'settings.json',
        text: JSON.stringify({
          tool: 'rc-web', version: pkg.version, created: new Date().toISOString(),
          prune: c.prune, merge: c.merge, snap: c.snap, pass: c.pass, build: c.build, derived: c.derived,
          index: r.index?.cfg ?? null,
          priority: r.dindex ? { index: r.dindex.cfg, passU: r.dindex.passU, passD: r.dindex.passD } : null,
          accepted_checks: [...ctx.accepted],
        }, null, 2),
      });
      return files;
    };
    const zipAll = button('Download everything (ZIP)', () => { download('rc-web-results.zip', makeZip(bundle()), 'application/zip'); ctx.completed(i); }, { primary: true });
    root.append(
      h('div', { class: 'buttons' }, zipAll),
      h('p', { class: 'muted' }, 'Every ready table as CSV or GeoJSON, and settings.json.'),
      kv([['Reaches', net.ids.length], ['Dams', barrierRows.filter((x) => x.b.type === 'dam').length], ['Natural barriers', barrierRows.filter((x) => x.b.type === 'natural').length], ['Index', r.index ? describeOptions(r.index.cfg) : 'not computed yet'], ['Ranking', r.dindex ? describeOptions(r.dindex.cfg) : 'not computed yet']]),
      grid,
    );

    // map: everything that is exported
    await ctx.map.clear();
    ctx.map.setLegend(null);
    if (ctx.results.nodesGeo) {
      const fc = ctx.results.nodesGeo;
      const ws = r.index?.reach ? ((r.index.reach.weight as string[])[0] as string) : null;
      const col = ws ? `index_${ws}` : null;
      const feats = fc.features.map((f) => ({ ...f, properties: { ...f.properties, pct: col ? (reachExtra.get(String(f.properties?.node_id))?.[col] ?? NaN) * 100 : null } }));
      const [lo, hi] = col ? colRange(feats.map((f) => f.properties!.pct as number)) : [0, 1];
      await ctx.map.setData('reaches', 'line', { type: 'FeatureCollection', features: feats }, col ? { colorBy: { prop: 'pct', min: lo, max: hi }, width: 1.8 } : { color: RIVER, width: 1.5 }, (p) => ({ title: `Reach ${p.node_id}`, rows: [['Length', `${fmt(p.length_km, 4)} km`], ...(p.pct != null ? ([['Reach index', `${fmtPlain(p.pct, 3)} %`]] as [string, string][]) : [])] }));
      if (col) ctx.map.setLegend({ prop: 'pct', min: lo, max: hi, label: `Reach index, ${ws}`, unit: ' %' });
      await ctx.map.fitTo(fc);
    }
    const dFor = dIndexCols[0];
    const damFeats = barrierRows.filter((x) => x.b.type === 'dam').map((x) => ({ type: 'Feature' as const, geometry: { type: 'Point' as const, coordinates: [x.lon, x.lat] }, properties: { id_barrier: x.b.id_barrier, d_index: dFor ? (dIndexOf.get(x.b.id_barrier)?.[dFor] ?? 0) : null } }));
    const [dlo, dhi] = dFor ? colRange(damFeats.map((f) => f.properties.d_index as number)) : [0, 1];
    await ctx.map.setData('dams', 'point', { type: 'FeatureCollection', features: damFeats }, dFor ? { color: DAM, radiusBy: ['d_index', Math.max(0, dlo), dhi, 3, 9] } : { color: DAM, radius: 4 }, (p) => ({ title: `Dam ${p.id_barrier}`, rows: p.d_index != null ? [['Gain if fixed', `+${fmtPlain(p.d_index, 3)} % of the current index`]] : [] }));
    const natFeats = barrierRows.filter((x) => x.b.type === 'natural').map((x) => ({ type: 'Feature' as const, geometry: { type: 'Point' as const, coordinates: [x.lon, x.lat] }, properties: { id_barrier: x.b.id_barrier } }));
    if (natFeats.length) await ctx.map.setData('naturals', 'point', { type: 'FeatureCollection', features: natFeats }, { color: NATURAL, radius: 4, ring: true }, (p) => ({ title: `Natural barrier ${String(p.id_barrier).replace(/^nat_/, '')}`, rows: [] }));
  },
};

export type { IndexCfg };
