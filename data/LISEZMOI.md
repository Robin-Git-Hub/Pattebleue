# Les données

- `veterinaires.json` : tous les vétérinaires de France tirés d’OpenStreetMap. Il est **créé et mis à jour automatiquement** chaque lundi par GitHub (voir `.github/workflows/maj-donnees.yml`). Ne pas le modifier à la main. Tant qu’il n’existe pas, le site interroge OpenStreetMap en direct.
- `complements.json` : vos ajouts à la main. Exemple :

```json
[
  { "osm": "node/123456789", "urgence": true, "h24": true, "specialites": ["nac", "chir"] },
  { "nom": "Clinique des Urgences du Lac", "lat": 45.123, "lon": 5.456, "telephone": "04 00 00 00 00",
    "adresse": "1 rue du Lac, 74000 Annecy", "urgence": true, "horaires": "24/7" }
]
```

`osm` est l’identifiant visible dans le lien « Info erronée ? La corriger » d’une fiche (ex. `node/123456789`).
Spécialités possibles : nac, chat, equin, rurale, chir, imagerie, comport, ophtalmo, dermato, cardio, dent, osteo, faune.

Le mieux reste de corriger directement OpenStreetMap (étiquettes `emergency=yes`, `opening_hours=24/7`) : la correction profite à tout le monde et revient ici automatiquement.
