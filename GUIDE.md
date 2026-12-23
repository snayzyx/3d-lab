# Mode d'emploi de 3D-Lab

## Utiliser

Lance l'exécutable `3D-Lab_x64_5.2.4.exe`. Il n'y a rien à installer. La première ouverture prend quelques secondes, le temps de déballer l'application dans `%LOCALAPPDATA%\3D-Lab` (environ 320 Mo) ; les suivantes sont immédiates. Une nouvelle version remplace l'ancienne, et supprimer ce dossier ne touche ni à tes projets ni à tes réglages. Claude Code doit être installé et connecté sur le PC : 3D-Lab passe par lui et n'enregistre aucun identifiant.

Au premier lancement, une présentation en six étapes montre l'essentiel et règle le thème, les raccourcis et la langue. Pour la revoir : **Aide > Présentation de 3D-Lab**. L'accueil ouvre ensuite tes projets récents, trois exemples, ou un nouveau modèle à faire à la main.

- **Créer** : écris ce que tu veux dans le chat. Pas besoin de choisir un type de projet : Claude prend celui qui convient (objet, créature, entité de mod…). Si tu demandes un tout autre modèle, il l'ouvre dans un nouvel onglet. Claude fait les cubes, les os, les textures et les animations dans la même réponse.
- **Animer** : nomme les animations que tu veux (« idle, marche, attaque, mort ») et ce qui s'y passe. Les pieds restent posés au sol quand le corps bouge, et chaque clé reste modifiable à la main.
- **Style** : Claude n'en impose pas. Il suit tes mots, tes images et ce qui est déjà dans le projet. Plus tu précises (style, taille, couleurs, niveau de détail), plus le résultat colle.
- **Partir de ta base** : modélise à la main, puis demande la suite. Claude voit tes cubes et ne change que ce que tu demandes.
- **Retoucher ce qu'il a fait** : tout reste modifiable à la main, et il ne revient pas sur tes retouches. Des cubes identiques partagent la même zone de texture : si tu peins une patte, les pattes jumelles changent aussi.
- **Modifier une partie** : sélectionne-la (clic dans la vue 3D ou dans la liste), puis écris ta demande. Claude ne peut toucher qu'à cette partie.
- **Une seule face** : active « Cibler la face », puis clique sur la face. Claude peut seulement la repeindre.
- **Un bout de texture** : en mode Dessin, prends l'outil de sélection (M) et trace un rectangle directement sur le modèle, ou sur la texture. Claude ne change que ces pixels (« ajoute une fissure ici »). Le contour rose montre toutes les faces qui partagent cette zone. Maj ajoute, Ctrl enlève, un simple clic relâche.
- **Quelques clés d'animation** : en mode Animer, sélectionne des clés sur la timeline (clic, Maj + clic ou rectangle), puis écris ta demande (« plus d'élan ici »). Claude ne change que ces clés-là : les autres et la durée ne bougent pas. Une clé que tu viens de poser ne compte pas tant que tu n'as pas cliqué dessus.
- **Refaire** : demande une autre version de la sélection.
- **Image de référence** : colle-la ou dépose-la dans le chat.
- **Plusieurs demandes en même temps** : chaque onglet a son Claude, et quatre peuvent travailler à la fois. Un cercle tourne sur l'onglet pendant le travail, une pastille verte dit que c'est fini.
- **Continuer pendant ce temps** : change d'onglet, modélise, peins, annule, enregistre, même dans le modèle sur lequel Claude travaille. Il attend que tu relâches la souris, garde ce que tu as fait et en tient compte.
- **Annuler** : le bouton « Annuler » sous la réponse, ou un seul Ctrl+Z, annule tout ce qu'a fait un message. « Rétablir » le remet. Si tu as modifié le modèle entre-temps, tes gestes et les siens s'annulent séparément.
- **Voir le résultat** : sous la réponse, « Voir » sélectionne ce que Claude a changé et le centre dans la vue. Un bouton par animation la joue directement.
- **Enchaîner** : écris la suite pendant que Claude travaille, elle part quand il a fini. Le crayon reprend un message en attente. Si tu arrêtes Claude, les messages en attente reviennent dans la zone de texte.
- **Notification** : si 3D-Lab n'est pas au premier plan quand Claude finit, Windows te prévient.
- **Clavier** : Ctrl+K va dans le chat, Échap revient à l'éditeur, flèche haut rappelle tes derniers messages.
- **Modèle et effort** : les deux listes sous le message. « Par défaut » reprend les réglages de Claude Code. L'effort moyen suffit pour presque tout et consomme nettement moins ; garde l'effort élevé pour les grosses créatures.
- **Tokens** : le chat affiche le temps et les tokens de chaque message. Laisse le curseur dessus pour le détail.

- **Style d'un modèle** : **Outils > Enregistrer comme style…** garde ses matières et son allure sous un nom. Choisis-le ensuite dans la liste sous le message, ou écris « dans le style de … », pour que les modèles suivants aillent avec.

### Tester en jeu

Clique sur la manette au-dessus du chat. 3D-Lab ouvre Minecraft tout seul dans un monde de test, avec ton modèle en main et devant toi, ou ta GUI ouverte. Tes mondes et tes profils ne sont pas touchés. Clique encore après un changement : le jeu se met à jour tout seul.

Pas besoin d'avoir Minecraft sur le PC. Si aucune version avec Fabric (26.1 ou plus récente) n'est là, 3D-Lab demande ton accord, puis télécharge la sienne au premier clic : la 26.3, avec Java et Fabric, depuis les serveurs de Mojang et de Fabric. Cela fait environ 250 Mo, une seule fois, et tu peux continuer à travailler pendant ce temps. Ce Minecraft n'a pas de son. Il est dans `%APPDATA%\3D-Lab\minecraft_portable` ; si tu supprimes ce dossier, il sera téléchargé à nouveau. Le jeu reste soumis aux [conditions de Minecraft](https://www.minecraft.net/eula).

