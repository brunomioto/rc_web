// MapLibre GL wrapper: no basemap (the app works offline); layers are GeoJSON
// sources styled by a fixed colour or by a numeric property. Tooltips are small
// cards: they follow the pointer on hover and pin on click; they never outlive
// the layer they describe.
import maplibregl from 'maplibre-gl';
import 'maplibre-gl/dist/maplibre-gl.css';
import { h, fmtPlain } from './dom';
import { HALO, MAP_BG, RAMP, RING_WIDTH, RIVER, RIVER_MUTED, markerStyle } from './palette';

export const VIRIDIS = RAMP;

export interface ColorBy {
  prop: string;
  min: number;
  max: number;
  /** Colour ramp, low to high. */
  ramp?: string[];
  label?: string;
  /** Unit printed after the two end values of the legend, for example " %". */
  unit?: string;
}

export interface LayerStyle {
  color?: string;
  colorBy?: ColorBy;
  width?: number;
  radius?: number;
  /** Radius scaled by a numeric property: [prop, min, max, rMin, rMax]. */
  radiusBy?: [string, number, number, number, number];
  opacity?: number;
  /** Categorical colours for a string property. */
  categories?: { prop: string; colors: Record<string, string>; fallback?: string };
  /** Draw points as unfilled rings: all of them (true), or the listed values of the category property. */
  ring?: boolean | string[];
  /** Dash pattern of a line layer (in line widths), e.g. [2, 2]. */
  dash?: number[];
}


/** What a tooltip shows: a title and a few label / value rows. */
export interface Tip {
  title: string;
  rows: [string, string][];
}
export type TipFn = (props: Record<string, any>) => Tip;

function colorExpr(c: ColorBy): maplibregl.ExpressionSpecification {
  const ramp = c.ramp ?? VIRIDIS;
  if (!(c.max > c.min)) return ramp[ramp.length - 1] as any;
  const stops: (number | string)[] = [];
  ramp.forEach((col, i) => stops.push(c.min + ((c.max - c.min) * i) / (ramp.length - 1), col));
  return ['interpolate', ['linear'], ['to-number', ['get', c.prop], c.min], ...stops] as any;
}

function tipEl(t: Tip): HTMLElement {
  return h(
    'div',
    { class: 'rc-tip-body' },
    h('div', { class: 'rc-tip-title' }, t.title),
    t.rows.length
      ? h('dl', {}, t.rows.flatMap(([k, v]) => [h('dt', {}, k), h('dd', {}, v)]))
      : null,
  );
}

interface Handlers {
  click: (e: any) => void;
  move: (e: any) => void;
  leave: () => void;
}

/** Marker radius factor by zoom: 1 at basin scale, larger when zoomed in to a few reaches. */
const ZOOM_GROWTH: [number, number][] = [[6, 1], [10, 1.6], [14, 2.4]];

/** Four corners of a frame: the "fit to extent" icon. */
const FIT_ICON =
  '<svg viewBox="0 0 20 20" width="18" height="18" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">' +
  '<path d="M3 7.5V3h4.5M12.5 3H17v4.5M17 12.5V17h-4.5M7.5 17H3v-4.5"/></svg>';

/** A map control with one icon button, in the same group style as the zoom buttons. */
function wholeControl(onClick: () => void): maplibregl.IControl {
  const btn = h('button', { type: 'button', class: 'whole-btn', title: 'Whole network', 'aria-label': 'Whole network', onClick });
  btn.innerHTML = FIT_ICON;
  const el = h('div', { class: 'maplibregl-ctrl maplibregl-ctrl-group' }, btn);
  return { onAdd: () => el, onRemove: () => el.remove() };
}

export class MapView {
  readonly map: maplibregl.Map;
  private legend: HTMLElement;
  private ready: Promise<void>;
  private kinds = new Map<string, 'line' | 'point'>();
  private handlers = new Map<string, Handlers>();
  private hover: maplibregl.Popup | null = null;
  private pinned: maplibregl.Popup | null = null;
  /** The view of the last `fitTo`: what the "Whole network" control returns to. */
  private home: maplibregl.LngLatBounds | null = null;
  private homePadding = 40;

  constructor(container: HTMLElement) {
    this.map = new maplibregl.Map({
      container,
      style: {
        version: 8,
        sources: {},
        layers: [{ id: 'bg', type: 'background', paint: { 'background-color': MAP_BG } }],
      },
      center: [0, 20],
      zoom: 1.5,
      attributionControl: false,
    });
    this.map.addControl(new maplibregl.NavigationControl({ showCompass: false }), 'top-right');
    this.map.addControl(wholeControl(() => this.goHome()), 'top-right');
    this.map.addControl(new maplibregl.ScaleControl({ unit: 'metric' }), 'bottom-left');
    this.legend = h('div', { class: 'legend', hidden: true });
    container.append(this.legend);
    this.ready = new Promise((res) => this.map.once('load', () => res()));
  }

