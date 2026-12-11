// Steps 2-7: the geoprocessing pipeline, one step per stage, each with its map.
import { networkChecks } from '../engine/checks';
import { FORMULA_FUNCTIONS, compileFormula, formulaLines, splitFormulaLine } from '../engine/formula';
import { setWeights, withNaturalPass } from '../engine/network';
import type { Col, Table } from '../engine/types';
import { type Check, type LayerInfo, checkKey } from '../geo/pipeline';
import type { Ctx, PassCfg } from './ctx';
import { button, field, fmt, fmtCount, fmtLen, h, numberInput, select, tableEl } from './dom';
import { DAM, NATURAL, RIVER, RIVER_BACKDROP, RIVER_MUTED, RIVER_REMOVED, STATUS_COLORS, markerStyle } from './palette';
import { ADAPTER_LABELS } from './steps-data';
import { type Step, type StepResult, resultReady, kv, nextButton, note, pendingBlockers, runButton, showStored, stepResults, track } from './step';

const store = (i: number, r: StepResult) => stepResults.set(i, r);

async function drawReaches(ctx: Ctx, table = 'rc_reaches', extra: string[] = []): Promise<GeoJSON.FeatureCollection> {
  const n = await ctx.geo.count(table);
  if (n > 150_000) throw new Error(`${n} features is too many to draw; the numbers are still computed.`);
  return ctx.geo.geojson(table, ['rc_id', 'rc_upland', ...extra]);
}

// ---- 2. rivers --------------------------------------------------------------

/** Checks already shown by the Rivers step, so that later steps only show what is new. */
let riversSeen = new Set<string>();

export const riversStep: Step = {
  id: 'rivers',
  title: 'Rivers',
  needs: [0],
  async render(ctx, root, i) {
    const d = ctx.cfg.data;
    const out = h('div');
    const run = () =>
      ctx.run('Reading the rivers', async () => {
        await ctx.geo.rivers(d.rivers!, {
          layer: d.riversLayer,
          adapter: d.adapter,
          crs: d.riversCrs,
          mapping: d.adapter === 'generic' ? {
            id: d.mapping.id, down_id: d.mapping.down_id,
            length_km: d.mapping.length_km || undefined, upland: d.mapping.upland || undefined, order: d.mapping.order || undefined,
          } : undefined,
        });
        const s = (await ctx.db.query(
          'SELECT count(*) AS n, count(*) FILTER (WHERE rc_down IS NULL) AS outlets, sum(rc_length_km) AS km, max(rc_upland) AS up, max(rc_order) AS ord FROM rc_reaches',
        ))[0];
        ctx.setOutput(i, `${fmtCount(Number(s.n))} reaches`);
        resultReady(ctx, i);
        riversSeen = new Set(ctx.geo.checks.map(checkKey));
        const data = await drawReaches(ctx);
        await ctx.setBase(data);
        const draw = async () => {
          await ctx.map.clear();
          ctx.map.setLegend(null);
          await ctx.map.setData('reaches', 'line', data, { color: RIVER, width: 1 }, (p) => ({ title: `Reach ${p.rc_id}`, rows: [['Upstream area', fmt(p.rc_upland)]] }));
          await ctx.map.fitTo(data);
        };
        out.replaceChildren(note('Drawing the map…', 'info'));
        const summary = h('div', {}, kv([
          ['Reaches', s.n], ['Outlets', s.outlets], ['Length', `${fmtLen(Number(s.km))} km`],
          ['CRS for distances', `EPSG:${ctx.geo.crsM} (UTM)`],
        ]), checksOf(ctx.geo.checks, ['input', 'topology'], undefined, ctx), nextButton(ctx, i, ctx.geo.checks));
        store(i, { summary, redraw: draw });
        await draw();
        out.replaceChildren(summary);
      });
    root.append(
      kv([['File', d.rivers?.name ?? ''], ['Layer', d.riversLayer ?? ''], ['Data source', ADAPTER_LABELS[d.adapter]]]),
      h('div', { class: 'row' },
        runButton('Read the rivers', run),
      ),
      out,
    );
    await showStored(ctx, out, i);
  },
};

/** Plain titles for the checks; the raw names stay in the data. */
const CHECK_TITLES: Record<string, string> = {
  'input/unique_ids': 'Repeated reach IDs',
  'input/linestring_geometry': 'Reach geometry',
  'topology/endpoint_continuity': 'Reach continuity',
  'topology/prune_keeps_connectivity': 'Pruning cut the network',
  'topology/merged_reaches_contiguous': 'Merged reaches',
  'topology/single_outlet': 'Several river outlets',
  'topology/single_network': 'Separate networks',
  'topology/multiple_confluences': 'Reaches with 3 or more tributaries',
  'barriers/passability_range': 'Passability values',
  'barriers/unique_ids': 'Repeated barrier IDs',
  'barriers/snapped': 'Barriers too far from the river',
  'barriers/duplicates': 'Duplicate barriers',
  'barriers/headwater': 'Barriers at a headwater',
  'barriers/outlet': 'Barriers at the outlet',
  'barriers/confluence_dropped': 'Barriers on confluences',
  'barriers/one_barrier_per_link': 'Two barriers on one link',
  'barriers/passability_defined': 'Missing passabilities',
};
export function checkTitle(c: Pick<Check, 'stage' | 'check'>): string {
  if (c.stage === 'weights' && c.check.startsWith('attach_')) return 'Attached weights';
  return CHECK_TITLES[`${c.stage}/${c.check}`] ?? c.check.replace(/_/g, ' ');
}

