// Step 1: data (the bundled Ebro example, or the user's own files).
import { type LayerInfo, type Source, listLayers } from '../geo/pipeline';
import type { Ctx, DataCfg } from './ctx';
import { button, field, fileInput, h, numberInput, select, setPrimary, type WaButton } from './dom';
import { type Step, note, track } from './step';

export const ADAPTER_LABELS: Record<DataCfg['adapter'], string> = {
  hydrorivers_v1: 'HydroRIVERS v1',
  hydrosheds_v2: 'HydroSHEDS v2',
  generic: 'Other (choose the id columns)',
};

const MAIN_EXT = ['gpkg', 'geojson', 'json', 'shp', 'parquet', 'csv', 'tsv', 'txt'];

/** Groups picked files into a Source: the main file plus its sidecars (same basename). */
export async function sourceFromFiles(files: FileList | File[]): Promise<Source> {
  const list = [...files];
  const ext = (n: string) => n.toLowerCase().split('.').pop() ?? '';
  const base = (n: string) => n.replace(/\.[^.]+$/, '');
  const main = list.find((f) => MAIN_EXT.includes(ext(f.name)));
  if (!main) throw new Error(`Unsupported file. Pick one of: ${MAIN_EXT.join(', ')}. A shapefile needs its .dbf, .shx and .prj.`);
  const side = list.filter((f) => f === main || (ext(main.name) === 'shp' && base(f.name) === base(main.name)));
  const out: Source = { name: main.name, files: [] };
  for (const f of side) out.files.push({ name: f.name, data: new Uint8Array(await f.arrayBuffer()) });
  return out;
}

function pickLayer(layers: LayerInfo[], re: RegExp, geom?: RegExp): string | undefined {
  return (
    layers.find((l) => re.test(l.name))?.name ??
    layers.find((l) => (geom ? geom.test(l.geometry) : true))?.name ??
    layers[0]?.name
  );
}

/** One barrier layer (dams or natural barriers), seen through the flat fields of DataCfg. */
interface Slot {
  src: Source | undefined;
  layers: LayerInfo[];
  layer: string | undefined;
  id: string | undefined;
  crs: number | undefined;
  coordX: string | undefined;
  coordY: string | undefined;
}

function slot(d: DataCfg, kind: 'dam' | 'natural'): Slot {
  const dam = kind === 'dam';
  return {
    get src() { return dam ? d.barriers : d.naturals; },
    set src(v) { if (dam) d.barriers = v; else d.naturals = v; },
    get layers() { return dam ? d.barriersLayers : d.naturalsLayers; },
    set layers(v) { if (dam) d.barriersLayers = v; else d.naturalsLayers = v; },
    get layer() { return dam ? d.barriersLayer : d.naturalsLayer; },
    set layer(v) { if (dam) d.barriersLayer = v; else d.naturalsLayer = v; },
    get id() { return dam ? d.barrierId : d.naturalId; },
    set id(v) { if (dam) d.barrierId = v; else d.naturalId = v; },
    get crs() { return dam ? d.barriersCrs : d.naturalsCrs; },
    set crs(v) { if (dam) d.barriersCrs = v; else d.naturalsCrs = v; },
    get coordX() { return dam ? d.coordX : d.naturalCoordX; },
    set coordX(v) { if (dam) d.coordX = v; else d.naturalCoordX = v; },
    get coordY() { return dam ? d.coordY : d.naturalCoordY; },
    set coordY(v) { if (dam) d.coordY = v; else d.naturalCoordY = v; },
  };
}

