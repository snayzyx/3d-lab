# 3D-Lab

Décris un modèle Minecraft, 3D-Lab le construit : cubes, os, textures et animations. Ensuite tu retouches tout, à la main ou en le demandant.

![L'éditeur, avec le modèle au centre et le chat à droite](docs/images/editeur.png)

3D-Lab est un éditeur 3D pour Windows, dérivé de [Blockbench](https://github.com/JannisX11/blockbench). On y retrouve ses outils de modélisation, de dessin et d'animation, avec un chat relié à [Claude Code](https://claude.com/claude-code) à côté de la vue 3D.

## Ce qu'il fait

- **Créer en discutant.** « Un robot de guerre gris, avec idle, marche, attaque et mort. » Tu peux coller une image de référence. Le type de projet est choisi pour toi : objet, bloc, créature, entité de mod…
- **Retoucher juste ce qu'il faut.** Sélectionne une partie, une face, quelques pixels ou quelques clés d'animation : le reste ne bouge pas.
- **Mélanger la main et le chat.** Pars de ta propre base, corrige ce que Claude a fait, redemande une suite. Un message s'annule d'un seul Ctrl+Z.
- **Travailler pendant ce temps.** Chaque onglet a sa conversation, et quatre demandes peuvent avancer en même temps.
- **Faire les interfaces assorties.** Tooltips et GUI, avec un aperçu tel que Minecraft les affiche et l'export en pack de ressources.
- **Garder un style.** Enregistre l'allure d'un modèle, puis réutilise-la pour les suivants.
- **Tester en jeu.** Un clic ouvre Minecraft avec ton modèle devant toi.

![Le panneau de test dans Minecraft : animations, hitbox, os et taille](docs/images/en-jeu.png)

Dans le jeu, un panneau permet de jouer les animations image par image, de régler la hitbox, d'afficher les pivots et les cubes, de masquer des os, et de tourner, agrandir ou faire marcher le modèle.

## Installer

1. Installe [Claude Code](https://claude.com/claude-code) et connecte-toi avec ton compte. Sans lui, l'éditeur marche, mais pas le chat.
2. Télécharge l'exécutable dans les « Releases » de ce dépôt et lance-le. Il n'y a rien d'autre à installer.

L'exécutable n'est pas signé : Windows peut afficher un avertissement au premier lancement. Si tu préfères, construis-le toi-même (voir plus bas).

Pour tester en jeu, il faut posséder Minecraft Java Edition. 3D-Lab se sert d'une version avec Fabric déjà présente sur le PC (26.1 ou plus récente). S'il n'y en a pas, il propose d'en télécharger une depuis les serveurs de Mojang et de Fabric, après t'avoir demandé d'accepter les [conditions de Minecraft](https://www.minecraft.net/eula).

Le [mode d'emploi](GUIDE.md) détaille chaque fonction.

## Tes données

- 3D-Lab lance le Claude Code installé sur ton PC. Il ne lit et n'enregistre aucun identifiant.
- Ce que tu écris, tes images de référence et le contenu du modèle ouvert sont envoyés à Claude quand tu envoies un message.
- Les conversations et les réglages restent sur ton PC, dans `%APPDATA%\3D-Lab`.
- Les projets sont des fichiers `.bbmodel`, que Blockbench sait ouvrir.

## Construire depuis le code

Il faut [Node.js](https://nodejs.org) 20 ou plus récent.

```
npm install
npm run dev             # lance l'app et la recompile à chaque changement
npm test                # tous les essais, sans appeler Claude
npm run build-windows   # l'exécutable, dans dist-electron
```

Le code propre à 3D-Lab est dans `js/ai`, `electron/ai`, `css/ai.css`, `css/home.css`, `mod` et `tests`. Dans les fichiers venus de Blockbench, les lignes changées portent un commentaire `3D-Lab`.

Ce qui reste à corriger ou à décider est dans [TODO.md](TODO.md).

## Licence et crédits

3D-Lab est une version modifiée de Blockbench 5.2.4, par [JannisX11](https://github.com/JannisX11) et ses contributeurs. Il est distribué sous la même licence, [GPL-3.0 ou ultérieure](LICENSE.MD).

Ce projet n'est ni fait, ni approuvé par l'équipe de Blockbench, Anthropic, Mojang ou Microsoft. Pour un problème avec 3D-Lab, écris ici et non à Blockbench.