export function checksOf(all: Check[], stages: string[], seen?: Set<string>, ctx?: Ctx): HTMLElement {
  const rows = all.filter((c) => stages.includes(c.stage) && c.severity !== 'ok' && !seen?.has(checkKey(c)));
  if (!rows.length) return h('span');
  return h('ul', { class: 'checks-list' }, rows.map((c) => {
    // the bundled example is known to have these: shown as info, not as a warning
    if (ctx?.cfg.data.isExample && ['input', 'topology'].includes(c.stage)) return h('li', { class: 'check-info' }, h('b', {}, `${checkTitle(c)}: `), c.message);
    const stop = !!ctx && pendingBlockers(ctx, [c]).length > 0;
    const sev = stop ? 'stop' : c.severity === 'info' ? 'info' : 'warn';
    return h('li', { class: `check-${sev}` }, h('b', {}, `${checkTitle(c)}: `), c.message, c.hint ? h('span', { class: 'muted' }, ` ${c.hint}`) : null);
  }));
}

/** Whole river networks (outlets) that pruning removed; each is a basin below the threshold. */
async function networksPruned(ctx: Ctx): Promise<number> {
  if (!ctx.geo.has('rc_reaches_pre_prune')) return 0;
  const n = async (t: string) => Number((await ctx.db.query(`SELECT count(*) AS n FROM ${t} WHERE rc_down IS NULL`))[0].n);
  return Math.max(0, (await n('rc_reaches_pre_prune')) - (await n('rc_reaches')));
}

// ---- 3. prune and merge ---------------------------------------------------------------

export const pruneStep: Step = {
  id: 'prune',
  title: 'Prune',
  needs: [1],
  async render(ctx, root, i) {
    const p = ctx.cfg.prune;
    const source = ctx.geo.has('rc_reaches_pre_prune') ? 'rc_reaches_pre_prune' : 'rc_reaches';
    const stats = (await ctx.db.query(`SELECT max(rc_upland) AS up, max(rc_order) AS ord, count(rc_order) AS has_order FROM ${source}`))[0];
    const upMax = Number(stats.up ?? 0);
    const ordMax = Math.max(1, Number(stats.ord ?? 12));
    // the slider is logarithmic: useful thresholds are tiny next to the largest basin
    const STEPS = 1000;
    const toPos = (v: number) => (v <= 1 || upMax <= 1 ? 0 : Math.round((Math.log10(v) / Math.log10(upMax)) * STEPS));
    const toVal = (pos: number) => (pos <= 0 || upMax <= 1 ? 0 : Math.round(Math.pow(10, (pos / STEPS) * Math.log10(upMax))));
    const upSlider = h('wa-slider', { min: 0, max: STEPS, step: 1, size: 's', value: toPos(p.minUpland), disabled: !upMax, indicatorOffset: STEPS, 'aria-label': 'Minimum upstream area', withTooltip: true, valueFormatter: (pos: number) => fmt(toVal(pos)) });
    const up = numberInput(p.minUpland, { min: 0 });
    // categorical: one stop per order, the fill runs from the largest order down to the chosen one (what is kept)
    const ord = h('wa-slider', { min: 0, max: ordMax, step: 1, size: 's', value: p.minOrder, indicatorOffset: ordMax, withMarkers: true, withTooltip: true, 'aria-label': 'Minimum Strahler order' });
    const ordVal = h('span', { class: 'slider-val' }, p.minOrder ? String(p.minOrder) : 'off');
    const out = h('div');
    const state = h('span', { class: 'live-state' });

    let fitted = false;
    const apply = async () => {
      const total = ctx.geo.has('rc_reaches_pre_prune') ? await ctx.geo.count('rc_reaches_pre_prune') : await ctx.geo.count('rc_reaches');
      if (p.minUpland > 0 || p.minOrder > 0) {
        await ctx.geo.prune({ minUpland: p.minUpland > 0 ? p.minUpland : undefined, minOrder: p.minOrder > 0 ? p.minOrder : undefined });
      } else if (ctx.geo.has('rc_reaches_pre_prune')) {
        await ctx.db.exec('CREATE OR REPLACE TABLE rc_reaches AS SELECT * FROM rc_reaches_pre_prune');
      }
      await ctx.geo.mergeChains({ merge: ctx.cfg.merge });
      resultReady(ctx, i); // a new result: the user confirms it with Next
      const kept = await ctx.geo.count('rc_reaches');
      const chains = await ctx.geo.count('rc_chains');
      const keptData = await drawReaches(ctx);
      ctx.setOutput(i, `${fmtCount(kept)} of ${fmtCount(total)} reaches`);
      await ctx.setBase(keptData);
      const removed = ctx.geo.has('rc_reaches_pre_prune')
        ? await ctx.geo.geojson('rc_reaches_pre_prune', ['rc_id'], 'WHERE rc_id NOT IN (SELECT rc_id FROM rc_reaches)')
        : { type: 'FeatureCollection' as const, features: [] };
      const draw = async (fit: boolean) => {
        await ctx.map.clear();
        ctx.map.setLegend(null);
        await ctx.map.setData('removed', 'line', removed, { color: RIVER_REMOVED, width: 0.8 });
        await ctx.map.setData('reaches', 'line', keptData, { color: RIVER, width: 1.3 }, (f) => ({ title: `Reach ${f.rc_id}`, rows: [['Upstream area', fmt(f.rc_upland)]] }));
        if (fit) await ctx.map.fitTo(keptData);
        ctx.map.setKeyLegend('Reaches', [{ label: `kept: ${fmtCount(kept)}`, color: RIVER }, { label: `removed: ${fmtCount(total - kept)}`, color: RIVER_REMOVED }]);
      };
      const gone = await networksPruned(ctx);
      const summary = h('div', { class: 'result-block' }, h('h3', {}, 'Result'), kv([['Reaches kept', `${fmtCount(kept)} of ${fmtCount(total)}`], ['Removed', total - kept], ...(gone ? ([['Networks removed', gone]] as [string, number][]) : []), ...(ctx.cfg.merge ? ([['After joining', chains]] as [string, number][]) : [])]), checksOf(ctx.geo.checks, ['topology'], riversSeen, ctx), nextButton(ctx, i, ctx.geo.checks));
      store(i, { summary, redraw: () => draw(true) });
      out.replaceChildren(summary);
      await draw(!fitted); // do not move the map while the user is dragging a threshold
      fitted = true;
    };

    // live updates: debounced, one run at a time, the last value always wins
    let timer: ReturnType<typeof setTimeout> | undefined;
    let running = false;
    let pending = false;
    const live = async () => {
      if (running) {
        pending = true;
        return;
      }
      running = true;
      state.textContent = 'updating…';
      try {
        do {
          pending = false;
          await apply();
        } while (pending);
      } catch (e) {
        out.replaceChildren(note((e as Error).message, 'warn'), button('Try again', () => void live()));
      } finally {
        running = false;
        state.textContent = '';
      }
    };
    const schedule = () => {
      clearTimeout(timer);
      state.textContent = 'updating…';
      timer = setTimeout(() => void live(), 350);
    };
    const num = (el: { valueAsNumber: number }) => (Number.isFinite(el.valueAsNumber) ? Math.max(0, el.valueAsNumber) : 0);

    upSlider.addEventListener('input', () => {
      p.minUpland = toVal(Number(upSlider.value));
      up.value = String(p.minUpland);
      schedule();
    });
    up.addEventListener('input', () => {
      p.minUpland = num(up);
      upSlider.value = toPos(p.minUpland);
      schedule();
    });
    ord.addEventListener('input', () => {
      p.minOrder = Math.round(Number(ord.value));
      ordVal.textContent = p.minOrder ? String(p.minOrder) : 'off';
      schedule();
    });
    const cb = h('wa-checkbox', { size: 's', checked: ctx.cfg.merge }, 'Join into one reach');
    cb.addEventListener('change', () => {
      ctx.cfg.merge = cb.checked;
      schedule();
    });
    root.append(
      h('p', { class: 'muted' }, 'A reach is kept only if it passes both filters. 0 turns a filter off.'),
      field('Minimum upstream area', h('div', { class: 'row' }, upSlider, up), upMax ? `Keeps reaches draining more than this. Largest: ${fmtLen(upMax)}, in the data's units (km² for HydroRIVERS). Logarithmic slider.` : 'No upstream area column.'),
      field('Minimum Strahler order', h('div', { class: 'row' }, ord, ordVal), Number(stats.has_order) ? 'Keeps reaches of this order or higher. Order 1 is a headwater stream.' : 'No order column: computed from the topology.'),
      field('Unbranched stretches', cb),
      state,
      out,
    );
    if (ctx.done[i] && stepResults.has(i)) await showStored(ctx, out, i);
    else void track(live()); // show the first result right away
  },
};