  /** Layers with a live tooltip (for tests: it must not grow when steps are revisited). */
  get tooltipCount(): number {
    return this.handlers.size;
  }

  async whenReady(): Promise<void> {
    await this.ready;
  }

  private closePopups(): void {
    this.hover?.remove();
    this.pinned?.remove();
    this.hover = this.pinned = null;
  }

  private bindTooltip(id: string, tip: TipFn): void {
    this.unbind(id);
    const m = this.map;
    const handlers: Handlers = {
      move: (e) => {
        const f = e.features?.[0];
        if (!f) return;
        m.getCanvas().style.cursor = 'pointer';
        if (!this.hover) {
          this.hover = new maplibregl.Popup({ closeButton: false, closeOnClick: false, className: 'rc-tip', offset: 10, maxWidth: '240px' });
        }
        this.hover.setLngLat(e.lngLat).setDOMContent(tipEl(tip(f.properties ?? {}))).addTo(m);
      },
      leave: () => {
        m.getCanvas().style.cursor = '';
        this.hover?.remove();
        this.hover = null;
      },
      click: (e) => {
        const f = e.features?.[0];
        if (!f) return;
        this.pinned?.remove();
        this.pinned = new maplibregl.Popup({ closeButton: true, closeOnClick: true, className: 'rc-tip pinned', offset: 10, maxWidth: '260px' })
          .setLngLat(e.lngLat)
          .setDOMContent(tipEl(tip(f.properties ?? {})))
          .addTo(m);
        this.hover?.remove();
        this.hover = null;
      },
    };
    m.on('mousemove', id, handlers.move);
    m.on('mouseleave', id, handlers.leave);
    m.on('click', id, handlers.click);
    this.handlers.set(id, handlers);
  }

  private unbind(id: string): void {
    const hd = this.handlers.get(id);
    if (!hd) return;
    this.map.off('mousemove', id, hd.move);
    this.map.off('mouseleave', id, hd.leave);
    this.map.off('click', id, hd.click);
    this.handlers.delete(id);
  }

  async setData(
    id: string,
    kind: 'line' | 'point',
    data: GeoJSON.FeatureCollection,
    style: LayerStyle = {},
    tooltip?: TipFn,
  ): Promise<void> {
    await this.ready;
    const src = this.map.getSource(id) as maplibregl.GeoJSONSource | undefined;
    if (src) src.setData(data);
    else this.map.addSource(id, { type: 'geojson', data });
    this.unbind(id);
    if (this.map.getLayer(id)) this.map.removeLayer(id);
    const color: any = style.categories
      ? ['match', ['get', style.categories.prop], ...Object.entries(style.categories.colors).flat(), style.categories.fallback ?? RIVER_MUTED]
      : style.colorBy
        ? colorExpr(style.colorBy)
        : (style.color ?? RIVER);
    if (kind === 'line') {
      this.map.addLayer({
        id,
        type: 'line',
        source: id,
        layout: { 'line-cap': style.dash ? 'butt' : 'round', 'line-join': 'round' },
        paint: { 'line-color': color, 'line-width': style.width ?? 1.2, 'line-opacity': style.opacity ?? 0.95, ...(style.dash ? { 'line-dasharray': style.dash } : {}) },
      });
    } else {
      const r0: any = style.radiusBy
        ? ['interpolate', ['linear'], ['to-number', ['get', style.radiusBy[0]], style.radiusBy[1]], style.radiusBy[1], style.radiusBy[3], Math.max(style.radiusBy[2], style.radiusBy[1] + 1e-12), style.radiusBy[4]]
        : (style.radius ?? 4);
      // markers grow as the user zooms in, so they keep their weight against the map
      const r: any = ['interpolate', ['linear'], ['zoom'], ...ZOOM_GROWTH.flatMap(([z, k]) => [z, k === 1 ? r0 : ['*', r0, k]])];
      // ring markers: no fill, a thicker stroke in the marker colour instead of the halo
      const op = style.opacity ?? 0.95;
      const ringIf = (yes: any, no: any): any =>
        style.ring === true ? yes : Array.isArray(style.ring) && style.categories && style.ring.length ? ['match', ['get', style.categories.prop], style.ring, yes, no] : no;
      this.map.addLayer({
        id,
        type: 'circle',
        source: id,
        paint: {
          'circle-color': color,
          'circle-radius': r,
          'circle-stroke-color': ringIf(color, HALO),
          'circle-stroke-width': ringIf(RING_WIDTH, 1),
          'circle-opacity': ringIf(0, op),
          'circle-stroke-opacity': op,
        },
      });
    }
    this.kinds.set(id, kind);
    if (tooltip) this.bindTooltip(id, tooltip);
  }

