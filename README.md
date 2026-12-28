# MapMuncher

**Mange les rues de ton quartier en 3 secondes — zéro inscription.**

Jeu d'arcade web viral inspiré des labyrinthes néon, généré en temps réel à partir des vraies rues et commerces d'OpenStreetMap (stack 100 % gratuite : Photon + Overpass API avec proxy/cache anti-crash).

## Fonctionnalités

- **Zéro friction** : géolocalisation (« Mon quartier »), recherche d'adresse en direct (Photon / Nominatim) ou 6 **Villes Légendaires** en 1 clic.
- **Gameplay jouable sur vraies rues** : snap 8 m, compression degré-2, plus grande composante connexe, **input buffering 480 ms** + **angle snapping**, téléporteurs de bordure, méga-pastilles d'impasse, 4 fantômes BFS, clavier (Flèches / ZQSD / WASD), swipe mobile + pavé tactile, synthétiseur audio Web Audio.
- **Boucle virale** : carte récapitulative PNG 900×1125 façon Strava/Wordle, lien de défi magique (`?lat=...&lng=...&name=...&target=...`), classement hyper-local **Roi du quartier (72 h)** sans inscription.
- **Monétisation sans Stripe dès le Jour 1** :
  1. **Offre Pionnier (Liste d'attente · 1er mois offert)** : formulaire intégré avec aperçu néon immédiat sur la carte, compteur live anonyme, anti-spam honeypot et persistance privée.
  2. **Espace Fondateur privé** (`ADMIN_KEY`) : consultation des leads, export CSV, activation en live en 1 clic et suppression.
  3. **Rewarded Video** (`src/services/adProvider.ts`) : adaptateur prêt pour Google AdSense H5 Games Ads / AdinPlay (« Revivre ici » et « Radar Fantômes »).
  4. **Drive-to-Store / Marques** : règles démo actives sur les vrais **Starbucks**, **McDonald's** et enseignes locales (**Red Bull Spot**).

## Déploiement Vercel (0 € / sans facturation)

- `vercel.json` : build Vite (`dist/`) + fonction Node.js (`api/index.js`) dans `cdg1` (Paris).
- Persistance : **Vercel Blob (store privé)** lorsque `BLOB_READ_WRITE_TOKEN` est défini (sinon repli mémoire automatique en local).
- Variable d'environnement requise en prod : `ADMIN_KEY` (clé privée d'accès à l'Espace Fondateur).
- Métriques personnalisées émises via `@vercel/functions` : `map.loaded`, `map.duration_ms`, `geocode.searched`, `geocode.duration_ms`, `sponsor_lead.created`, `leaderboard.submitted`.

## Commandes locales

```bash
bun install
bun run typecheck
bun run build
npm start
```