// ---- 4. barriers + snap -----------------------------------------------------

const STATUS_LABELS: Record<string, string> = {
  ok: 'dam, on the river',
  natural: 'natural, on the river',
  duplicate: 'duplicate, dropped',
  headwater: 'at a headwater, dropped',
  outlet: 'at the outlet, dropped',
  confluence: 'on a confluence, dropped',
  unsnapped: 'too far from the river',
  pruned: 'on a pruned stream, dropped',
};
/** Display order of the statuses: placed first, then why the rest was left out. */
const STATUS_ORDER = ['ok', 'natural', 'unsnapped', 'pruned', 'headwater', 'outlet', 'confluence', 'duplicate'];
/** Snap checks the status table already counts; the list below it shows only the others. */
const SNAP_COUNTED = new Set(['snapped', 'duplicates', 'headwater', 'outlet', 'confluence_dropped']);

/** A circle of `radiusM` metres around a lon/lat point, as a polygon (spherical earth). */
function circleAround([lon, lat]: GeoJSON.Position, radiusM: number, n = 64): GeoJSON.Polygon {
  const rad = Math.PI / 180;
  const d = radiusM / 6371008.8;
  const la = lat * rad;
  const ring: GeoJSON.Position[] = [];
  for (let k = 0; k <= n; k++) {
    const t = (2 * Math.PI * k) / n;
    const la2 = Math.asin(Math.sin(la) * Math.cos(d) + Math.cos(la) * Math.sin(d) * Math.cos(t));
    const lo2 = lon * rad + Math.atan2(Math.sin(t) * Math.sin(d) * Math.cos(la), Math.cos(d) - Math.sin(la) * Math.sin(la2));
    ring.push([lo2 / rad, la2 / rad]);
  }
  return { type: 'Polygon', coordinates: [ring] };
}

/** Editor of the passabilities of one kind of barrier: constants, or columns of the layer. */
function passEditor(title: string, hint: string, pc: PassCfg, cols: string[], onChange: () => void): HTMLElement {
  const body = h('div');
  const num = (key: 'up' | 'down', label: string) => {
    const el = numberInput(pc[key], { min: 0, max: 1, step: 0.05 });
    el.addEventListener('input', () => {
      pc[key] = Number.isFinite(el.valueAsNumber) ? el.valueAsNumber : 0;
      onChange();
    });
    return field(label, el);
  };
  const colSel = (key: 'upCol' | 'downCol', label: string) =>
    field(
      label,
      select(cols, pc[key] ?? cols[0], (v) => {
        pc[key] = v;
        onChange();
      }),
    );
  const draw = () => {
    if (pc.mode === 'column' && cols.length) {
      pc.upCol ??= cols[0];
      pc.downCol ??= cols[0];
      body.replaceChildren(h('div', { class: 'two' }, colSel('upCol', '↑ Upstream column'), colSel('downCol', '↓ Downstream column')));
    } else {
      body.replaceChildren(h('div', { class: 'two' }, num('up', '↑ Upstream'), num('down', '↓ Downstream')));
    }
  };
  draw();
  const mode = select(
    [['value', 'One value for every barrier'], ...(cols.length ? [['column', 'A column of the layer'] as [string, string]] : [])],
    pc.mode,
    (v) => {
      pc.mode = v as PassCfg['mode'];
      draw();
      onChange();
    },
  );
  return h('section', { class: 'card' }, h('h3', {}, title), mode, body, h('p', { class: 'muted' }, hint));
}