export const dataStep: Step = {
  id: 'data',
  title: 'Data',
  needs: [],
  render(ctx, root) {
    const d = ctx.cfg.data;

    const intro = h(
      'section',
      { class: 'intro' },
      h('p', { class: 'lead' }, 'Measures river connectivity (DCI, PCI and relatives) and ranks dams by the gain from fixing each one.'),
    );

    const loadExample = () =>
      track(
        ctx.run('Loading the example', async () => {
          const res = await fetch(`${import.meta.env.BASE_URL}example/ebro.gpkg`);
          if (!res.ok) throw new Error(`Could not fetch the example (HTTP ${res.status}).`);
          const src: Source = { name: 'ebro.gpkg', files: [{ name: 'ebro.gpkg', data: new Uint8Array(await res.arrayBuffer()) }] };
          d.rivers = src;
          d.barriers = src;
          d.naturals = undefined;
          d.riversLayers = d.barriersLayers = await listLayers(ctx.db, src);
          d.riversLayer = 'rivers';
          d.barriersLayer = 'dams';
          d.adapter = 'hydrorivers_v1';
          d.barrierId = 'dam_id';
          d.isExample = true;
          ctx.cfg.pass.dam = { mode: 'value', up: 0.1, down: 0.8 };
          ctx.cfg.prune.minUpland = 80;
          ctx.setOutput(0, 'Ebro example');
          ctx.completed(0);
          ctx.goto(1);
        }),
      );

    // Loading the example replaces the data and discards every later step: ask first if there is work to lose.
    const exampleAction = h('div', { class: 'example-action' });
    // the example is the main action until the user has picked both of their own layers
    const exampleBtn = (label: string) => button(label, () => void track(Promise.resolve(askFirst())), { primary: true, attrs: { 'data-run': '', 'data-example': '' } });
    const drawAction = () => { exampleAction.replaceChildren(exampleBtn(d.isExample && ctx.done[0] ? 'Reload the Ebro example' : 'Load the Ebro example')); syncUse(); };
    const askFirst = () => {
      const later = ctx.done.slice(1).filter(Boolean).length;
      if (!later) return loadExample();
      const keep = button('Keep my work', drawAction);
      const replace = button('Replace', () => void loadExample(), { danger: true });
      exampleAction.replaceChildren(
        note(`Discard the data and the results of ${later} later ${later === 1 ? 'step' : 'steps'}?`, 'warn'),
        h('div', { class: 'buttons' }, keep, replace),
      );
      keep.focus();
      return undefined;
    };

    // "Use these files" waits for both layers; "Load the example" is outlined once it is ready
    const useBtn: WaButton = button('Use these files', () => {
      ctx.setOutput(0, d.rivers!.name);
      ctx.completed(0);
      ctx.goto(1);
    }, { attrs: { 'data-run': '', disabled: true } });
    function syncUse(): void {
      const ok = !!d.rivers && !!d.barriers && !d.isExample;
      useBtn.disabled = !ok;
      useBtn.title = ok ? '' : !d.rivers || d.isExample ? 'Pick a river layer first' : 'Pick a barrier layer first';
      setPrimary(useBtn, ok);
      const ex = exampleAction.querySelector<WaButton>('[data-example]');
      if (ex) setPrimary(ex, !ok);
    }
    /** Own files replace the example: nothing of it may stay half-selected. */
    const leaveExample = () => {
      if (!d.isExample) return;
      d.isExample = false;
      d.rivers = d.barriers = undefined;
      d.riversLayers = d.barriersLayers = [];
      d.barrierId = undefined;
      dams.draw();
    };
    drawAction();

    const example = h(
      'section',
      { class: 'card start' },
      h('h3', {}, 'Start with the Ebro example'),
      h('p', { class: 'muted' }, '4 985 HydroRIVERS reaches and 224 dams, with the tutorial settings.'),
      exampleAction,
      h('p', { class: 'muted attribution' }, 'River data: HydroRIVERS (Lehner & Grill 2013), under the HydroSHEDS licence.'),
    );

    // ---- rivers ----
    const riversPanel = h('div');
    const drawRivers = () => {
      riversPanel.replaceChildren();
      if (!d.rivers || d.isExample) return;
      const cols = d.riversLayers.find((l) => l.name === d.riversLayer)?.columns ?? [];
      const colSel = (key: keyof typeof d.mapping, optional = false) => {
        const s = select([...(optional ? [['', '(none)'] as [string, string]] : []), ...cols.map((c) => [c, c] as [string, string])], d.mapping[key]);
        s.addEventListener('change', () => (d.mapping[key] = String(s.value ?? '')));
        return s;
      };
      riversPanel.append(
        field('Layer', select(d.riversLayers.map((l) => [l.name, `${l.name} (${l.geometry})`] as [string, string]), d.riversLayer, (v) => { d.riversLayer = v; drawRivers(); })),
        field(
          'Data source',
          select([['hydrorivers_v1', 'HydroRIVERS v1 (columns HYRIV_ID, NEXT_DOWN, ...)'], ['hydrosheds_v2', 'HydroSHEDS v2 (columns STRM_ID, STRM_DN, ...)'], ['generic', ADAPTER_LABELS.generic]], d.adapter, (v) => {
            d.adapter = v as typeof d.adapter;
            drawRivers();
          }),
        ),
      );
      if (d.adapter === 'generic') {
        riversPanel.append(
          field('Reach id', colSel('id')),
          field('Downstream reach id', colSel('down_id'), 'An empty or unknown id marks an outlet.'),
          field('Length (km), optional', colSel('length_km', true)),
          field('Upstream area, optional', colSel('upland', true)),
          field('Strahler order, optional', colSel('order', true)),
        );
      }
      const crs = numberInput(d.riversCrs ?? NaN, { min: 1 });
      if (d.riversCrs === undefined) crs.value = '';
      crs.placeholder = 'auto';
      crs.addEventListener('change', () => (d.riversCrs = crs.value ? Number(crs.value) : undefined));
      riversPanel.append(field('EPSG code, if the file has none', crs, 'Empty reads it from the file, or assumes lon/lat (4326).'));
    };
    const riversPick = fileInput('Choose river network files', '.gpkg,.geojson,.json,.shp,.dbf,.shx,.prj,.cpg,.parquet', (files) =>
      ctx.run('Reading the river layer', async () => {
        const src = await sourceFromFiles(files);
        leaveExample();
        d.rivers = src;
        d.riversLayers = await listLayers(ctx.db, src);
        d.riversLayer = pickLayer(d.riversLayers, /river|stream|reach|line/i, /LINE/i);
        const cols = d.riversLayers.find((l) => l.name === d.riversLayer)?.columns ?? [];
        d.adapter = cols.includes('HYRIV_ID') ? 'hydrorivers_v1' : cols.includes('STRM_ID') ? 'hydrosheds_v2' : 'generic';
        if (d.adapter === 'generic') {
          d.mapping.id = cols.find((c) => /^id$/i.test(c)) ?? cols[0] ?? '';
          d.mapping.down_id = cols.find((c) => /down|next/i.test(c)) ?? cols[1] ?? '';
        }
        drawRivers();
        syncUse();
      }),
    );

    // ---- barrier layers (dams, natural barriers) ----
    const barrierBlock = (kind: 'dam' | 'natural', title: string, blurb: string, nameRe: RegExp, optional: boolean) => {
      const sl = slot(d, kind);
      const panel = h('div');
      const draw = () => {
        panel.replaceChildren();
        if (!sl.src || (d.isExample && kind === 'dam')) return;
        const lay = sl.layers.find((l) => l.name === sl.layer);
        const cols = lay?.columns ?? [];
        const isTable = /coords/.test(lay?.geometry ?? '');
        panel.append(
          field('Layer', select(sl.layers.map((l) => [l.name, `${l.name} (${l.geometry})`] as [string, string]), sl.layer, (v) => { sl.layer = v; draw(); })),
          field('Barrier id column', select([['', '(row number)'], ...cols.map((c) => [c, c] as [string, string])], sl.id ?? '', (v) => (sl.id = v || undefined))),
        );
        if (isTable) {
          const xs = select(cols, sl.coordX ?? cols.find((c) => /^(lon|long|x)/i.test(c)) ?? cols[0], (v) => (sl.coordX = v));
          const ys = select(cols, sl.coordY ?? cols.find((c) => /^(lat|y)/i.test(c)) ?? cols[1], (v) => (sl.coordY = v));
          sl.coordX = String(xs.value ?? '');
          sl.coordY = String(ys.value ?? '');
          panel.append(field('Longitude column', xs), field('Latitude column', ys));
        }
        const crs = numberInput(sl.crs ?? NaN, { min: 1 });
        if (sl.crs === undefined) crs.value = '';
        crs.placeholder = 'auto';
        crs.addEventListener('change', () => (sl.crs = crs.value ? Number(crs.value) : undefined));
        panel.append(field('EPSG code, if the file has none', crs, 'Empty reads it from the file, or assumes lon/lat (4326).'));
        if (optional) {
          panel.append(button('Remove this layer', () => { sl.src = undefined; sl.layers = []; pick.reset(); draw(); syncUse(); }));
        }
      };
      const pick = fileInput(`Choose ${title.toLowerCase()} files`, '.gpkg,.geojson,.json,.shp,.dbf,.shx,.prj,.cpg,.parquet,.csv,.tsv,.txt', (files) =>
        ctx.run(`Reading the ${title.toLowerCase()}`, async () => {
          const src = await sourceFromFiles(files);
          leaveExample();
          sl.src = src;
          sl.layers = await listLayers(ctx.db, src);
          sl.layer = pickLayer(sl.layers, nameRe, /POINT/i);
          draw();
          syncUse();
        }),
      );
      draw();
      return { el: h('div', {}, h('h3', {}, title), h('p', { class: 'muted' }, blurb), pick.el, panel), draw };
    };
    const dams = barrierBlock('dam', 'Dams and other barriers', 'Points, polygons (as centroids) or a CSV with lon/lat. These are ranked.', /dam|barrier|weir|obstacle|reservoir/i, false);
    const naturals = barrierBlock('natural', 'Natural barriers (optional)', 'Waterfalls and similar. They lower connectivity but are not ranked.', /fall|cascade|natural|rapid/i, true);

    const own = h(
      'details',
      { class: 'advanced own-data', open: !!d.rivers && !d.isExample },
      h('summary', {}, 'Use your own data instead'),
      h('h3', {}, 'River layer'),
      h('p', { class: 'muted' }, 'GeoPackage, GeoJSON, shapefile (.shp with .dbf, .shx and .prj) or GeoParquet. Each reach needs a downstream id.'),
      riversPick.el,
      riversPanel,
      dams.el,
      naturals.el,
      useBtn,
    );
    own.addEventListener('change', () => (own.open = true));
    drawRivers();

    root.append(
      intro,
      example,
      own,
    );
  },
};

export type { Ctx };
