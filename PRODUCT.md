# Product

<!-- impeccable:product-schema 1 -->

## Platform

web

## Users

Two audiences with equal weight.

- Ecologists and river managers planning dam removal. They have GIS layers (rivers, dams, sometimes waterfalls), may never have used R, and need to know which barrier to act on and how to justify it.
- Researchers who already use the R reference. They want the same numbers without installing R, and they check parity before trusting the tool.

## Product Purpose

River connectivity analysis (DCI, PCI and relatives, leave-one-out barrier prioritisation) running 100 % in the browser as a static site: no server, no R, files never uploaded. A user loads a river layer and a barrier layer (or the bundled Ebro example), steps through a wizard, and gets maps, plain-language results and CSV/GeoJSON exports. Success: the user reaches a ranked list of dams they can defend, and a researcher can confirm the numbers equal the reference.

## Positioning

- Everything runs in the browser tab, including the DuckDB spatial pipeline and the wasm numeric core.
- Parity with the R reference (`rc2`) and the original package it reimplements, to a relative tolerance of 1e-10, backed by golden tests.
- One flow from raw GIS layers to a prioritised dam ranking (rivers, basin, prune, snap, split, index, leave-one-out).
- Natural barriers (waterfalls) are a separate layer: they reduce connectivity but are neither ranked nor part of the CAFI-like sum.

## Operating Context

- Inputs: GeoPackage, GeoJSON, shapefile with sidecar files, GeoParquet, CSV. Example: `public/example/ebro.gpkg` (HydroRIVERS).
- Outputs: CSV and GeoJSON per step, results explained in words.
- The user types thresholds, passabilities (upstream and downstream separately) and the distance convention, then reads one index and a ranking.
- Large first load (about 30 MB: wasm and DuckDB extensions, served from the same site).

## Capabilities and Constraints

- Numbers must equal the reference at 1e-10 relative. Compare with tolerance, never exact equality.
- Distance convention default is `upstream`; `midpoint` is the option. Reaches are cut exactly at the snapped barrier. Indices are computed per network when there are several outlets.
- Link types: `dam`, `natural`, `joint`.
- Left out of v1: `topology = "geometry"`, snap `method = "vertex"`, length `s2`.
- No GPL dependencies. Stack: Vite, TypeScript, MapLibre, duckdb-wasm, Comlink, C++17 core built to wasm.
- Naming rule: the original package's name must never appear in the repo, code, docs or UI. Say "rc2" or "the reference". The `upstream` option is the value that package calls by its own name.
- UI text and docs are in English.
- The app must cite the method: a "how to cite" line with references to the original package and to rc2. The exact references are not yet supplied by the owner (open decision).
- Do not publish, deploy or push unless the owner asks. The repo is meant to go public later.

## Brand Commitments

Name: rc-web. No logo or brand assets. Tone chosen for the UI: scientific instrument (precise, plain, no marketing voice).

## Evidence on Hand

- Golden JSON from R in `test/golden/` and Vitest parity suites (see README "Parity").
- Ebro example data, HydroSHEDS licence: attribution is in the README and the UI; check the terms before hosting a public copy.
- Absent: user testimonials, usage numbers, published citations for rc-web itself. Do not invent them.

## Product Principles

1. The number is the product. Parity with the reference is a claim to show, not to hide.
2. Say what was lost. Every step that drops data (pruned streams, dams off the network) states the count where the choice is made.
3. Plain words first, internal parameter names second. A first-timer must follow without knowing R.
4. Local by default. Nothing leaves the tab.
5. Natural and artificial barriers never share a meaning: waterfalls reduce connectivity but are not candidates for removal.

## Accessibility & Inclusion

Keyboard use and screen readers matter (status announcements, reasons for locked steps). Number inputs must accept both decimal comma and point. Mobile is secondary: the tool is best on desktop and should say so.
