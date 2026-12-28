# MapMuncher

**Mange les vraies rues de ton quartier en 3 secondes — zéro inscription.**

Jeu d'arcade web viral inspiré des labyrinthes néon, généré en temps réel à partir des vraies rues et commerces d'OpenStreetMap (stack 100 % gratuite : Photon + Overpass API avec proxy/cache anti-crash).

## Fonctionnalités V1

- **Zéro friction** : géolocalisation (« Mon quartier »), recherche d'adresse en direct (Photon / Nominatim) ou 6 **Villes Légendaires** en 1 clic (Champs-Élysées, Le Marais, Shibuya, SoHo NYC, Presqu'île Lyon, Soho Londres).
- **Gameplay jouable sur vraies rues** :
  - Graphe routier nettoyé côté serveur (snap 8 m, compression des nœuds degré-2 avec conservation des courbes, plus grande composante connexe).
  - **Input Buffering (350 ms)** + **Angle Snapping** aux intersections.
  - **Téléporteurs de bordure** (paires de portails opposés) et **méga-pastilles dorées** dans les impasses.
  - 4 fantômes avec pathfinding BFS (`BLITZ`, `VEX`, `ORBIT`, `GLITCH`).
  - Contrôles clavier (Flèches, ZQSD, WASD) et mobile (swipe tactile ultra réactif + pavé directionnel).
  - Synthétiseur audio arcade Web Audio (zéro fichier audio externe).
- **Boucle virale** :
  - Carte récapitulative PNG façon Strava/Wordle (générée sur Canvas).
  - Lien de défi magique (`?lat=...&lng=...&name=...&target=...&challenger=...`) avec barre d'objectif en direct.
  - Classement hyper-local **Roi du quartier (72h)** sans inscription.
- **Monétisation prête dès le Jour 1 (3 paliers)** :
  1. **Palier 1 — Rewarded Video** (`src/services/adProvider.ts`) : adaptateur plug-and-play Google AdSense H5 Games Ads (`window.adBreak`) et AdinPlay (`window.aiptag`), avec aperçu interactif intégré de 5s pour « Revivre ici » et « Radar Fantômes ».
  2. **Palier 2 — Sponsored POIs Self-Serve (19 €/mois)** : modale dédiée permettant à n'importe quel commerce de s'activer en démo live sur la carte (couleur néon, pouvoir spécial, message et code promo + compteurs impressions/récupérations).
  3. **Palier 3 — Drive-to-Store / Marques** : moteur de règles automatique transformant les enseignes détectées sur OpenStreetMap (mode démo actif : Starbucks, McDonald's, Red Bull Spot).

## Architecture

- `server.js` : serveur Node.js/Express (`PORT` env, par défaut `8080`) exposant `/api/geocode`, `/api/reverse`, `/api/map`, `/api/sponsored-pois`, `/api/leaderboard`.
- `server/overpass.js` : requêtes Overpass avec bascule multi-miroirs et cache géo LRU (~110 m, TTL 12h) + déduplication des requêtes simultanées.
- `server/graphBuilder.js` : projection locale en mètres, snapping, compression, portails, pastilles et overlay sponsorisé.
- `src/` : React 19 + Vite 6 + TypeScript + HTML5 Canvas 2D HiDPI.

## Commandes

```bash
bun install
bun run typecheck
bun run build
npm start
```

Ouvrir `http://localhost:8080`.
