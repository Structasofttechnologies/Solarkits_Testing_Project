/**
 * indiaGeoCache.js
 * Shared singleton loader + precomputed D3 Mercator SVG path cache for /geojson/india_districts.json.
 * Prevents duplicate 4MB fetches/parses and avoids recomputing 700+ SVG paths on every hover/zoom/pan.
 */

import * as d3Geo from 'd3-geo';

const MAP_WIDTH = 800;
const MAP_HEIGHT = 900;

let cachedBundle = null;
let inflightPromise = null;

const buildGeoBundle = (json) => {
  const projection = d3Geo
    .geoMercator()
    .center([82.5, 22.5])
    .scale(1200)
    .translate([MAP_WIDTH / 2, MAP_HEIGHT / 2]);
  const pathGenerator = d3Geo.geoPath().projection(projection);

  const districtFeatures = [];
  const stateBoundaries = [];
  const districtPaths = [];
  const stateBoundaryPaths = [];

  (json?.features || []).forEach((feat) => {
    const pathStr = pathGenerator(feat) || '';
    if (feat.properties?.district && feat.properties.district.trim()) {
      districtFeatures.push(feat);
      districtPaths.push(pathStr);
    } else {
      stateBoundaries.push(feat);
      stateBoundaryPaths.push(pathStr);
    }
  });

  return {
    geoData: json,
    projection,
    pathGenerator,
    districtFeatures,
    stateBoundaries,
    districtPaths,
    stateBoundaryPaths,
  };
};

export const loadIndiaDistrictsGeo = () => {
  if (cachedBundle) return Promise.resolve(cachedBundle);
  if (inflightPromise) return inflightPromise;

  inflightPromise = fetch('/geojson/india_districts.json')
    .then((res) => res.json())
    .then((json) => {
      cachedBundle = buildGeoBundle(json);
      return cachedBundle;
    })
    .catch((err) => {
      inflightPromise = null;
      throw err;
    });

  return inflightPromise;
};