Si un launcher (Modrinth, officiel, Prism) a déjà une version qui convient, 3D-Lab s'en sert sans rien télécharger. Clic droit sur la manette pour changer de version, ou pour envoyer ce modèle dans ton propre profil.

#### Le panneau dans le jeu

3D-Lab ajoute son petit mod à ce monde de test. Il joue les animations et garde un panneau à l'écran pour examiner le modèle. Le test commence avec la souris libre : clique sur le panneau, marche avec les touches, glisse dans le vide pour regarder autour. **Alt** rend la souris au jeu, puis la libère à nouveau. Le panneau se clique aussi quand l'inventaire, le menu Échap ou ta GUI est ouvert.

- **Animation** : change-la avec < et >, fais glisser la barre de temps, avance image par image, règle la vitesse.
- **Afficher** : la hitbox, les cubes, les pivots reliés entre eux, la taille réelle du modèle à cet instant, ou une règle avec le sol et la taille d'un joueur.
- **Hitbox** : 3D-Lab en propose une d'après le modèle ; règle sa largeur, sa hauteur et la hauteur des yeux avec − et + ou la molette (Maj : pas plus fin). Elle devient verte quand un joueur en survie pourrait frapper le modèle depuis ta place, et rouge quand tu frappes. **Copier pour un mod** met `.sized(…).eyeHeight(…)` dans le presse-papiers.
- **Os** : clique sur le modèle, avec ou sans la souris libre, pour choisir une partie. À gauche s'affichent son pivot, sa rotation et sa taille en direct, avec **Masquer** et **Voir seul**. L'œil dans la liste cache aussi une partie.
- **Modèle** : tourne-le, change sa taille, fais-le avancer pour voir si ses pieds glissent, amène-le devant toi, passe la nuit.

Tes réglages et tes hitbox sont gardés pour la prochaine fois. Au clavier :

| Touche | Effet |
| --- | --- |
| Alt | souris libre, ou retour au jeu |
| H | cacher ou montrer le panneau |
| J, B | hitbox, pivots |
| ← → | animation suivante ou précédente, ou pose de base |
| ↑ ↓ | vitesse, de ×0,1 à ×2 ; en pause, image par image |
| K, R | pause, reprendre au début |
| N | jour ou nuit |

Sans Fabric, ou avec une version plus ancienne, le modèle s'affiche sans bouger et le jeu se met à jour avec F3 + T. Les particules et les sons des animations ne sont pas joués, et les maillages (meshes) ne s'affichent pas : le jeu ne connaît que les cubes.

### Tooltips et GUI

- **Demander** : depuis un modèle ouvert, écris « fais-moi le tooltip assorti » ou « fais-moi une GUI de coffre, 3 rangées ». Claude ouvre un onglet Interface et reprend les couleurs et les matières du modèle. Tu peux aussi passer par **Outils > Créer un tooltip ou une GUI…**.
- **Aperçu en jeu** : le panneau de gauche montre l'image comme Minecraft l'affiche et suit chaque coup de pinceau. Change le texte ou le titre pour voir comment le cadre s'étire.
- **Retoucher** : peins sur l'image, ou entoure un endroit avec l'outil de sélection puis écris ta demande. Claude ne touche alors qu'à cette zone. Les repères montrent les cases, les coins du tooltip et la place du texte ; le bouton à côté de la taille les cache.
- **Exporter le pack** : écrit un pack de ressources et donne les commandes à coller dans le jeu.
	- Tooltip : Minecraft Java 1.21.2 ou plus récent, sans mod.
	- GUI de coffre 3 ou 6 rangées, ou d'entonnoir : sans mod aussi, à partir de 1.21.5. La commande donne un bloc qui s'ouvre avec ta GUI. Le mot « Inventaire » y reste gris foncé.
	- Autres GUI : c'est ton mod ou ton plugin qui les affiche. L'image est dans `textures/gui/container`, la place des cases dans `gui_layouts`.

Les conversations sont gardées dans `%APPDATA%\3D-Lab`, à part des fichiers `.bbmodel`. Ces fichiers restent lisibles par Blockbench.

Pendant que Claude travaille, 3D-Lab empêche la mise en veille automatique du PC.

## Développer

```
npm install
npm run dev             # lance l'app et la recompile à chaque changement
npm test                # tous les essais, sans appeler Claude
npm run test:hidden     # les mêmes, sans aucune fenêtre à l'écran
npm run build-windows   # refait l'exécutable dans dist-electron
```

Le mod de test est dans `mod`. L'app livre `assets/3d-lab-mod.jar`, à refaire après un changement (JDK 25, et au moins un Minecraft 26.1 ou plus récent avec Fabric dans Modrinth) :

```
node mod/build.mjs
```

Essais avec le vrai Claude (ils consomment ton abonnement) :

```
npm run build-electron
node tests/live/criteria.mjs edit essais
node tests/live/criteria.mjs creature essais
node tests/live/criteria.mjs base essais
node tests/live/criteria.mjs "make:bedrock:un petit robot" essais
```

Le code propre à 3D-Lab est dans `js/ai`, `electron/ai`, `css/ai.css`, `css/home.css`, `mod` et `tests`. Les lignes changées dans les fichiers d'origine portent un commentaire `3D-Lab` :

```
git grep -n "3D-Lab"
```
