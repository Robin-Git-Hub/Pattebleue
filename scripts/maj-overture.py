"""Complète la liste OpenStreetMap avec les vétérinaires d'Overture Maps (licence CDLA Permissive 2.0).

On garde les lieux français classés « veterinarian », assez fiables, pas fermés,
et absents d'OpenStreetMap (aucun vétérinaire OSM à moins de 150 m).
Résultat : data/overture.json, au même format que data/veterinaires.json.
"""
import collections, json, math, re, sys, urllib.request
import pyarrow.compute as pc
import pyarrow.dataset as ds
import pyarrow.fs as fs

BUCKET = "overturemaps-us-west-2"
MIN_CONFIANCE = 0.75
DISTANCE_DOUBLON = 150  # mètres
# Lieux souvent mal classés comme vétérinaires
EXCLUS = re.compile(r"club|canin|haras|pension|toilett|[ée]levage|[ée]duc|dressage|comportementaliste|animalerie|refuge|fourri[èe]re|pet ?sit|garde d.animaux|association|\bspa\b|centre [ée]questre|[ée]curie|pharmacie|aliment", re.I)


def derniere_version():
    url = f"https://{BUCKET}.s3.us-west-2.amazonaws.com/?list-type=2&prefix=release/&delimiter=/"
    xml = urllib.request.urlopen(url, timeout=60).read().decode()
    return sorted(re.findall(r"<Prefix>release/([^/<]+)/</Prefix>", xml))[-1]


def main():
    version = derniere_version()
    print("Overture", version, file=sys.stderr)
    s3 = fs.S3FileSystem(anonymous=True, region="us-west-2")
    d = ds.dataset(f"{BUCKET}/release/{version}/theme=places/type=place/", filesystem=s3, format="parquet")
    b = lambda k: pc.field(("bbox", k))
    france = (b("xmin") > -5.5) & (b("xmax") < 9.8) & (b("ymin") > 41.2) & (b("ymax") < 51.3)
    veto = (pc.field("basic_category") == "veterinarian") | (pc.field(("taxonomy", "primary")) == "veterinarian")
    t = d.to_table(columns=["id", "names", "confidence", "websites", "phones", "addresses", "operating_status", "bbox"],
                   filter=france & veto & (pc.field("confidence") >= MIN_CONFIANCE))

    osm = json.load(open("data/veterinaires.json"))["elements"]
    grille = collections.defaultdict(list)
    for e in osm:
        la = e.get("lat") or (e.get("center") or {}).get("lat")
        lo = e.get("lon") or (e.get("center") or {}).get("lon")
        if la is not None:
            grille[(round(la * 50), round(lo * 50))].append((la, lo))

    def deja_dans_osm(la, lo):
        for i in (-1, 0, 1):
            for j in (-1, 0, 1):
                for a, c in grille[(round(la * 50) + i, round(lo * 50) + j)]:
                    if math.hypot((a - la) * 111000, (c - lo) * 111000 * math.cos(math.radians(la))) < DISTANCE_DOUBLON:
                        return True
        return False

    out = []
    for r in t.to_pylist():
        adr = (r["addresses"] or [{}])[0]
        nom = (r["names"] or {}).get("primary") or ""
        if adr.get("country") != "FR" or r["operating_status"] == "permanently_closed" or not nom or EXCLUS.search(nom):
            continue
        la, lo = r["bbox"]["ymin"], r["bbox"]["xmin"]
        if deja_dans_osm(la, lo):
            continue
        tags = {"name": nom}
        if r["phones"]: tags["phone"] = r["phones"][0]
        if r["websites"]: tags["website"] = r["websites"][0]
        if adr.get("freeform"): tags["addr:street"] = adr["freeform"]
        if adr.get("postcode"): tags["addr:postcode"] = adr["postcode"]
        if adr.get("locality"): tags["addr:city"] = adr["locality"]
        out.append({"type": "overture", "id": r["id"], "lat": round(la, 6), "lon": round(lo, 6), "tags": tags})

    out.sort(key=lambda e: e["id"])
    with open("data/overture.json", "w") as f:
        json.dump({"source": "Overture Maps Foundation, CDLA Permissive 2.0", "version": version, "elements": out},
                  f, ensure_ascii=False, separators=(",", ":"))
    print(len(out), "vétérinaires ajoutés depuis Overture", file=sys.stderr)


if __name__ == "__main__":
    main()