export const barriersStep: Step = {
  id: 'barriers',
  title: 'Barriers',
  needs: [2],
  async render(ctx, root, i) {
    const s = ctx.cfg.snap;
    const d = ctx.cfg.data;
    const md = numberInput(s.maxDist, { min: 0 });
    const tol = numberInput(s.endpointTol, { min: 0 });
    // an empty or invalid entry keeps the last valid value
    md.addEventListener('input', () => {
      if (Number.isFinite(md.valueAsNumber)) (s.maxDist = Math.max(0, md.valueAsNumber)), stale();
    });
    tol.addEventListener('input', () => {
      if (Number.isFinite(tol.valueAsNumber)) (s.endpointTol = Math.max(0, tol.valueAsNumber)), stale();
    });
    const out = h('div');
    const staleNote = h('div', { role: 'status' });
    // A changed setting makes this step and the later ones out of date. With a finished
    // analysis behind it, nothing is thrown away until the user presses "Read and snap".
    const stale = () => {
      if (ctx.done[i]) {
        staleNote.replaceChildren(note('Settings changed. Later steps keep the old results until you press "Read and snap", which discards them.', 'warn'));
        return;
      }
      ctx.completed(i - 1);
      stepResults.delete(i);
      out.replaceChildren(note('Settings changed. Press "Read and snap".', 'info'));
    };

    const colsOf = (layers: LayerInfo[], layer?: string) =>
      (layers.find((l) => l.name === layer)?.columns ?? []).filter((c) => !/^(geom|geometry)$/i.test(c));
    const isTable = (layers: LayerInfo[], layer?: string) => /coords/.test(layers.find((l) => l.name === layer)?.geometry ?? '');
    const pass = (pc: PassCfg, which: 'up' | 'down') => (pc.mode === 'column' ? (which === 'up' ? pc.upCol : pc.downCol) : pc[which]);

    const run = () =>
      ctx.run('Reading and snapping the barriers', async () => {
        staleNote.replaceChildren();
        const dam = ctx.cfg.pass.dam;
        const tbl = isTable(d.barriersLayers, d.barriersLayer);
        await ctx.geo.barriers(d.barriers!, {
          layer: tbl ? undefined : d.barriersLayer,
          crs: d.barriersCrs,
          id: d.barrierId,
          passU: pass(dam, 'up'),
          passD: pass(dam, 'down'),
          coords: tbl && d.coordX && d.coordY ? [d.coordX, d.coordY] : undefined,
          kind: 'dam',
        });
        if (d.naturals) {
          const nat = ctx.cfg.pass.natural;
          const ntbl = isTable(d.naturalsLayers, d.naturalsLayer);
          await ctx.geo.barriers(d.naturals, {
            layer: ntbl ? undefined : d.naturalsLayer,
            crs: d.naturalsCrs,
            id: d.naturalId,
            passU: pass(nat, 'up'),
            passD: pass(nat, 'down'),
            coords: ntbl && d.naturalCoordX && d.naturalCoordY ? [d.naturalCoordX, d.naturalCoordY] : undefined,
            kind: 'natural',
            append: true,
          });
        }
        const snap = await ctx.geo.snap({ maxDist: s.maxDist, endpointTol: s.endpointTol, atConfluence: s.atConfluence });
        ctx.results.snap = snap;
        resultReady(ctx, i);
        const pts = await ctx.geo.featureCollection(
          `SELECT b.bar_id, b.rc_kind AS kind, COALESCE(s.status, 'unsnapped') AS status,
                  CASE WHEN COALESCE(s.status, 'unsnapped') = 'ok' AND b.rc_kind = 'natural' THEN 'natural'
                       ELSE COALESCE(s.status, 'unsnapped') END AS cat,
                  b.pass_u, b.pass_d, round(s.dist_m, 1) AS dist_m, b.geom
           FROM rc_barriers b LEFT JOIN rc_snap s USING (bar_id)`,
          ['bar_id', 'kind', 'status', 'cat', 'pass_u', 'pass_d', 'dist_m'],
        );
        // a barrier with no kept reach in range: near a pruned stream is the user's own choice, not a failure
        const near = await ctx.geo.nearPruned(s.maxDist);
        for (const f of pts.features) if (f.properties!.cat === 'unsnapped' && near.has(String(f.properties!.bar_id))) f.properties!.cat = 'pruned';
        const counts = new Map<string, number>();
        const damCats = new Map<string, number>();
        let nDams = 0;
        let nNat = 0;
        for (const f of pts.features) {
          const c = String(f.properties!.cat);
          counts.set(c, (counts.get(c) ?? 0) + 1);
          if (f.properties!.kind === 'natural') nNat++;
          else {
            nDams++;
            damCats.set(c, (damCats.get(c) ?? 0) + 1);
          }
        }
        const damsOn = damCats.get('ok') ?? 0;
        ctx.results.damsInFile = nDams;
        ctx.setOutput(i, `${fmtCount(damsOn)} of ${fmtCount(nDams)} dams`);
        const chains = await ctx.geo.geojson('rc_chains', ['chain_id']);
        const prunedReaches = ctx.geo.has('rc_reaches_pre_prune')
          ? await ctx.geo.geojson('rc_reaches_pre_prune', ['rc_id'], 'WHERE rc_id NOT IN (SELECT rc_id FROM rc_reaches)')
          : { type: 'FeatureCollection' as const, features: [] };
        // where each snapped barrier landed, to draw the move
        const landed = new Map<string, GeoJSON.Position>();
        for (const f of (await ctx.geo.featureCollection(
          'SELECT s.bar_id, ST_LineInterpolatePoint(c.geom, s.frac_ll) AS geom FROM rc_snap s JOIN rc_chains c USING (chain_id)',
          ['bar_id'],
        )).features) landed.set(String(f.properties!.bar_id), (f.geometry as GeoJSON.Point).coordinates);
        for (const [id, at] of near) landed.set(id, at); // where a dropped barrier would sit on its pruned stream
        const moved = pts.features.filter((f) => landed.has(String(f.properties!.bar_id)));
        const unreached = pts.features.filter((f) => f.properties!.cat === 'unsnapped');
        const ghosts: GeoJSON.FeatureCollection = { type: 'FeatureCollection', features: moved };
        const links: GeoJSON.FeatureCollection = {
          type: 'FeatureCollection',
          features: moved.map((f) => ({
            type: 'Feature',
            properties: {},
            geometry: { type: 'LineString', coordinates: [(f.geometry as GeoJSON.Point).coordinates, landed.get(String(f.properties!.bar_id))!] },
          })),
        };
        const reach: GeoJSON.FeatureCollection = {
          type: 'FeatureCollection',
          features: unreached.map((f) => ({ type: 'Feature', properties: {}, geometry: circleAround((f.geometry as GeoJSON.Point).coordinates, s.maxDist) })),
        };
        const placed: GeoJSON.FeatureCollection = {
          type: 'FeatureCollection',
          features: pts.features.map((f) => {
            const to = landed.get(String(f.properties!.bar_id));
            return to ? { ...f, geometry: { type: 'Point', coordinates: to } as GeoJSON.Point } : f;
          }),
        };
        const showSnap = h('wa-checkbox', { size: 's', checked: ctx.cfg.snapOnMap }, 'Show snapping on the map');
        showSnap.addEventListener('change', () => {
          ctx.cfg.snapOnMap = !!(showSnap as any).checked;
          void draw();
        });
        const draw = async () => {
          await ctx.map.clear();
          ctx.map.setLegend(null);
          await ctx.map.setData('removed', 'line', prunedReaches, { color: RIVER_REMOVED, width: 0.8 });
          await ctx.map.setData('chains', 'line', chains, { color: RIVER_BACKDROP, width: 1 });
          const on = ctx.cfg.snapOnMap;
          if (on) {
            await ctx.map.setData('snap-reach', 'line', reach, { color: STATUS_COLORS.unsnapped ?? RIVER_MUTED, width: 1.2, dash: [2, 2] });
            await ctx.map.setData('snap-links', 'line', links, { color: RIVER_MUTED, width: 1.2, dash: [1, 1.5] });
            await ctx.map.setData('snap-ghosts', 'point', ghosts, { color: RIVER_MUTED, radius: 3, ring: true, opacity: 0.8 });
          }
          await ctx.map.setData('barriers', 'point', on ? placed : pts, { categories: { prop: 'cat', colors: STATUS_COLORS }, ring: ['natural'], radius: 4.5 }, (p) => ({
            title: `${p.kind === 'natural' ? 'Natural barrier' : 'Dam'} ${String(p.bar_id).replace(/^nat_/, '')}`,
            rows: [
              ['Status', STATUS_LABELS[p.cat] ?? p.cat],
              ['Passability ↑ / ↓', `${fmt(p.pass_u, 3)} / ${fmt(p.pass_d, 3)}`],
              ...(p.dist_m != null ? ([['Distance to river', `${p.dist_m} m`]] as [string, string][]) : []),
            ],
          }));
          await ctx.map.fitTo(chains);
          ctx.map.setKeyLegend('Barrier status', statuses.map((k) => [k, counts.get(k)!] as const).map(([k, n]) => ({ label: `${STATUS_LABELS[k] ?? k}: ${fmtCount(n)}`, color: STATUS_COLORS[k] ?? RIVER_MUTED, ring: k === 'natural' })));
        };
        const statuses = STATUS_ORDER.filter((k) => counts.get(k)).concat([...counts.keys()].filter((k) => !STATUS_ORDER.includes(k)));
        const tally = h('table', { class: 'tally' },
          h('tbody', {}, statuses.map((k) => h('tr', {},
            h('td', {}, h('i', { class: 'dot', style: markerStyle(STATUS_COLORS[k] ?? RIVER_MUTED, k === 'natural') }), STATUS_LABELS[k] ?? k),
            h('td', { class: 'num' }, fmtCount(counts.get(k)!)),
          ))),
          h('tfoot', {}, h('tr', {}, h('td', {}, d.naturals ? `in the files (${fmtCount(nDams)} dams, ${fmtCount(nNat)} natural)` : 'dams in the file'), h('td', { class: 'num' }, fmtCount(pts.features.length)))),
        );
        const fix = counts.get('unsnapped') ? h('p', { class: 'muted' }, `"Too far" means more than ${fmt(s.maxDist)} m from any reach. Raise the snapping distance.`) : null;
        const prunedNote = counts.get('pruned')
          ? h('p', { class: 'muted' }, d.isExample ? `The tutorial keeps ${fmtCount(damsOn)} dams; ${fmtCount(counts.get('pruned')!)} lie on streams pruned in step 3.` : 'To keep these, lower the pruning threshold (step 3).')
          : null;
        const others = ctx.geo.checks.filter((c) => !(c.stage === 'barriers' && SNAP_COUNTED.has(c.check)));
        const summary = h('div', { class: 'result-block' }, h('h3', {}, 'Result'), tally, showSnap, fix, prunedNote, checksOf(others, ['barriers'], undefined, ctx), nextButton(ctx, i, ctx.geo.checks));
        store(i, { summary, redraw: draw });
        out.replaceChildren(summary);
        settings.open = false; // the result comes first; the settings stay one click away
        await draw();
      });

    const settings = h('details', { class: 'fold', open: !stepResults.has(i) }, h('summary', {}, 'Barrier settings'));
    settings.append(
      passEditor('Dam passability', '1 = passable, 0 = blocked.', ctx.cfg.pass.dam, colsOf(d.barriersLayers, d.barriersLayer), stale),
      d.naturals
        ? passEditor('Natural barrier passability', 'Waterfalls usually: ↑ near 0, ↓ near 1.', ctx.cfg.pass.natural, colsOf(d.naturalsLayers, d.naturalsLayer), stale)
        : h('p', { class: 'muted' }, 'No natural barriers loaded. They are optional; add them in step 1.'),
      field('Maximum snapping distance (m)', md),
      field('End-of-reach tolerance (m)', tol, 'A barrier this close to a reach end moves to the confluence; two barriers this close are duplicates.'),
      field('Barriers on a confluence', select([['links', 'Place on the incoming links'], ['drop', 'Drop (as in the original tutorial)']], s.atConfluence, (v) => ((s.atConfluence = v as typeof s.atConfluence), stale()))),
    );
    root.append(
      kv([['Dams', `${d.barriers?.name ?? ''}${d.barriersLayer ? ` / ${d.barriersLayer}` : ''}`], ...(d.naturals ? ([['Natural barriers', `${d.naturals.name}${d.naturalsLayer ? ` / ${d.naturalsLayer}` : ''}`]] as [string, string][]) : [])]),
      settings,
      staleNote,
      runButton('Read and snap', run),
      out,
    );
    await showStored(ctx, out, i);
  },
};

