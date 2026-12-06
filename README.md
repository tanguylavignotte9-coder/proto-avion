# Proto Avion ✈ — pilote de fret

Prototype de jeu d'avion jouable dans le navigateur (Three.js + Vite).
Vous êtes pilote de brousse dans l'archipel de Vallonie : récupérez des cargaisons avec leur manifeste,
livrez-les dans d'autres aéroports et gagnez de quoi entretenir et améliorer votre avion.

## Lancer le jeu

### Windows : en 1 clic
Double-cliquez sur **`Jouer.bat`**. Au premier lancement il installe les dépendances (connexion internet requise),
puis ouvre le jeu dans votre navigateur. Laissez la fenêtre noire ouverte pendant la partie ; fermez-la pour arrêter.
Prérequis : [Node.js](https://nodejs.org) (version LTS) installé une fois pour toutes — le script ouvre la page de téléchargement s'il est absent.

### Autres systèmes / en ligne de commande

```bash
npm install
```

```bash
npm run dev
```

Ouvrez ensuite l'adresse affichée (par défaut http://localhost:5173) dans Chrome, Edge ou Firefox.
Pour une version optimisée : `npm run build` puis `npm run preview` (le dossier `dist/` peut être hébergé tel quel, par exemple sur GitHub Pages).

## Ce que contient le prototype

| Demande | Implémentation |
|---|---|
| Pilotage entre simulation et arcade | Modèle de vol physique (portance avec décrochage, traînée induite, effet de sol, hélice à puissance limitée, densité de l'air selon l'altitude, contact sol par ressorts-amortisseurs) avec moments simplifiés. 3 modes : **Assisté** (coordination auto, protection décrochage, retour à plat), **Normal**, **Réaliste** (lacet inverse, effet de couple, abattée au décrochage). |
| Un grand monde | Archipel procédural de 40 × 40 km : plaines, massifs enneigés, lacs, côtes, une île, forêts, villages. Relief par tuiles avec niveaux de détail, brouillard et nuages. |
| Un avion | Le « Colibri C-2 » (F-PROT), monomoteur cargo à aile haute et train tricycle fixe, gouvernes animées, cockpit intérieur avec tableau de bord fonctionnel (anémomètre, horizon, altimètre, bille, conservateur de cap, vario, compte-tours, carburant, GPS, voyants). |
| Vue première personne à pied et en avion | À pied en FPS (marche, course, saut, collisions). En avion : vue cockpit avec regard libre à la souris / chapeau, et vue extérieure (touche C). |
| Compatibilité HOTAS | API Gamepad : joysticks, manettes des gaz, palonniers et manettes standard. Plusieurs périphériques à la fois, assignation de chaque axe/bouton, inversion, zone morte, chapeau POV pour le regard. Assignation automatique au branchement, sauvegardée. |
| Boucle de gameplay | Bureau de fret → manifeste → caisses physiques à porter jusqu'à la soute → vol → déchargement dans la zone de fret de destination → paiement (selon état des colis et délai) → atelier : carburant, réparations, améliorations. |

### Aéroports
Port-Vallon (PVL, base), Mont-Aigu (MTA, altiport à 1 380 m, piste courte), Lac-Clair (LCL), Île-Brune (IBR),
Cap-Nord (CPN), Plaine-Haute (PLH), Baie-des-Pins (BDP). Chacun possède piste, bureau de fret, zone de fret,
hangar-atelier, pompe à carburant et tour.

### Économie
- Contrats : courrier, matériel médical, pièces mécaniques, denrées, électronique, échantillons, carburant…
  Masse, fragilité et urgence variables. Livraison en retard : −40 %, en avance : +10 %, colis abîmés : paiement réduit.
- Usure : le moteur s'use en vol ; atterrissages durs, facteur de charge excessif et survitesse abîment train et cellule.
  Un moteur mal entretenu perd de la puissance puis a des ratés.
- Améliorations : moteur préparé (3 niveaux), carénages, réservoirs, soute étendue (jusqu'à 8 caisses), train renforcé,
  kit STOL, GPS, pilote automatique.
- Accident : frais de récupération, cargaisons à bord perdues, avion remorqué à l'aéroport le plus proche.

## Commandes clavier

Les touches sont lues par **position physique** : ZQSD en AZERTY = WASD en QWERTY.

**À pied** : ZQSD se déplacer · souris regarder · Maj courir · Espace sauter · **E** interagir (bureau de fret, atelier,
prendre / charger / décharger une caisse, monter à bord) · G poser la caisse · M carte · H aide · Échap pause.

**En vol** : Z/S (ou ↑/↓) profondeur · Q/D (ou ←/→) ailerons · A/E palonnier · R/F gaz · Espace freins ·
P frein de parking · V/B volets · T/G trim · I moteur · C vue · N recentrer le regard · K pilote auto ·
J HUD · E sortir (avion arrêté, moteur coupé).

### Premier vol
1. Au bureau de fret de Port-Vallon (E), choisissez un contrat d'une caisse et acceptez le manifeste.
2. Portez la caisse (E) depuis la zone verte jusqu'à la porte cargo, côté droit de l'avion, et chargez-la (E).
3. Montez par la porte pilote (côté gauche), I pour démarrer, P pour desserrer le frein, roulez jusqu'à la piste (A/E pour diriger).
4. Plein gaz (R), tirez légèrement vers 55 kt, montez vers 75 kt, croisière 110-120 kt. La carte (M) montre la route.
5. Approche vers 65-70 kt avec 2 crans de volets, arrondi juste avant le sol (moins de 600 ft/min au toucher).
6. Arrêtez-vous, coupez le moteur (I), sortez (E), déchargez la caisse et déposez-la dans la zone de fret verte.

## HOTAS / joystick
Menu **Commandes & HOTAS** (écran titre ou pause). Branchez le périphérique et **appuyez sur un de ses boutons**
(les navigateurs ne révèlent les manettes qu'après une première action). Pour chaque fonction, cliquez sur
« Assigner » puis bougez l'axe ou pressez le bouton voulu. Les jauges en direct aident à vérifier le sens.

## Structure du code

```
src/
  main.js                 boucle de jeu, modes à pied / en vol, caméras, interactions, économie
  core/                   bruit procédural, utilitaires, sons procéduraux (Web Audio)
  world/heightfield.js    relief (fonction pure) + aplanissement des aéroports + hauteur de collision
  world/terrain.js        tuiles de terrain avec LOD, couleurs, arbres instanciés
  world/airports*.js      données et construction 3D des aéroports, collisions des bâtiments
  world/sky.js            ciel, soleil et ombres, eau, nuages
  aircraft/flight.js      modèle de vol et contacts au sol
  aircraft/model.js       modèle 3D et cockpit
  aircraft/instruments.js tableau de bord (canvas)
  aircraft/autopilot.js   pilote automatique
  player/walker.js        déplacement à pied
  input/input.js          clavier, souris, manettes / HOTAS et assignations
  game/economy.js         contrats, prix, améliorations
  game/cargo.js           caisses physiques
  ui/ui.js                HUD, menus, bureau de fret, atelier, carte, configuration des commandes
tools/
  flighttest.mjs          banc d'essai du modèle de vol (node tools/flighttest.mjs [0|1|2])
  heightmap.mjs           export PNG de la carte des hauteurs
```

La partie est sauvegardée automatiquement dans le navigateur (localStorage) toutes les 30 s et à chaque étape importante.
