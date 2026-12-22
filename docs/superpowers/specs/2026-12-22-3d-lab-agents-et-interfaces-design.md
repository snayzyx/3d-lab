# 3D-Lab : plusieurs agents, et l'onglet « Interface »

Demandé par l'utilisateur le 2026-12-22. Deux chantiers, dans cet ordre.

## A. Plusieurs agents, l'app reste utilisable

### But
- Un agent par onglet, jusqu'à 4 qui travaillent en même temps.
- Pendant qu'un agent travaille, l'utilisateur fait ce qu'il veut : changer d'onglet, en ouvrir, modifier à la main **le même modèle**, annuler, enregistrer.

### Approches
- **Une fenêtre cachée par agent**, copie du projet synchronisée : lourd en mémoire, deux versions à réconcilier. Écarté.
- **Débloquer seulement les autres onglets** : ne répond pas à « utiliser l'app ». Écarté.
- **Des visites** : retenu. Pour chaque action, l'app passe sur le projet de l'agent, applique, et revient, sans que rien ne s'affiche entre les deux. Mesuré : 40 ms aller-retour avec 257 cubes ; caméra, sélection, mode, pose et texture choisie intacts.

### Règles
1. Une visite attend un moment calme : aucun bouton de souris enfoncé, aucune modification manuelle ouverte, aucune frappe dans un champ de l'éditeur depuis 1,5 s. Le chat ne compte pas.
2. Une seule visite à la fois. Le script de Claude tourne en dehors des visites.
3. Si le projet a changé pendant que le script tournait, le script est rejoué sur le nouvel état.
4. Un message de Claude reste une seule étape d'annulation tant que l'utilisateur n'a rien fait entre-temps. Sinon Claude en ouvre une nouvelle après celle de l'utilisateur.
5. Claude est prévenu quand l'utilisateur a modifié le modèle entre deux actions.
6. Fermer un onglet où Claude travaille, ou la fenêtre, demande confirmation.
7. Une animation en lecture reprend après la visite. Dans les modes Animer et Affichage, le modèle est remis au repos le temps de la visite.
8. Quand Claude ouvre un autre projet, l'utilisateur n'y est emmené que s'il regardait encore l'onglet de départ.
9. L'onglet d'un agent au travail porte un signe ; un message court annonce la fin si l'utilisateur est ailleurs.
10. Le brouillon du chat (texte, images) appartient à son onglet.

## B. L'onglet « Interface »

### But
Depuis un modèle, « fais-lui un tooltip » ouvre un onglet Interface assorti à l'objet. On y fait des tooltips (d'abord) et des GUI, par le chat ou à la main.

### Approches
- **Des plaques dans la vue 3D** : imprécis au pixel, pénible à repeindre. Écarté.
- **Un format d'image de Blockbench tel quel** : pas d'aperçu en jeu, pas de cadre extensible. Écarté.
- **Un format à part, bâti sur l'éditeur d'images** : retenu et approuvé.

### Ce qu'il contient
- **Tooltip** : deux images, fond et cadre, étirées par le jeu en 9 morceaux (`nine_slice`). Valeurs du jeu 26.4.1 : 100×100, bord 9 pour le fond, bord 10 et milieu étiré pour le cadre.
- **GUI** : une image de 256×256, fenêtre de 176 de large, cases de 18 aux places du jeu (coffre de 1 à 6 rangées, distributeur, entonnoir, établi, four, enclume), ou cases libres pour un mod.
- **Lien avec l'objet** : nom, couleurs, matières et image de l'objet, repris de l'onglet d'origine.
- **Aperçu en jeu** : le tooltip autour d'un vrai texte, qui grandit avec lui ; la GUI avec l'objet dans une case.
- **À la main** : outils de peinture habituels. L'aperçu suit chaque trait.

### Export
Un dossier de pack de ressources : `assets/<espace>/textures/gui/sprites/tooltip/<nom>_background.png` et `_frame.png` avec leurs `.png.mcmeta` ; la GUI dans `assets/<espace>/textures/gui/container/`, avec la liste des cases dans un fichier JSON. L'app montre la commande `/give` avec `tooltip_style` (Java 1.21.2 et plus).

L'utilisateur n'a pas dit s'il vise un mod, un serveur ou un pack : le pack de ressources sert aux trois.

### Hors périmètre
Code de mod, réglages propres à un plugin, Bedrock.

## Critères
1. Deux onglets reçoivent chacun leur demande en même temps et finissent tous les deux, chacun avec son travail.
2. Pendant une demande, une modification manuelle du même modèle est gardée, et Ctrl+Z l'annule séparément.
3. Rien ne clignote et rien ne bouge pour l'utilisateur pendant une visite.
4. Avec le vrai Claude, un tooltip assorti à la pioche sort d'un seul message ; ses fichiers s'affichent correctement avec les règles d'étirement du jeu.
5. L'aperçu et l'export donnent les mêmes pixels.