// ---- 5. build -------------------------------------------------------

export const buildStep: Step = {
  id: 'build',
  title: 'Build',
  needs: [3],
  async render(ctx, root, i) {
    const b = ctx.cfg.build;
    const derived = h('wa-textarea', { rows: 5, size: 's', spellcheck: false, placeholder: 'wul = exp(-rc_upland / 50000) * length', 'aria-describedby': 'derived-error', value: ctx.cfg.derived });
    const derivedError = h('p', { class: 'note warn', id: 'derived-error', role: 'alert', hidden: true });
    const showDerivedError = (msg: string | null) => {
      derivedError.hidden = !msg;
      derivedError.textContent = msg ?? '';
      derived.setAttribute('aria-invalid', String(!!msg));
    };
    const validateDerived = () => showDerivedError(ctx.cfg.derived.trim() ? checkDerived(ctx.cfg.derived, ctx.net ? numericColumns(ctx.net) : null) : null);
    let derivedTimer: ReturnType<typeof setTimeout> | undefined;
    derived.addEventListener('input', () => {
      ctx.cfg.derived = derived.value ?? '';
      clearTimeout(derivedTimer);
      derivedTimer = setTimeout(validateDerived, 400);
    });
    derived.addEventListener('blur', validateDerived);
    /** Puts a column name at the cursor of the expression box, as Datawrapper's tooltip chips do. */
    type Box = HTMLElement & { value: string; setRangeText(s: string, a?: number, b?: number, m?: string): void; setSelectionRange(a: number, b: number): void; focus(): void };
    const ta = derived as Box;
    const edited = () => {
      ta.focus();
      ctx.cfg.derived = ta.value ?? '';
      clearTimeout(derivedTimer);
      derivedTimer = setTimeout(validateDerived, 400);
    };
    /** Puts text at the cursor; back moves the cursor left (inside the brackets of a function). */
    const insertAtCursor = (text: string, back = 0) => {
      ta.setRangeText(text, undefined, undefined, 'end');
      if (back) {
        const at = (ta as unknown as { input: HTMLTextAreaElement }).input?.selectionEnd;
        if (at !== undefined) ta.setSelectionRange(at - back, at - back);
      }
      edited();
    };
    /** Adds a whole line at the end of the box. */
    const addLine = (line: string) => {
      const v = ta.value ?? '';
      ta.value = v && !v.endsWith('\n') ? `${v}\n${line}` : `${v}${line}`;
      edited();
    };
    const chipRow = (label: string, items: [string, () => void, string?][]) =>
      h('div', { class: 'chips', role: 'group', 'aria-label': label },
        h('span', { class: 'muted' }, `${label}:`),
        ...items.map(([text, onClick, title]) => h('button', { type: 'button', class: 'chip chip-insert', title: title ?? `Insert ${text}`, onClick }, text)));
    const EXAMPLES: [string, string, string[]][] = [
      ['wul = exp(-rc_upland / 50000) * length', 'Length weighted by a decay with the upstream area', ['rc_upland', 'length']],
      ['big = ifelse(rc_order >= 3, length, 0)', 'Only reaches of order 3 or more count', ['rc_order', 'length']],
      ['root = sqrt(length)', 'Square root of the length', ['length']],
    ];
    const help = h('div');
    /** Redrawn after each build: the columns exist only once the network does. */
    const refreshHelp = () => {
      const cols = ctx.net ? numericColumns(ctx.net) : [];
      const examples = EXAMPLES.filter(([, , need]) => need.every((c) => cols.includes(c)));
      help.replaceChildren(...[
        examples.length ? chipRow('Examples', examples.map(([line, title]) => [line, () => addLine(line), `${title} (adds the line)`])) : null,
        cols.length ? chipRow('Columns', cols.map((c) => [c, () => insertAtCursor(c)])) : h('p', { class: 'muted' }, 'Build the network to list its columns.'),
        chipRow('Functions', FORMULA_FUNCTIONS.map((f) => [`${f}()`, () => insertAtCursor(`${f}()`, 1)])),
      ].filter((x) => x !== null) as HTMLElement[]);
    };
    refreshHelp();
    const out = h('div');

    const sendNet = async () => {
      const n = ctx.net!;
      // the engine copy also carries the natural-state passabilities (dams open), for the analysis baseline
      await ctx.engine.setNetwork({ ...(withNaturalPass(n) ?? n), geometry: undefined, barrierGeometry: undefined });
    };

    const run = () =>
      ctx.run('Splitting reaches and building the network', async () => {
        await ctx.geo.split();
        ctx.net = await ctx.geo.build({ lengthUnit: b.lengthUnit });
        if (ctx.cfg.derived.trim()) ctx.net = applyDerived(ctx.net, ctx.cfg.derived);
        refreshHelp();
        await sendNet();
        ctx.results.index = undefined;
        ctx.results.dindex = undefined;
        resultReady(ctx, i);
        const net = ctx.net;
        const gone = await networksPruned(ctx);
        const nodes = await ctx.geo.featureCollection('SELECT node_id, round(length_m / 1000, 3) AS length_km, geom FROM rc_nodes', ['node_id', 'length_km']);
        ctx.results.nodesGeo = nodes;
        await ctx.setBase(nodes);
        const nDams = (net.edges.type as string[]).filter((t) => t === 'dam').length;
        ctx.setOutput(i, `${fmtCount(net.ids.length)} reaches, ${fmtCount(nDams)} dams`);
        const nNat = (net.edges.type as string[]).filter((t) => t === 'natural').length;
        const total = (net.nodes.length as Float64Array).reduce((a, x) => a + x, 0);
        const passOf = new Map<string, [number, number]>();
        (net.edges.id_barrier as (string | null)[]).forEach((b, e) => {
          if (b !== null) passOf.set(b, [(net.edges.pass_u as Float64Array)[e], (net.edges.pass_d as Float64Array)[e]]);
        });
        const barrierPts = (type: string): GeoJSON.FeatureCollection => ({
          type: 'FeatureCollection',
          features: (net.barrierGeometry ?? [])
            .filter((bg) => bg.type === type)
            .map((bg) => ({ type: 'Feature', properties: { id_barrier: bg.id_barrier, pu: passOf.get(bg.id_barrier)?.[0], pd: passOf.get(bg.id_barrier)?.[1] }, geometry: parseWktPoint(bg.wkt) })),
        });
        const tip = (label: string) => (p: Record<string, any>) => ({
          title: `${label} ${String(p.id_barrier).replace(/^nat_/, '')}`,
          rows: [['Passability ↑ / ↓', `${fmt(p.pu, 3)} / ${fmt(p.pd, 3)}`]] as [string, string][],
        });
        const draw = async () => {
          await ctx.map.clear();
          ctx.map.setLegend(null);
          await ctx.map.setData('nodes', 'line', nodes, { color: RIVER, width: 1.5 }, (p) => ({ title: `Reach ${p.node_id}`, rows: [['Length', `${fmt(p.length_km, 4)} km`]] }));
          await ctx.map.setData('dams', 'point', barrierPts('dam'), { color: DAM, radius: 4 }, tip('Dam'));
          await ctx.map.setData('naturals', 'point', barrierPts('natural'), { color: NATURAL, radius: 4, ring: true }, tip('Natural barrier'));
          await ctx.map.fitTo(nodes);
          ctx.map.setKeyLegend('Network', [{ label: 'river reach', color: RIVER }, { label: `dam: ${fmtCount(nDams)}`, color: DAM }, ...(nNat ? [{ label: `natural barrier: ${fmtCount(nNat)}`, color: NATURAL, ring: true }] : [])]);
        };
        const summary = h('div', {}, kv([
          ['Reaches', net.ids.length], ['Links', net.edges.from.length], ['Links with a dam', nDams],
          ...(nNat ? ([['Links with a natural barrier', nNat]] as [string, number][]) : []),
          ['Networks', `${net.netNames.length}${gone ? ` (${gone} removed by pruning)` : ''}`], [`Length (${b.lengthUnit})`, fmtLen(total)],
        ]), networkReport(ctx), nextButton(ctx, i, [...ctx.geo.checks, ...networkChecks(net)]));
        store(i, { summary, redraw: draw });
        out.replaceChildren(summary);
        await draw();
      });

    const apply = () =>
      ctx.run('Computing weights', async () => {
        if (!ctx.net) throw new Error('Build the network first.');
        const bad = checkDerived(ctx.cfg.derived, numericColumns(ctx.net));
        showDerivedError(bad);
        if (bad) return;
        ctx.net = applyDerived(ctx.net, ctx.cfg.derived);
        await sendNet();
        ctx.results.index = undefined;
        ctx.results.dindex = undefined;
        refreshHelp();
        out.append(note('Weights added to the network.', 'ok'));
      });

    root.append(
      field('Length unit of the network', select([['km', 'kilometres'], ['m', 'metres'], ['10km', '10 km (as in the original tutorial)']], b.lengthUnit, (v) => (b.lengthUnit = v as typeof b.lengthUnit)), 'Lengths are geodesic (WGS84). Decay parameters use this unit.'),
      runButton('Build the network', run),
      out,
      h('details', { class: 'advanced' },
        h('summary', {}, 'Derived weights (optional)'),
        h('p', { class: 'muted' }, 'One per line: name = expression, in R syntax (+ - * / ^ %% < > == & |). Click to insert.'),
        help,
        field('Weight expressions', derived),
        derivedError,
        button('Apply to the network', apply),
      ),
    );
    await showStored(ctx, out, i);
  },
};