  /** A muted network under every other layer; `clear()` leaves it alone. */
  async setBase(data: GeoJSON.FeatureCollection | null, color = RIVER_MUTED): Promise<void> {
    await this.ready;
    const id = 'base';
    if (!data) {
      if (this.map.getLayer(id)) this.map.removeLayer(id);
      if (this.map.getSource(id)) this.map.removeSource(id);
      return;
    }
    const src = this.map.getSource(id) as maplibregl.GeoJSONSource | undefined;
    if (src) src.setData(data);
    else this.map.addSource(id, { type: 'geojson', data });
    if (this.map.getLayer(id)) return;
    const first = this.map.getStyle().layers.find((l) => l.id !== 'bg')?.id;
    this.map.addLayer(
      { id, type: 'line', source: id, layout: { 'line-cap': 'round', 'line-join': 'round' }, paint: { 'line-color': color, 'line-width': 1, 'line-opacity': 0.7 } },
      first,
    );
  }

  async remove(id: string): Promise<void> {
    await this.ready;
    this.unbind(id);
    if (this.map.getLayer(id)) this.map.removeLayer(id);
    if (this.map.getSource(id)) this.map.removeSource(id);
    this.kinds.delete(id);
    this.closePopups();
  }

  /** Removes every data layer (and any open tooltip), except the listed ones. */
  async clear(except: string[] = []): Promise<void> {
    await this.ready;
    this.closePopups();
    for (const id of [...this.kinds.keys()]) if (!except.includes(id)) await this.remove(id);
  }

  /** Dims every layer but the listed ones (null restores them). */
  emphasize(ids: string[] | null): void {
    for (const [id, kind] of this.kinds) {
      if (!this.map.getLayer(id)) continue;
      const on = ids === null || ids.includes(id);
      this.map.setPaintProperty(id, kind === 'line' ? 'line-opacity' : 'circle-opacity', on ? 0.95 : 0.12);
      if (kind === 'point') this.map.setPaintProperty(id, 'circle-stroke-opacity', on ? 1 : 0.1);
    }
  }

  async fitTo(data: GeoJSON.FeatureCollection, padding = 40): Promise<void> {
    await this.ready;
    const b = new maplibregl.LngLatBounds();
    const add = (c: any) => {
      if (typeof c[0] === 'number') b.extend(c as [number, number]);
      else for (const x of c) add(x);
    };
    for (const f of data.features) add((f.geometry as any).coordinates);
    if (b.isEmpty()) return;
    this.home = b;
    this.homePadding = padding;
    this.map.fitBounds(b, { padding, duration: 0, maxZoom: 14 });
  }

  private goHome(): void {
    if (!this.home) return;
    const reduce = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    this.map.fitBounds(this.home, { padding: this.homePadding, duration: reduce ? 0 : 500, maxZoom: 14 });
  }

  /** True while a muted base network is drawn. */
  get hasBase(): boolean {
    return !!this.map.getSource('base');
  }

  /** Colour legend for a continuous scale (null hides it). */
  setLegend(c: ColorBy | null): void {
    this.legend.replaceChildren();
    if (!c) {
      this.legend.hidden = true;
      return;
    }
    const ramp = c.ramp ?? VIRIDIS;
    this.legend.hidden = false;
    this.legend.append(
      h('div', { class: 'legend-title' }, c.label ?? c.prop),
      h('div', { class: 'legend-bar', style: { background: `linear-gradient(to right, ${ramp.join(',')})` } }),
      h('div', { class: 'legend-range' }, h('span', {}, `${fmtPlain(c.min, 3)}${c.unit ?? ''}`), h('span', {}, `${fmtPlain(c.max, 3)}${c.unit ?? ''}`)),
    );
  }

  /** Legend of discrete symbols: a colour dot per class, or dots of different sizes (null hides it). */
  setKeyLegend(title: string, items: { label: string; color: string; size?: number; ring?: boolean }[] | null): void {
    this.legend.replaceChildren();
    if (!items || !items.length) {
      this.legend.hidden = true;
      return;
    }
    this.legend.hidden = false;
    this.legend.append(
      h('div', { class: 'legend-title' }, title),
      ...items.map((it) => h('div', { class: 'legend-key' }, h('i', { style: { ...markerStyle(it.color, it.ring), width: `${it.size ?? 10}px`, height: `${it.size ?? 10}px` } }), h('span', {}, it.label))),
    );
  }

  /** Centres the map on a point and pins a tooltip there (the click on a ranking row). */
  showTip(lon: number, lat: number, tip: Tip, buffer = 0.12): void {
    this.closePopups();
    const reduce = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    // a window of about 25 km around the point: the dam and the stretch it sits on, not a street map
    this.map.fitBounds([[lon - buffer, lat - buffer], [lon + buffer, lat + buffer]], { padding: 40, maxZoom: 12, duration: reduce ? 0 : 600 });
    this.pinned = new maplibregl.Popup({ closeButton: true, closeOnClick: true, className: 'rc-tip pinned', offset: 10, maxWidth: '260px' })
      .setLngLat([lon, lat])
      .setDOMContent(tipEl(tip))
      .addTo(this.map);
  }

  resize(): void {
    this.map.resize();
  }
}
