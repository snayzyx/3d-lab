# 3D-Lab, étape 2 : le studio par script

Remplace la création cube par cube de l'étape 1 et absorbe les étapes textures et animations.

## Pourquoi
- Dans l'app, Claude décrit chaque cube en JSON (environ 100 tokens par cube) et ne peut poser que des couleurs unies. Hors de l'app, il écrit un programme : il est meilleur et moins cher.
- Niveau **minimum** fixé par l'utilisateur avec trois modèles faits par Claude Opus 5.6 hors de l'app :

| Modèle | Cubes | Points à égaler |
|---|---|---|
| Araignée steampunk | 853 | 22 matières, pattes articulées, engrenages répétés, 5 animations |
| Coffre de rubis | 201 | cristaux, flammes animées image par image, ouverture |
| Pioche de saphir | 39 | aura animée qui suit la silhouette, réglages d'affichage en main |

## But
1. Un modèle de ce niveau sort d'une conversation, texturé et animé.
2. Le moins de tokens possible : tout ce qui est mécanique est fait par l'app.
3. L'utilisateur choisit le modèle de Claude et l'effort, dans des sélecteurs dessinés pour l'app.
4. Le chat montre les tokens de chaque message.

## Approches
- **Garder les outils JSON et ajouter des textures** : coût par cube inchangé, écarté.
- **Laisser Claude écrire des fichiers avec ses outils habituels** : accès au disque, pas d'annulation unique, écarté.
- **Un outil `build` qui exécute un script court dans un espace isolé** : retenu, essayé en prototype (1 350 tokens contre 3 649 pour la même demande, avec textures).

## Le script
Un outil `build(script)`. Le script décrit, l'app vérifie tout puis applique tout, ou rien.

- **Formes** : `box`, `plane`, `bar` (entre deux points), `chain` (corne, queue, tentacule), `ring` (engrenage), `turn`, `mirror`, `group` (os, coordonnées locales à son pivot).
- **Matières** : `mat(nom, couleur, genre, options)`. L'app peint : tons décalés en teinte, biseaux, rivets, cadres, coulures, mousse. `paint` et `pix` pour un dessin sur mesure.
- **Effets** : `aura` suit la silhouette ; flammes et fumée animées.
- **Animations** : `anim` avec des fonctions du temps ou des clés, noms d'os avec `*`.
- **Existant** : `into`, `repaint`, `remove`. Les matières restent dans le projet et se réutilisent sans être redéfinies.
- **Affichage en main** : `display` pour les objets Java.

L'app corrige seule les faces qui clignotent, partage les pixels identiques, et signale les morceaux qui ne touchent rien.

## Sécurité
Le script tourne dans un worker, lui-même dans une iframe isolée : pas de Node, pas de fichiers, pas de réseau (CSP `default-src 'none'`), arrêt après 10 s. L'app ne reçoit que des données, revérifiées avant usage. Verrous, sélection et annulation unique : règles de l'étape 1.

## Outils de Claude
`build`, `update`, `duplicate`, `delete`, `look`, `get_project`, `get_elements`. `create` et `set_color` disparaissent. `look` sait cadrer une partie et montrer un instant d'une animation.

## Hors périmètre
Refonte complète de l'interface (étape 4), sons, particules, génération d'images par un service externe.

## Critères
1. Avec le vrai Claude, une créature steampunk atteint au moins 300 cubes, 8 matières, des os et 2 animations, en un message.
2. Une épée coûte moins de tokens que dans l'étape 1, avec des textures.
3. Un script hostile n'atteint ni les fichiers, ni le réseau, ni l'éditeur.
4. Un seul Ctrl+Z annule cubes, textures et animations.
5. Aucun sélecteur natif dans le chat ; clavier et souris fonctionnent.