/** Numeric reach columns that a derived-weight expression can use by name. */
function numericColumns(net: NonNullable<Ctx['net']>): string[] {
  return Object.keys(net.nodes).filter((k) => /^[A-Za-z_][A-Za-z0-9_]*$/.test(k) && net.nodes[k] instanceof Float64Array);
}

/**
 * Checks "name = expression" lines without a network: the line shape, the syntax and, when the
 * column names are known, names that do not exist. Returns the first problem in plain words.
 */
export function checkDerived(code: string, columns: string[] | null): string | null {
  const known = columns ? [...columns] : [];
  for (const line of formulaLines(code)) {
    const m = splitFormulaLine(line);
    if (!m) return `Cannot read "${line}": write it as name = expression.`;
    const [name, expr] = m;
    let fn: (...a: number[]) => unknown;
    try {
      fn = compileFormula(expr, known);
    } catch (e) {
      return `The expression for ${name} is not valid: ${(e as Error).message}`;
    }
    if (columns) {
      try {
        fn(...known.map(() => 1));
      } catch (e) {
        if (e instanceof ReferenceError) return `${name}: ${(e as Error).message}. Use one of the columns listed above.`;
      }
    }
    known.push(name);
  }
  return null;
}

export function parseWktPoint(wkt: string): GeoJSON.Point {
  const m = /POINT\s*\(\s*([-\d.eE+]+)\s+([-\d.eE+]+)\s*\)/.exec(wkt);
  if (!m) throw new Error(`Cannot parse ${wkt}`);
  return { type: 'Point', coordinates: [Number(m[1]), Number(m[2])] };
}

