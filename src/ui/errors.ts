// Errors as the user reads them: our own messages pass through, engine and
// DuckDB/GDAL messages become one plain sentence, with the raw text kept in a
// disclosure for a bug report.
import { h } from './dom';

/** Known technical messages and what they mean for the user. */
const KNOWN: [RegExp, (m: RegExpExecArray) => string][] = [
  [/Referenced column "([^"]+)" not found/i, (m) => `The column "${m[1]}" is not in the layer. Check the column choices in step 1.`],
  [/(GDAL Error|Could not open|Unable to open|not recognized as a supported file format|IO Error)/i, () => 'The file could not be read. Use a GeoPackage, GeoJSON, a complete shapefile (.shp, .dbf, .shx, .prj) or GeoParquet.'],
  [/(out of memory|Out of Memory|memory access out of bounds|Allocation failure)/i, () => 'The browser ran out of memory. Prune more reaches in step 3, or close other tabs, and try again.'],
  [/(Conversion Error|Could not convert|Invalid Input Error)/i, () => 'A column has values of the wrong type (text where a number is expected). Check the column choices in step 1.'],
  [/(SRID|CRS|projection|ST_Transform)/i, () => 'The coordinate system of a layer could not be used. Give its EPSG code in step 1.'],
];

/** True for a message the engine or DuckDB wrote, not one of ours. */
const technical = (s: string) => /(^|\s)[A-Z][A-Za-z ]*Error:|\bLINE \d+:|duckdb|\n\s+at |wasm|TypeError|RangeError|undefined|null/.test(s);

/** A warning note for a failed action: the plain cause first, the raw message folded away. */
export function errorNote(e: unknown, action?: string): HTMLElement {
  const raw = (e as Error)?.message ?? String(e);
  for (const [re, say] of KNOWN) {
    const m = re.exec(raw);
    if (m) return note(say(m), raw);
  }
  if (!technical(raw)) return h('div', { class: 'note warn' }, raw);
  return note(`${action ? `${action} stopped` : 'This step stopped'} on an unexpected error. Check the data and settings of the earlier steps and try again.`, raw);
}

function note(text: string, raw: string): HTMLElement {
  return h(
    'div',
    { class: 'note warn' },
    h('p', {}, text),
    h('details', { class: 'raw-error' }, h('summary', {}, 'Technical details'), h('pre', {}, raw)),
  );
}
