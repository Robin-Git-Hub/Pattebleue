// Télécharge tous les vétérinaires de France (OpenStreetMap) dans data/veterinaires.json
// Utilisation : node scripts/maj-donnees.mjs   (Node 18 ou plus, aucune dépendance)
import { writeFile, mkdir } from "node:fs/promises";

const ENDPOINTS = [
  "https://overpass-api.de/api/interpreter",
  "https://maps.mail.ru/osm/tools/overpass/api/interpreter",
  "https://overpass.private.coffee/api/interpreter",
];
const QUERY = `[out:json][timeout:300];
area["ISO3166-1"="FR"][admin_level=2]->.fr;
(nwr["amenity"="veterinary"](area.fr);nwr["healthcare"="veterinary"](area.fr););
out center tags;`;

// On ne garde que les étiquettes utiles à l’application (fichier plus léger)
const KEEP = /^(name|official_name|alt_name|brand|description(:fr)?|opening_hours|emergency(:.*)?|phone|contact:(phone|mobile|website)|website|url|addr:(housenumber|street|place|postcode|city)|healthcare:speciality|speciality|veterinary.*|animal.*)$/;

async function fetchData() {
  for (const url of ENDPOINTS) {
    for (let attempt = 1; attempt <= 3; attempt++) {
      try {
        console.log(`→ ${url} (essai ${attempt})`);
        const res = await fetch(url, {
          method: "POST",
          headers: { "Content-Type": "application/x-www-form-urlencoded", "User-Agent": "vetofacile-data-update" },
          body: "data=" + encodeURIComponent(QUERY),
          signal: AbortSignal.timeout(330_000),
        });
        const text = await res.text();
        if (!res.ok || !text.startsWith("{")) throw new Error(`HTTP ${res.status} ${text.slice(0, 80)}`);
        const json = JSON.parse(text);
        if (!json.elements || json.elements.length < 1000) throw new Error(`Réponse incomplète (${json.elements?.length ?? 0} éléments)`);
        return json;
      } catch (e) {
        console.warn("  échec :", e.message);
        await new Promise((r) => setTimeout(r, 15_000 * attempt));
      }
    }
  }
  throw new Error("Aucun serveur Overpass n’a répondu.");
}

const json = await fetchData();
const elements = json.elements.map((el) => {
  const tags = {};
  for (const [k, v] of Object.entries(el.tags || {})) if (KEEP.test(k)) tags[k] = v;
  const lat = el.lat ?? el.center?.lat, lon = el.lon ?? el.center?.lon;
  return { type: el.type, id: el.id, lat: +lat.toFixed(6), lon: +lon.toFixed(6), tags };
}).filter((e) => Number.isFinite(e.lat));

await mkdir(new URL("../data/", import.meta.url), { recursive: true });
await writeFile(
  new URL("../data/veterinaires.json", import.meta.url),
  JSON.stringify({ date: json.osm3s?.timestamp_osm_base || new Date().toISOString(), elements })
);
console.log(`✓ ${elements.length} vétérinaires enregistrés dans data/veterinaires.json`);