/** Evaluates "name = expression" lines per reach (the web version of rc_set_weights). */
export function applyDerived(net: NonNullable<Ctx['net']>, code: string): NonNullable<Ctx['net']> {
  const lines = formulaLines(code);
  if (!lines.length) return net;
  return setWeights(net, (nodes) => {
    const n = net.ids.length;
    const scope: Record<string, Col> = { ...nodes };
    const added: Record<string, Col> = {};
    for (const line of lines) {
      const m = splitFormulaLine(line);
      if (!m) throw new Error(`Cannot read "${line}": write it as name = expression.`);
      const [name, expr] = m;
      if (name === net.id) throw new Error('The reach identifier column cannot be changed.');
      const names = Object.keys(scope).filter((k) => /^[A-Za-z_][A-Za-z0-9_]*$/.test(k) && scope[k] instanceof Float64Array);
      let fn: (...a: number[]) => number;
      try {
        fn = compileFormula(expr, names);
      } catch (e) {
        throw new Error(`The expression for ${name} is not valid: ${(e as Error).message}`);
      }
      const out = new Float64Array(n);
      const cols = names.map((k) => scope[k] as Float64Array);
      for (let v = 0; v < n; v++) out[v] = fn(...cols.map((c) => c[v]));
      scope[name] = out;
      added[name] = out;
    }
    return added;
  });
}

