# 3D-Lab

Un éditeur de modèles 3D pour Minecraft, avec Claude dans un chat à droite de la vue 3D. Il est basé sur [Blockbench](https://github.com/JannisX11/blockbench) 5.2.4 et reste sous licence GPL-3.0.

## Utiliser

Lance `dist-electron\3D-Lab_x64_5.2.4.exe`. Il n'y a rien à installer. Claude Code doit être installé et connecté sur le PC : 3D-Lab passe par lui et n'enregistre aucun identifiant.

- **Créer** : écris ce que tu veux dans le chat. Sans projet ouvert, choisis d'abord le format.
- **Modifier une partie** : sélectionne-la (clic dans la vue 3D ou dans la liste), puis écris ta demande. Claude ne peut toucher qu'à cette partie.
- **Une seule face** : active « Cibler la face », puis clique sur la face. Claude peut seulement changer sa couleur.
- **Refaire** : demande une autre version de la sélection.
- **Image de référence** : colle-la ou dépose-la dans le chat.
- **Annuler** : un seul Ctrl+Z annule tout ce qu'a fait un message.
- **Modèle et effort** : icône de réglages en haut du chat.

Les conversations sont gardées dans `%APPDATA%\3D-Lab`, à part des fichiers `.bbmodel`. Ces fichiers restent lisibles par Blockbench.

Pour l'instant, Claude ne met que des couleurs unies. Les textures dessinées puis les animations viendront aux étapes suivantes ; en attendant, tu peux les faire à la main avec les outils habituels.

## Développer

```
npm install
npm run dev             # lance l'app et la recompile à chaque changement
npm test                # tous les essais, sans appeler Claude
npm run build-windows   # refait l'exécutable dans dist-electron
```

Essais avec le vrai Claude (ils consomment ton abonnement) :

```
npm run build-electron
node tests/live/criteria.mjs edit essais
node tests/live/criteria.mjs "make:bedrock:un petit robot" essais
```

Le code propre à 3D-Lab est dans `js/ai`, `electron/ai`, `css/ai.css` et `tests`. Les lignes changées dans les fichiers d'origine portent un commentaire `3D-Lab` :

```
git grep -n "3D-Lab"
```

## Prendre une nouvelle version de Blockbench

```
git fetch upstream --tags
git merge v5.3.0        # le numéro voulu
npm install
npm test
```

En cas de conflit, garde les lignes marquées `3D-Lab`. Ne remets ni `electron-updater` ni `publish` dans `package.json` : la mise à jour automatique remplacerait 3D-Lab par Blockbench.

## Distribuer

3D-Lab est prévu pour ton usage personnel. Pour le donner à d'autres, il faudra publier le code sous la même licence et remplacer la connexion par une clé API : l'abonnement Claude ne couvre pas une app distribuée.
