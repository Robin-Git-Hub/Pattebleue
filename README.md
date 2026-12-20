# Pattebleue

Carte gratuite des vétérinaires en France : urgences et gardes 24h/24, cliniques ouvertes maintenant, spécialités (NAC, chats, chevaux, animaux de ferme, chirurgie, imagerie, comportement…).

- **100 % gratuit** : aucune clé d’API, aucun serveur à payer, aucun compte pour les visiteurs.
- **Données** : OpenStreetMap (libres, corrigeables par tous). Fond de carte OpenStreetMap.
- **Site statique** : HTML, CSS et JavaScript simples. Rien à compiler.
- **Accessible** : police Atkinson Hyperlegible (conçue pour les personnes malvoyantes), contrastes forts, navigation au clavier, liste lisible par les lecteurs d’écran, installable sur le téléphone.

## Essayer sur votre ordinateur

Dans ce dossier : `python3 -m http.server 8000` puis ouvrez http://localhost:8000
(ouvrir `index.html` en double-cliquant ne suffit pas : le navigateur bloque le chargement des données).

## Mettre en ligne gratuitement

### Option 1 : GitHub Pages (recommandée, données mises à jour chaque semaine)

1. Créez un compte gratuit sur https://github.com puis un dépôt **public** nommé `pattebleue`.
2. Envoyez-y tout le contenu de ce dossier (bouton « uploading an existing file », glissez les fichiers, y compris le dossier `.github`).
3. Dans le dépôt : **Settings → Pages → Branch : main / (root) → Save**. Le site est en ligne quelques minutes plus tard sur `https://VOTRE-NOM.github.io/vetofacile/`.
4. **Actions → Mise à jour des données → Run workflow** : crée `data/veterinaires.json` (tous les vétérinaires de France). Ensuite c’est automatique chaque lundi.

### Option 2 : Netlify Drop (le plus rapide, 2 minutes)

1. Allez sur https://app.netlify.com/drop et créez un compte gratuit.
2. Glissez ce dossier dans la page. C’est en ligne.
Sans fichier de données, le site interroge OpenStreetMap en direct : ça marche, mais c’est un peu plus lent.

## Fichiers

| Fichier | Rôle |
|---|---|
| `index.html` | La page |
| `style.css` | Le design (couleurs en haut du fichier) |
| `app.js` | La carte, les filtres, la recherche ; spécialités reconnues dans `SPECS` |
| `index.html` | Page d’accueil |
| `carte.html` | La carte des vétérinaires |
| `data/overture.json` | Environ 4 000 vétérinaires absents d’OpenStreetMap, repris d’Overture Maps (licence CDLA Permissive 2.0), mis à jour par `scripts/maj-overture.py` |
| `data/complements.json` | Vos ajouts à la main (voir `data/LISEZMOI.md`) |
| `scripts/maj-donnees.mjs` | Télécharge les vétérinaires de France |
| `vendor/` | Bibliothèques libres : Leaflet, MarkerCluster, opening_hours |

## Limites à connaître

- OpenStreetMap recense environ 4 200 vétérinaires en France, et peu d’entre eux indiquent qu’ils font les urgences. Le bouton « 3115 » reste donc essentiel. Chaque correction faite sur OpenStreetMap (ou dans `complements.json`) améliore la carte.
- Les spécialités sont déduites du nom et de la description de l’établissement.
- Le fond de carte vient des serveurs d’OpenStreetMap, gratuits pour un usage raisonnable. Si le site devient très fréquenté, il faudra passer à un fournisseur de tuiles dédié.