/** Checks of the network just built, and the full list of every check of the run. */
function networkReport(ctx: Ctx): HTMLElement {
  const net = ctx.net ? networkChecks(ctx.net) : [];
  const all: Check[] = [...ctx.geo.checks, ...net];
  const bad = all.filter((c) => c.severity === 'warning' || c.severity === 'error').length;
  const t: Table = {
    severity: all.map((c) => c.severity),
    stage: all.map((c) => c.stage),
    check: all.map((c) => checkTitle(c)),
    n: Float64Array.from(all.map((c) => c.n)),
    message: all.map((c) => c.message),
    hint: all.map((c) => c.hint ?? ''),
  };
  return h('div', {},
    checksOf(net, [...new Set(net.map((c) => c.stage))], undefined, ctx),
    h('details', { class: 'fold' },
      h('summary', {}, h('span', { class: 'fold-title' }, 'All checks'), h('span', { class: bad ? 'badge warn' : 'badge ok' }, bad ? `${bad} flagged` : 'passed')),
      tableEl(t, ['severity', 'stage', 'check', 'n', 'message', 'hint'], { labels: { severity: 'Result', stage: 'Step', check: 'Check', n: 'Count', message: 'What was found', hint: 'What to do' }, cellClass: (c, v) => (c === 'severity' ? `sev-${v}` : undefined), limit: 100 }),
    ),
    flaggedIds(all),
  );
}

/** One collapsible row per flagged check, with its count, listing the ids it found. */
function flaggedIds(all: Check[]): HTMLElement | null {
  const rows = all.filter((c) => c.ids.length && c.severity !== 'ok');
  if (!rows.length) return null;
  return h('div', { class: 'id-list' },
    h('div', { class: 'id-list-head' }, 'Flagged ids'),
    ...rows.map((c) => h('details', { class: `id-row sev-row-${c.severity}` },
      h('summary', {}, h('span', { class: 'id-row-title' }, checkTitle(c)), h('span', { class: 'badge' }, String(c.n))),
      h('p', { class: 'ids' }, c.ids.slice(0, 200).join(', ') + (c.ids.length > 200 ? ' …' : '')),
    )),
  );
}

export { field };
