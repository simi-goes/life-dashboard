// Converts Natural Earth 1:50m countries (world-atlas) into a compact GeoJSON
// (2-decimal coordinates) that the site projects and draws itself.
import { readFileSync, writeFileSync } from "node:fs";
import { feature } from "topojson-client";

const topo = JSON.parse(readFileSync("node_modules/world-atlas/countries-50m.json"));
const round = (c) => (typeof c[0] === "number" ? [+c[0].toFixed(2), +c[1].toFixed(2)] : c.map(round));
const fc = feature(topo, topo.objects.countries);
const out = {
  type: "FeatureCollection",
  features: fc.features.map((f) => ({
    id: f.id ?? null,
    name: f.properties.name,
    type: f.geometry.type,
    coordinates: round(f.geometry.coordinates),
  })),
};
writeFileSync("../site/world.json", JSON.stringify(out));
console.log(out.features.length, "countries");
