/* Pattebleue : carte des vétérinaires (données OpenStreetMap, sans serveur, sans clé d’API) */
(function () {
  "use strict";

  // ---------- Réglages ----------
  const MIN_ZOOM_DATA = 9;          // en dessous, on ne charge pas (zone trop grande)
  const LIST_LIMIT = 80;            // nombre max de fiches dans la liste
  const OVERPASS = [
    "https://overpass-api.de/api/interpreter",
    "https://overpass.private.coffee/api/interpreter",
    "https://maps.mail.ru/osm/tools/overpass/api/interpreter",
  ];
  const NOMINATIM = "https://nominatim.openstreetmap.org/search";
  // Tuiles OpenStreetMap (gratuites). Le mode nuit est obtenu en inversant les couleurs en CSS.
  const TILES = "https://tile.openstreetmap.org/{z}/{x}/{y}.png";
  const ATTRIB = '&copy; <a href="https://www.openstreetmap.org/copyright">contributeurs OpenStreetMap</a>';

  // Spécialités repérées dans le nom, la description ou les étiquettes OpenStreetMap
  const SPECS = [
    { id: "nac", label: "NAC (lapins, oiseaux, reptiles…)", short: "NAC", re: /\bnac\b|nouveaux animaux|exoti|reptil|oiseau|aviaire|aviair|rongeur|lapin|\bexotic|\bbirds?\b/i },
    { id: "chat", label: "Chats", short: "Chats", re: /f[ée]lin|\bchats?\b|feline|\bcats?\b/i },
    { id: "equin", label: "Chevaux", short: "Chevaux", re: /[ée]quin|\bequine|cheva[lu]|\bhorses?\b|hippiatr/i },
    { id: "rurale", label: "Animaux de ferme", short: "Animaux de ferme", re: /rural|bovin|ovin|caprin|porcin|[ée]levage|ferme|\bcattle|livestock|\bfarm/i },
    { id: "chir", label: "Chirurgie, centre de référé", short: "Chirurgie / référé", re: /chirurg|r[ée]f[ée]r|centre hospitalier|\bchv\b|hospitali|surgery|referral/i },
    { id: "imagerie", label: "Imagerie (scanner, IRM)", short: "Imagerie", re: /imagerie|scanner|\birm\b|\bmri\b|radiolog|[ée]chograph/i },
    { id: "comport", label: "Comportement", short: "Comportement", re: /comportement|behavio/i },
    { id: "ophtalmo", label: "Ophtalmologie", short: "Ophtalmologie", re: /ophth?alm/i },
    { id: "dermato", label: "Dermatologie", short: "Dermatologie", re: /dermato/i },
    { id: "cardio", label: "Cardiologie", short: "Cardiologie", re: /cardio/i },
    { id: "dent", label: "Dentisterie", short: "Dentisterie", re: /dentaire|dentist|stomato|dental/i },
    { id: "osteo", label: "Ostéopathie, rééducation", short: "Ostéo / rééducation", re: /ost[ée]o|physioth|r[ée][ée]ducation|acupunct|kin[ée]si|rehab/i },
    { id: "faune", label: "Faune sauvage", short: "Faune sauvage", re: /faune sauvage|wildlife|centre de soins/i },
  ];
  const URG_RE = /urgen|24\s*h\s*\/?\s*24|24\s*\/\s*24|24\s*\/\s*7|24h|de garde|emergenc/i;

  // ---------- État ----------
  const state = {
    vets: new Map(),
    boxes: [],            // zones déjà chargées (L.LatLngBounds)
    sos: false,
    urg: false,
    open: false,
    specs: new Set(),
    origin: null,         // { latlng, label } point de référence pour les distances
    activeId: null,
    ohReady: false,
    loading: null,
    staticMode: false,
  };

  // ---------- Outils ----------
  const $ = (s) => document.querySelector(s);
  const esc = (s) => String(s == null ? "" : s).replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
  const fmtDist = (m) => (m < 1000 ? Math.round(m / 10) * 10 + " m" : (m / 1000).toLocaleString("fr-FR", { maximumFractionDigits: m < 10000 ? 1 : 0 }) + " km");
  const loadScript = (src) => new Promise((ok, ko) => { const s = document.createElement("script"); s.src = src; s.onload = ok; s.onerror = ko; document.head.appendChild(s); });

  // ---------- Carte ----------
  const map = L.map("map", { zoomControl: true, minZoom: 5, maxZoom: 19, preferCanvas: false }).setView([46.6, 2.4], 6);
  const tiles = L.tileLayer(TILES, { attribution: ATTRIB, maxZoom: 19 }).addTo(map);
  map.attributionControl.setPrefix(false);

  const cluster = L.markerClusterGroup({
    chunkedLoading: true,
    showCoverageOnHover: false,
    maxClusterRadius: 45,
    disableClusteringAtZoom: 15,
    iconCreateFunction(c) {
      const urg = c.getAllChildMarkers().some((m) => m.options.vet && m.options.vet.urg);
      return L.divIcon({ html: "<div>" + c.getChildCount() + "</div>", className: "marker-cluster" + (urg ? " has-urg" : ""), iconSize: [42, 42] });
    },
  }).addTo(map);
  const markers = new Map();
  let meMarker = null;

  function pinIcon(v, active) {
    const big = v.urg;
    const size = big ? 40 : 32;
    const cls = (v.urg ? "urg" : v.specs.length ? "spec" : "") + (active ? " active" : "");
    return L.divIcon({
      className: "pin-wrap",
      html: '<div class="pin ' + cls + '"></div>',
      iconSize: [size, size],
      iconAnchor: [size / 2, size / 2 + size * 0.707],
      popupAnchor: [0, -size * 0.9],
    });
  }

  // ---------- Données ----------
  function classify(el) {
    const t = el.tags || {};
    const lat = el.lat != null ? el.lat : el.center && el.center.lat;
    const lon = el.lon != null ? el.lon : el.center && el.center.lon;
    if (lat == null || lon == null) return null;

    const name = t.name || t.official_name || t.brand || "";
    const texts = [name, t.official_name, t.alt_name, t.description, t["description:fr"], t["healthcare:speciality"], t.speciality];
    for (const k in t) if (/^(veterinary|animal|healthcare:speciality)/.test(k)) texts.push(k + " " + t[k]);
    const text = texts.filter(Boolean).join(" | ");

    const oh = (t.opening_hours || "").trim();
    const h24 = /^24\/7$/.test(oh) || /^Mo-Su 00:00-24:00$/.test(oh);
    const emergencyTag = /^(yes|24\/7)$/i.test(t.emergency || "") || /^yes$/i.test(t["emergency:veterinary"] || "");
    const urg = h24 || emergencyTag || URG_RE.test([name, t.description, t["description:fr"]].filter(Boolean).join(" "));

    const specs = SPECS.filter((s) => s.re.test(text)).map((s) => s.id);
    const street = [t["addr:housenumber"], t["addr:street"] || t["addr:place"]].filter(Boolean).join(" ");
    const city = [t["addr:postcode"], t["addr:city"]].filter(Boolean).join(" ");
    let site = t.website || t["contact:website"] || t.url || "";
    if (site && !/^https?:\/\//i.test(site)) site = "https://" + site;
    const phone = (t.phone || t["contact:phone"] || t["contact:mobile"] || "").split(";")[0].trim();

    const fromOverture = el.type === "overture";
    return {
      id: el.type + "/" + el.id,
      osm: fromOverture ? "https://www.openstreetmap.org/#map=19/" + lat + "/" + lon : "https://www.openstreetmap.org/" + el.type + "/" + el.id,
      unverified: fromOverture,
      latlng: L.latLng(lat, lon),
      name: name || "Vétérinaire (nom non renseigné)",
      urg, h24, specs, oh, phone, site,
      addr: [street, city].filter(Boolean).join(", "),
      ohObj: undefined,
    };
  }

  function addElements(els) {
    for (const el of els || []) {
      const v = classify(el);
      if (v && !state.vets.has(v.id)) { applyExtra(v); state.vets.set(v.id, v); }
    }
  }

  // Compléments ajoutés à la main dans data/complements.json (urgences, spécialités, cliniques absentes d’OSM)
  const extras = new Map();
  function applyExtra(v) {
    const x = extras.get(v.id);
    if (!x) return;
    if (x.nom) v.name = x.nom;
    if (x.urgence != null) v.urg = !!x.urgence;
    if (x.h24 != null) v.h24 = !!x.h24;
    if (x.telephone) v.phone = x.telephone;
    if (x.adresse) v.addr = x.adresse;
    if (x.site) v.site = x.site;
    if (x.horaires) { v.oh = x.horaires; v.ohObj = undefined; }
    if (Array.isArray(x.specialites)) v.specs = [...new Set(v.specs.concat(x.specialites))].filter((id) => SPECS.some((s) => s.id === id));
  }

  // Au démarrage : fichier de données préparé (rapide, fiable), sinon interrogation en direct d’OpenStreetMap
  async function loadInitial() {
    try {
      const r = await fetch("data/complements.json", { cache: "no-cache" });
      if (r.ok) {
        const list = await r.json();
        list.forEach((x, i) => {
          if (x.osm) { extras.set(x.osm, x); return; }
          if (x.lat == null || x.lon == null || !x.nom) return;
          const v = classify({ type: "ajout", id: i, lat: x.lat, lon: x.lon, tags: { name: x.nom } });
          v.osm = "https://www.openstreetmap.org/#map=18/" + x.lat + "/" + x.lon;
          extras.set(v.id, x); applyExtra(v); state.vets.set(v.id, v);
        });
      }
    } catch (e) { /* pas de compléments : ce n’est pas grave */ }
    try {
      showMsg("Chargement des vétérinaires…");
      const r = await fetch("data/veterinaires.json");
      if (!r.ok) throw new Error("absent");
      const json = await r.json();
      addElements(json.elements);
      state.staticMode = true;
      // Vétérinaires absents d’OpenStreetMap, repris d’Overture Maps (non vérifiés par des bénévoles)
      try {
        const o = await fetch("data/overture.json");
        if (o.ok) addElements((await o.json()).elements);
      } catch (e) { /* facultatif */ }
      hideMsg();
      computeOpening();
      refresh(true);
    } catch (e) {
      hideMsg();
      loadArea();
    }
  }

  function covered(b) { return state.boxes.some((x) => x.contains(b)); }

  async function loadArea() {
    if (state.staticMode) { hideMsg(); return; }
    if (map.getZoom() < MIN_ZOOM_DATA) {
      if (!state.vets.size) showMsg("Cherchez une ville ou touchez « Autour de moi »");
      else showMsg("Zoomez pour afficher les vétérinaires de la zone");
      return;
    }
    const view = viewBounds();
    if (covered(view)) { hideMsg(); return; }
    const b = view.pad(0.35);
    const bbox = [b.getSouth(), b.getWest(), b.getNorth(), b.getEast()].map((n) => n.toFixed(4)).join(",");
    const q = '[out:json][timeout:25];(nwr["amenity"="veterinary"](' + bbox + ');nwr["healthcare"="veterinary"](' + bbox + '););out center tags;';

    if (state.loading) state.loading.abort();
    const ctrl = new AbortController();
    state.loading = ctrl;
    showMsg("Chargement des vétérinaires…");
    renderList();

    for (const url of OVERPASS) {
      try {
        const res = await fetch(url, { method: "POST", body: "data=" + encodeURIComponent(q), headers: { "Content-Type": "application/x-www-form-urlencoded" }, signal: ctrl.signal });
        if (!res.ok) throw new Error("HTTP " + res.status);
        const json = await res.json();
        addElements(json.elements);
        state.boxes.push(b);
        state.loading = null;
        hideMsg();
        computeOpening();
        refresh(true);
        return;
      } catch (e) {
        if (e.name === "AbortError") return;
      }
    }
    state.loading = null;
    renderList();
    showMsg("Le service de données ne répond pas. Déplacez la carte pour réessayer.");
  }

  // Horaires : la bibliothèque est lourde, on la charge après l’affichage
  let ohLoading = null;
  function computeOpening() {
    if (!ohLoading) {
      ohLoading = loadScript("vendor/suncalc.js").then(() => loadScript("vendor/opening_hours.min.js")).then(() => { state.ohReady = true; computeOpening(); refresh(false); }).catch(() => {});
      return;
    }
    if (!state.ohReady) return;
    for (const v of state.vets.values()) {
      if (v.ohObj !== undefined) continue;
      v.ohObj = null;
      if (!v.oh) continue;
      try {
        v.ohObj = new window.opening_hours(v.oh, { lat: v.latlng.lat, lon: v.latlng.lng, address: { country_code: "fr", state: "" } }, { locale: "fr" });
      } catch (e) { v.ohObj = null; }
    }
  }

  const DAYS = ["dim.", "lun.", "mar.", "mer.", "jeu.", "ven.", "sam."];
  function openInfo(v) {
    if (v.h24) return { open: true, text: "Ouvert 24h/24" };
    if (!v.ohObj) return null;
    try {
      if (v.ohObj.getUnknown()) return null;
      const now = new Date();
      const open = v.ohObj.getState(now);
      const next = v.ohObj.getNextChange(now);
      let text = open ? "Ouvert" : "Fermé";
      if (next) {
        const hm = next.toLocaleTimeString("fr-FR", { hour: "2-digit", minute: "2-digit" }).replace(":", " h ");
        const sameDay = next.toDateString() === now.toDateString();
        text += open ? ", ferme à " + hm : ", ouvre " + (sameDay ? "à " : DAYS[next.getDay()] + " à ") + hm;
      }
      return { open, text };
    } catch (e) { return null; }
  }

  // ---------- Filtres et affichage ----------
  function passes(v, ignoreSpecs) {
    if ((state.urg || state.sos) && !v.urg) return false;
    if (state.open) { const o = openInfo(v); if (!o || !o.open) return false; }
    if (!ignoreSpecs && state.specs.size && !v.specs.some((s) => state.specs.has(s))) return false;
    return true;
  }

  // Sur mobile, la carte peut être masquée (vue liste) : on garde la dernière zone visible
  let lastBounds = null;
  function viewBounds() {
    const sz = map.getSize();
    if (sz.x > 0 && sz.y > 0) lastBounds = map.getBounds();
    return lastBounds || map.getBounds();
  }

  function origin() { return state.origin ? state.origin.latlng : map.getCenter(); }

  function tagsHtml(v, withOpen) {
    const out = [];
    if (v.urg) out.push('<li class="tag tag-urg">' + (v.h24 ? "Ouvert 24h/24" : "Urgences") + "</li>");
    if (withOpen && !v.h24) {
      const o = openInfo(v);
      if (o) out.push('<li class="tag ' + (o.open ? "tag-open" : "tag-closed") + '">' + esc(o.text) + "</li>");
    }
    if (v.unverified) out.push('<li class="tag tag-closed">Info à confirmer</li>');
    for (const id of v.specs) { const s = SPECS.find((x) => x.id === id); out.push('<li class="tag tag-spec">' + esc(s.short) + "</li>"); }
    return out.length ? '<ul class="tags" aria-label="Infos">' + out.join("") + "</ul>" : "";
  }

  function actionsHtml(v) {
    const a = [];
    if (v.phone) a.push('<a class="tel" href="tel:' + esc(v.phone.replace(/[^\d+]/g, "")) + '">Appeler ' + esc(v.phone) + "</a>");
    a.push('<a href="https://www.google.com/maps/dir/?api=1&destination=' + v.latlng.lat + "," + v.latlng.lng + '" target="_blank" rel="noopener">Itinéraire</a>');
    if (v.site) a.push('<a href="' + esc(v.site) + '" target="_blank" rel="noopener">Site web</a>');
    return '<div class="actions">' + a.join("") + "</div>";
  }

  function popupHtml(v) {
    return "<h3>" + esc(v.name) + "</h3>" +
      (v.addr ? "<p>" + esc(v.addr) + "</p>" : "") +
      tagsHtml(v, true) +
      (v.oh && !v.h24 ? '<p class="hours">Horaires : ' + esc(v.oh) + "</p>" : "") +
      actionsHtml(v) +
      (v.unverified
        ? '<p class="hours">Source : Overture Maps, pas encore vérifiée par les bénévoles OpenStreetMap. <a href="' + v.osm + '" target="_blank" rel="noopener">L’ajouter à OpenStreetMap</a></p>'
        : '<p class="hours"><a href="' + v.osm + '" target="_blank" rel="noopener">Info erronée ? La corriger</a></p>');
  }

  function rebuildMarkers() {
    cluster.clearLayers();
    markers.clear();
    const list = [];
    for (const v of state.vets.values()) {
      if (!passes(v)) continue;
      const m = L.marker(v.latlng, { icon: pinIcon(v, v.id === state.activeId), title: v.name, alt: v.name, vet: v, riseOnHover: true, zIndexOffset: v.urg ? 500 : 0 });
      m.bindPopup(() => popupHtml(v), { maxWidth: 300 });
      m.on("click", () => setActive(v.id, false));
      markers.set(v.id, m);
      list.push(m);
    }
    cluster.addLayers(list);
  }

  function renderChips() {
    const view = viewBounds();
    const counts = {};
    for (const v of state.vets.values()) {
      if (!view.contains(v.latlng) || !passes(v, true)) continue;
      for (const s of v.specs) counts[s] = (counts[s] || 0) + 1;
    }
    const box = $("#chips-spec");
    const shown = SPECS.filter((s) => counts[s.id] || state.specs.has(s.id));
    box.innerHTML = shown.map((s) =>
      '<label class="chip"><input type="checkbox" value="' + s.id + '"' + (state.specs.has(s.id) ? " checked" : "") + "> " + esc(s.label) + ' <span class="n">' + (counts[s.id] || 0) + "</span></label>"
    ).join("");
  }

  function renderList() {
    const ul = $("#liste");
    const count = $("#count");
    if (!state.origin && map.getZoom() < 9) {
      count.textContent = "Cherchez une ville pour commencer";
      ul.innerHTML = '<li class="empty"><img src="img/chat.svg" alt="" width="110" height="100"><strong>Où êtes-vous ?</strong> Tapez une ville ou un code postal, ou touchez « Autour de moi ».</li>';
      return;
    }
    const view = viewBounds();
    const o = origin();
    const items = [];
    for (const v of state.vets.values()) {
      if (view.contains(v.latlng) && passes(v)) items.push({ v, d: o.distanceTo(v.latlng) });
    }
    items.sort((a, b) => a.d - b.d);

    const n = items.length;
    const what = state.sos || state.urg ? (n > 1 ? "urgences vétérinaires" : "urgence vétérinaire") : (n > 1 ? "vétérinaires" : "vétérinaire");
    count.textContent = n ? n + " " + what + " dans cette zone" : "Aucun résultat dans cette zone";

    if (!n && state.loading) {
      count.textContent = "Chargement des vétérinaires…";
      ul.innerHTML = "";
      return;
    }
    if (!n) {
      let msg = "<strong>Rien ici avec ces filtres.</strong> Dézoomez la carte ou retirez un filtre.";
      if (state.sos || state.urg) msg = "<strong>Aucune clinique d’urgence connue dans cette zone.</strong> Appelez le <a href=\"tel:3115\">3115</a> pour joindre le vétérinaire de garde, ou dézoomez la carte.";
      if (map.getZoom() < MIN_ZOOM_DATA && !state.staticMode) msg = "<strong>Zoomez sur la carte</strong> pour voir les vétérinaires.";
      ul.innerHTML = '<li class="empty"><img src="img/chien.svg" alt="" width="110" height="100">' + msg + ' <button type="button" class="btn btn-ghost" id="zoomout">Élargir la zone</button></li>';
      const z = $("#zoomout");
      if (z) z.addEventListener("click", () => map.zoomOut(1));
      return;
    }

    const html = items.slice(0, LIST_LIMIT).map(({ v, d }) =>
      '<li class="vet' + (v.id === state.activeId ? " is-active" : "") + '" data-id="' + esc(v.id) + '">' +
      '<h3><button type="button" data-go="' + esc(v.id) + '">' + esc(v.name) + "</button></h3>" +
      '<span class="dist">' + fmtDist(d) + "</span>" +
      (v.addr ? '<p class="addr">' + esc(v.addr) + "</p>" : "") +
      tagsHtml(v, true) + actionsHtml(v) + "</li>"
    );
    if (n > LIST_LIMIT) html.push('<li class="empty">Et ' + (n - LIST_LIMIT) + " autres plus loin. Zoomez pour les voir.</li>");
    ul.innerHTML = html.join("");
  }

  function refresh(markersToo) {
    if (markersToo) rebuildMarkers();
    renderChips();
    renderList();
  }

  function setActive(id, fly) {
    const prev = state.activeId;
    state.activeId = id;
    [prev, id].forEach((x) => { const m = markers.get(x); const v = state.vets.get(x); if (m && v) m.setIcon(pinIcon(v, x === id)); });
    document.querySelectorAll(".vet.is-active").forEach((el) => el.classList.remove("is-active"));
    const li = document.querySelector('.vet[data-id="' + CSS.escape(id) + '"]');
    if (li) li.classList.add("is-active");
    if (fly) {
      const m = markers.get(id);
      if (!m) return;
      setView("map");
      cluster.zoomToShowLayer(m, () => m.openPopup());
    }
  }

  // ---------- Messages sur la carte ----------
  function showMsg(t) { const el = $("#map-msg"); el.textContent = t; el.hidden = false; }
  function hideMsg() { $("#map-msg").hidden = true; }

  // ---------- Recherche et position ----------
  function setOrigin(latlng, label) {
    state.origin = { latlng, label };
    if (meMarker) meMarker.remove();
    meMarker = L.circleMarker(latlng, { radius: 9, color: "#fff", weight: 3, fillColor: "#26617F", fillOpacity: 1 }).addTo(map).bindTooltip(label);
  }

  $("#search").addEventListener("submit", async (e) => {
    e.preventDefault();
    const q = $("#q").value.trim();
    if (!q) { $("#q").focus(); return; }
    $("#count").textContent = "Recherche de « " + q + " »…";
    try {
      const url = NOMINATIM + "?format=jsonv2&limit=1&accept-language=fr&countrycodes=fr,gp,mq,gf,re,yt,pm,bl,mf,nc,pf,wf&q=" + encodeURIComponent(q);
      const res = await fetch(url, { headers: { Accept: "application/json" } });
      const [r] = await res.json();
      if (!r) { $("#count").textContent = "Aucun lieu trouvé pour « " + q + " ». Essayez avec le code postal."; return; }
      const ll = L.latLng(+r.lat, +r.lon);
      setOrigin(ll, r.display_name.split(",")[0]);
      const bb = r.boundingbox.map(Number);
      const bounds = L.latLngBounds([bb[0], bb[2]], [bb[1], bb[3]]);
      map.fitBounds(bounds, { maxZoom: 14 });
      if (map.getZoom() < 12) map.setView(ll, 12);
      viewBounds(); // mémorise la zone avant de masquer la carte sur mobile
      setView(window.matchMedia("(max-width: 820px)").matches ? "list" : "map");
    } catch (err) {
      $("#count").textContent = "La recherche ne répond pas. Vérifiez votre connexion et réessayez.";
    }
  });

  $("#locate").addEventListener("click", () => {
    if (!navigator.geolocation) { $("#count").textContent = "Votre navigateur ne permet pas la localisation. Tapez votre ville."; return; }
    $("#count").textContent = "Localisation en cours…";
    navigator.geolocation.getCurrentPosition(
      (p) => { const ll = L.latLng(p.coords.latitude, p.coords.longitude); setOrigin(ll, "Vous êtes ici"); map.setView(ll, 13); },
      () => { $("#count").textContent = "Position refusée ou indisponible. Tapez votre ville à la place."; $("#q").focus(); },
      { enableHighAccuracy: false, timeout: 10000, maximumAge: 300000 }
    );
  });

  // ---------- Mode urgence ----------
  function setSos(on) {
    state.sos = on;
    document.body.classList.toggle("sos-on", on);
    $("#sos").setAttribute("aria-pressed", String(on));
    $("#sos .sos-title").textContent = on ? "Mode urgence activé" : "Mon animal a besoin d’aide maintenant";
    $("#sos .sos-sub").textContent = on ? "Touchez pour revoir tous les vétérinaires" : "Afficher seulement les urgences et les gardes 24h/24";
    $("#sos-help").hidden = !on;
    $("#f-urg").checked = on || state.urg;
    $("#f-urg").disabled = on;
    document.querySelector('meta[name="theme-color"]').content = on ? "#17222C" : "#F8F3ED";
    if (on) history.replaceState(null, "", "#urgence"); else history.replaceState(null, "", location.pathname + location.search);
    refresh(true);
  }
  $("#sos").addEventListener("click", () => setSos(!state.sos));

  // ---------- Filtres ----------
  $("#f-urg").addEventListener("change", (e) => { state.urg = e.target.checked; refresh(true); });
  $("#f-open").addEventListener("change", (e) => { state.open = e.target.checked; refresh(true); });
  $("#chips-spec").addEventListener("change", (e) => {
    const id = e.target.value;
    if (e.target.checked) state.specs.add(id); else state.specs.delete(id);
    refresh(true);
    const again = $('#chips-spec input[value="' + id + '"]');
    if (again) again.focus();
  });

  $("#liste").addEventListener("click", (e) => {
    const b = e.target.closest("[data-go]");
    if (b) setActive(b.dataset.go, true);
  });

  // ---------- Carte / liste sur mobile ----------
  function setView(v) {
    document.body.dataset.view = v;
    document.querySelectorAll(".view-switch button").forEach((b) => b.setAttribute("aria-pressed", String(b.dataset.view === v)));
    if (v === "map") setTimeout(() => map.invalidateSize(), 50);
  }
  document.querySelectorAll(".view-switch button").forEach((b) => b.addEventListener("click", () => setView(b.dataset.view)));

  // ---------- Proposer une clinique (note publique OpenStreetMap) ----------
  const OSM_NOTES = "https://api.openstreetmap.org/api/0.6/notes.json";
  const dlg = $("#add");
  const addForm = $("#add-form");
  $("#a-specs").innerHTML = SPECS.filter((s) => s.id !== "faune").map((s) =>
    '<label class="chip"><input type="checkbox" name="spec" value="' + esc(s.short) + '"> ' + esc(s.short) + "</label>").join("");

  function addReset() {
    addForm.reset();
    $("#add-fields").hidden = false;
    $("#add-done").hidden = true;
    $("#add-err").hidden = true;
    $("#add-send").hidden = false;
    $("#add-send").disabled = false;
    $("#add-send").textContent = "Envoyer la proposition";
    $("#add-cancel").textContent = "Annuler";
    addForm.querySelectorAll("[aria-invalid]").forEach((el) => el.removeAttribute("aria-invalid"));
  }
  document.querySelectorAll("[data-open-add]").forEach((b) => b.addEventListener("click", () => {
    addReset();
    dlg.showModal();
    $("#a-nom").focus();
  }));
  document.querySelectorAll("[data-close-add]").forEach((b) => b.addEventListener("click", () => dlg.close()));
  dlg.addEventListener("click", (e) => { if (e.target === dlg) dlg.close(); });
  addForm.addEventListener("input", (e) => e.target.removeAttribute("aria-invalid"));

  function addError(t, field) {
    const el = $("#add-err");
    el.textContent = t;
    el.hidden = false;
    if (field) { field.setAttribute("aria-invalid", "true"); field.focus(); }
  }

  addForm.addEventListener("submit", async (e) => {
    e.preventDefault();
    if (!$("#add-done").hidden) { dlg.close(); return; }
    const f = new FormData(addForm);
    const nom = (f.get("nom") || "").trim();
    const adr = (f.get("adr") || "").trim();
    addForm.querySelectorAll("[aria-invalid]").forEach((el) => el.removeAttribute("aria-invalid"));
    if (!nom) return addError("Indiquez le nom de la clinique.", $("#a-nom"));
    if (!adr) return addError("Indiquez l’adresse, pour placer la clinique sur la carte.", $("#a-adr"));
    $("#add-err").hidden = true;
    const btn = $("#add-send");
    btn.disabled = true;
    btn.textContent = "Envoi…";

    // On place la note à l’adresse donnée ; à défaut, au centre de la carte
    let ll = map.getCenter();
    let placed = false;
    try {
      const url = NOMINATIM + "?format=jsonv2&limit=1&accept-language=fr&countrycodes=fr,gp,mq,gf,re,yt,pm,bl,mf,nc,pf,wf&q=" + encodeURIComponent(adr);
      const [g] = await (await fetch(url, { headers: { Accept: "application/json" } })).json();
      if (g) { ll = L.latLng(+g.lat, +g.lon); placed = true; }
    } catch (err) { /* on garde le centre de la carte */ }

    const urg = { non: "non", garde: "oui, service de garde", "24h": "oui, ouvert 24h/24" }[f.get("urg")];
    const lines = [
      "Vétérinaire proposé via Pattebleue (à vérifier avant ajout, amenity=veterinary) :",
      "Nom : " + nom,
      "Adresse : " + adr + (placed ? "" : " (adresse non trouvée, note placée au centre de la carte)"),
    ];
    if (f.get("tel")) lines.push("Téléphone : " + f.get("tel").trim());
    lines.push("Urgences : " + urg);
    const sp = f.getAll("spec");
    if (sp.length) lines.push("Spécialités : " + sp.join(", "));
    if (f.get("horaires")) lines.push("Horaires : " + f.get("horaires").trim());
    if (f.get("web")) lines.push("Site web : " + f.get("web").trim());
    if (f.get("note")) lines.push("Remarque : " + f.get("note").trim());

    try {
      const body = new URLSearchParams({ lat: ll.lat.toFixed(6), lon: ll.lng.toFixed(6), text: lines.join("\n") });
      const res = await fetch(OSM_NOTES, { method: "POST", body });
      if (!res.ok) throw new Error(res.status);
      const note = await res.json();
      const id = note && note.properties && note.properties.id;
      $("#add-link").href = id ? "https://www.openstreetmap.org/note/" + id : "https://www.openstreetmap.org/#map=18/" + ll.lat + "/" + ll.lng + "&layers=N";
      $("#add-fields").hidden = true;
      $("#add-done").hidden = false;
      btn.textContent = "Fermer";
      btn.disabled = false;
      $("#add-cancel").hidden = true;
      $("#add-done").focus();
    } catch (err) {
      btn.disabled = false;
      btn.textContent = "Envoyer la proposition";
      addError("L’envoi n’a pas fonctionné. Vérifiez votre connexion et réessayez dans un instant.");
    }
  });
  dlg.addEventListener("close", () => { $("#add-cancel").hidden = false; });

  // ---------- Démarrage ----------
  let moveTimer = null;
  map.on("moveend", () => {
    renderChips();
    renderList();
    clearTimeout(moveTimer);
    moveTimer = setTimeout(loadArea, 350);
  });

  setView("map");
  // Liens depuis la page d’accueil : ?q=Lyon, ?autour=1, ?spec=nac, #urgence, #proposer
  const params = new URLSearchParams(location.search);
  for (const id of params.getAll("spec")) if (SPECS.some((x) => x.id === id)) state.specs.add(id);
  if (location.hash === "#urgence") setSos(true);
  renderList();
  loadInitial();
  map.invalidateSize();
  if (params.get("q")) { $("#q").value = params.get("q"); $("#search").requestSubmit(); }
  else if (params.get("autour")) $("#locate").click();
  if (location.hash === "#proposer") document.querySelector("[data-open-add]").click();
  // Les horaires « ouvert maintenant » changent avec le temps
  setInterval(() => { if (state.ohReady) refresh(true); }, 5 * 60 * 1000);
})();
