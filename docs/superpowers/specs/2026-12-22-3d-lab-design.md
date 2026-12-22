# 3D-Lab : un éditeur 3D piloté par conversation

Date : 22 décembre 2026
Statut : relu par un relecteur indépendant, en attente d'approbation

Les choix marqués **[choix proposé]** n'ont pas été demandés explicitement. Ils peuvent être changés.

## 1. Intention

Créer un éditeur de modèles 3D personnel, comme Blockbench, où l'on demande à Claude de créer, modifier, texturer et animer des modèles dans un chat intégré. On sélectionne une partie du modèle et on dit ce qu'on veut en faire.

Usage principal : des modèles pour Minecraft. Usage personnel pour l'instant.

## 2. Ce qu'on veut, ce qu'on ne veut pas

**Objectifs**

- Décrire un modèle et le voir se construire dans la vue 3D.
- Sélectionner des éléments et demander de les refaire ou de les modifier, sans que le reste bouge.
- Demander des textures et des animations de la même façon.
- Garder tous les outils manuels de Blockbench : modélisation, peinture, animation, exports.

**Hors périmètre pour l'instant**

- Distribution à d'autres personnes, comptes, paiement.
- Connexion par clé API. L'emplacement est prévu (section 7), mais elle n'est pas construite.
- Versions Mac, Linux et web.
- Génération par une IA 3D externe (maillages réalistes).

**Ce qui en ferait un échec, même si ça marche**

- Claude modifie des éléments non sélectionnés.
- Une action de Claude ne peut pas être annulée proprement.
- Le modèle est un tas de cubes sans noms ni groupes, impossible à reprendre à la main.
- L'app abîme ou remplace le Blockbench déjà installé.

## 3. Approches étudiées

| Approche | Avantage | Inconvénient |
|---|---|---|
| **A. Version dérivée de Blockbench (retenue)** | Une app à soi, avec peinture, animation et exports dès le départ | Environ 137 000 lignes de code existant. Licence GPL-3.0 à respecter en cas de distribution |
| B. Plugin pour Blockbench | Plus rapide, aucune app à maintenir | Ce n'est pas une app à soi, et l'interface reste celle de Blockbench |
| C. Repartir de zéro | Liberté totale | Peinture, animation, UV et exports à refaire |

L'approche A a été choisie parce que l'objectif est d'avoir son propre éditeur, avec animation et peinture.

## 4. Étapes

Chaque étape donne une app utilisable, et a son propre plan de construction.

1. **Chat, sélection et modèles** : détaillé dans ce document.
2. **Textures** : Claude peint en pixel art, par élément, par face ou par zone sélectionnée.
3. **Animations** : Claude crée et retouche des animations, avec sélection d'images clés.
4. **Interface propre à 3D-Lab** : apparence, disposition et écran d'accueil.

Les étapes 2 à 4 feront chacune l'objet d'une courte conception. Le plan qui suit ce document porte uniquement sur l'étape 1.

## 5. Étape 1 : ce que l'utilisateur voit

```
┌──────────┬──────────────────────┬──────────────────┐
│ Éléments │                      │ Chat             │
│ ▾ épée   │       Vue 3D         │ > une épée       │
│   lame ◄─┼── sélection en ───►  │   de glace       │
│   garde  │      surbrillance    │ ✓ 14 cubes créés │
│   manche │                      │ [lame] ×         │
│          │                      │ > plus large     │
│          │                      │ [Refaire] [Stop] │
└──────────┴──────────────────────┴──────────────────┘
```

### Créer

- Le chat est un panneau à droite, visible aussi quand aucun projet n'est ouvert.
- Si aucun projet n'est ouvert, un petit choix de format accompagne le premier message (bloc ou objet Java, entité pour mod, Bedrock, libre). Pour un bloc ou objet Java, il demande aussi la version de Minecraft, car les rotations autorisées en dépendent. Le dernier choix est retenu ; au départ, c'est la version la plus récente. Le projet est créé avant l'envoi à Claude. **[choix proposé]**
- Le modèle apparaît au fur et à mesure, avec des groupes et des noms clairs, dans la langue de la demande. Les formats entité pour mod et Bedrock refusent les accents et les espaces dans les noms de groupes : « épée longue » y devient « epee_longue ».
- Chaque partie reçoit une couleur unie, enregistrée dans une vraie texture. Elle est donc visible dans le jeu après export. Le dessin en pixel art vient à l'étape 2. **[choix proposé]**
- On peut coller ou déposer une image de référence dans le chat. **[choix proposé]**

### Cibler

- La sélection en cours s'affiche au-dessus de la zone de texte, sous forme d'étiquettes. Une croix les retire du message sans changer la sélection dans l'éditeur.
- À l'étape 1, on peut cibler des cubes, des groupes et des faces.
- Un clic dans la vue 3D cible le cube entier. Pour viser une face, on active le bouton « Cibler la face » du chat, puis on clique dessus. Blockbench retient une face à chaque clic, donc l'app ne doit pas s'y fier pour deviner l'intention. **[choix proposé]**
- **Règle stricte :** si une sélection est jointe, Claude ne peut modifier ou supprimer que ces éléments et ce qu'ils contiennent. Il peut ajouter des éléments à côté, dans le même groupe parent. Toute autre modification est refusée par l'app elle-même, pas seulement déconseillée à Claude.
- Si seules des faces sont ciblées, Claude ne peut changer que leur couleur et leur UV, pas la forme du cube. Pour un cube dont les six faces partagent un même dépliage (« box UV », toujours le cas pour les entités de mod), seule la couleur est modifiable.
- Sans sélection, la demande porte sur tout le projet.
- La sélection retenue est celle du moment de l'envoi.

### Refaire

- Le bouton « Refaire » demande une nouvelle version de la sélection, en gardant sa place et ses proportions dans l'ensemble. Il est inactif sans sélection.
- Comparer plusieurs variantes côte à côte est reporté après l'étape 1. **[choix proposé]**

### Pendant que Claude travaille

- L'édition manuelle est bloquée. La caméra reste libre. Cela évite de mélanger deux modifications dans l'historique. **[choix proposé]**
- Le chat montre l'action en cours en langage simple (« Je crée la garde »).
- « Stop » interrompt Claude. Ce qui est déjà fait reste en place et s'annule d'un seul Ctrl+Z.

### Annuler

- Un message envoyé à Claude correspond à une seule entrée dans l'historique, quel que soit le nombre de modifications.
- Au message suivant, Claude lit l'état réel du projet. Il tient donc compte des annulations et des retouches faites à la main.

### Conversations

- Chaque projet a sa conversation, retrouvée à la réouverture du fichier. Elle est enregistrée à part, pas dans le `.bbmodel`. **[choix proposé]**
- Un bouton permet de repartir d'une conversation vide.

## 6. Étape 1 : ce que Claude peut faire

Claude n'a accès **qu'aux** outils suivants. Il n'a ni terminal, ni fichiers, ni web, ni les autres connecteurs configurés dans Claude Code.

| Outil | Rôle |
|---|---|
| Lire le projet | Format, limites du format, arborescence, dimensions, éléments ciblés |
| Lire des éléments | Détail complet de certains cubes ou groupes |
| Créer | Plusieurs groupes et cubes en un appel, avec noms, positions, pivots, rotations |
| Modifier | Plusieurs éléments en un appel |
| Supprimer | Éléments ou groupes |
| Dupliquer, en miroir ou non | Utile pour les parties symétriques |
| Colorer | Couleur unie par élément ou par face, dans une vraie texture |
| Regarder | Images du modèle sous un ou plusieurs angles |

Règles de comportement :

- Un appel est appliqué entièrement ou pas du tout. En cas d'erreur, Claude reçoit une explication qui lui permet de se corriger.
- Les limites du format (taille, rotations, noms) viennent du format Blockbench actif et de la version de Minecraft du projet. Elles ne sont pas recopiées dans les consignes de Claude.
- Pour un bloc ou objet Java, la rotation d'un groupe est refusée, car elle serait perdue à l'export. Claude tourne les cubes eux-mêmes.
- Colorer est refusé si les pixels visés servent aussi à un élément non ciblé. Chaque élément créé par Claude reçoit donc sa propre zone de texture.
- Claude ne recolore un élément qui a déjà une texture que si on le lui demande. Le Ctrl+Z rétablit la texture d'origine.
- Après une création ou une grosse modification, Claude regarde le résultat et se corrige, deux fois au maximum par message. **[choix proposé]**

## 7. Comment les morceaux s'assemblent

```
Panneau de chat ──► Connexion à Claude ──► Claude Code (déjà installé)
      ▲                                          │
      │                                          ▼
Projet Blockbench ◄── Outils 3D ◄── Serveur d'outils local
```

- **Panneau de chat** : affichage, étiquettes de sélection, images jointes. Il utilise le système de panneaux de Blockbench.
- **Connexion à Claude** : démarre, envoie, arrête, reprend une conversation, et transmet les événements. C'est la seule partie qui connaît Claude Code. Une connexion par clé API pourra la remplacer sans toucher au reste.
- **Serveur d'outils local** : expose les outils de la section 6 à Claude Code (protocole MCP). Il écoute uniquement sur `127.0.0.1`, avec un port libre et un jeton secret renouvelés à chaque lancement.
- **Outils 3D** : seule partie autorisée à modifier le projet. Elle vérifie la cible, applique les changements et gère l'historique avec le système d'annulation existant. Elle neutralise la modélisation en miroir de Blockbench pendant ses modifications, sinon la partie symétrique changerait aussi, même hors sélection.

Claude Code est lancé comme un programme séparé, en mode non interactif avec échange JSON continu, sans ses outils intégrés et avec le seul serveur d'outils de l'app. La connexion au compte reste celle de Claude Code : 3D-Lab ne lit et n'enregistre aucun identifiant.

Le modèle et le niveau d'effort utilisés par défaut sont ceux de Claude Code. Un réglage dans le panneau permet d'en changer. **[choix proposé]**

## 8. Contraintes

- **Base :** Blockbench 5.2.4 (étiquette `v5.2.4` du dépôt officiel), avec son historique Git, pour pouvoir intégrer les versions suivantes.
- **Isolement du code :** le code de l'IA vit dans des dossiers à part. Les modifications des fichiers d'origine restent rares et repérables.
- **Cohabitation :** nom, identifiant d'application et dossier de données propres à 3D-Lab. L'app ne prend pas l'ouverture des fichiers `.bbmodel` et `.json` à Blockbench.
- **Mises à jour :** la mise à jour automatique de Blockbench est retirée. Sinon elle remplacerait 3D-Lab par le Blockbench officiel.
- **Licence :** GPL-3.0 conservée, avec les mentions d'auteur d'origine. En cas de distribution, le code devra être publié sous la même licence.
- **Marques :** nom et logo distincts de Blockbench. « Claude Code » ne figure pas dans le nom ni dans le logo.
- **Compte Claude :** l'usage de l'abonnement vaut pour un usage personnel. Une distribution imposera une clé API ou un fournisseur cloud pris en charge ([règles d'Anthropic](https://code.claude.com/docs/en/legal-and-compliance)).
- **Compatibilité :** les fichiers `.bbmodel` restent lisibles par le Blockbench officiel.
- **Système :** Windows 11. L'interface est en français, avec les traductions existantes de Blockbench.

## 9. Quand ça se passe mal

| Situation | Ce que voit l'utilisateur |
|---|---|
| Claude Code absent ou non connecté | Un message dans le chat avec la marche à suivre. L'éditeur reste utilisable à la main |
| Limite de l'abonnement atteinte | Le message de Claude Code, tel quel, avec l'heure de reprise si elle est fournie |
| Claude Code s'arrête en plein travail | Les changements déjà faits forment une entrée annulable, et un bouton permet de réessayer |
| Outil refusé (hors sélection, hors limites) | Claude se corrige seul. S'il n'y arrive pas, il l'explique |
| Projet fermé ou changé d'onglet pendant le travail | Fermer demande confirmation et arrête Claude. Changer d'onglet est bloqué jusqu'à la fin ou à l'arrêt |

Une seule demande à la fois dans toute l'app à l'étape 1.

## 10. Critères de réussite de l'étape 1

1. « Fais-moi une épée de glace » dans un projet Java produit un modèle nommé, groupé, coloré, dans les limites du format, et exportable.
2. Avec la lame sélectionnée d'un simple clic, « plus large » ne modifie que la lame, même si la modélisation en miroir est activée. Une comparaison du projet avant et après le confirme.
3. Un seul Ctrl+Z ramène le projet à l'état exact d'avant le message.
4. « Stop » interrompt en moins de deux secondes et laisse un projet valide.
5. Après une retouche manuelle, Claude part du modèle retouché.
6. Un `.bbmodel` enregistré par 3D-Lab s'ouvre dans le Blockbench 5.2.4 officiel.
7. Le Blockbench déjà installé garde ses réglages, ses plugins et ses associations de fichiers.

Les outils 3D, le contrôle de la sélection et l'annulation sont couverts par des tests automatiques, sans appeler Claude. Ils passent sur les quatre formats proposés et sur les quatre plages de versions Java de Blockbench (1.9 à 1.21.5, 1.21.6 à 1.21.10, 1.21.11 à 26.2, 26.3 et plus). Les critères 1, 2, 4 et 5 sont aussi vérifiés avec le vrai Claude, sur une petite liste de demandes types.

## 11. Risques à lever en premier

1. **Dialogue continu avec Claude Code**, avec ses seuls outils 3D, des images dans les deux sens et un arrêt propre. Les options nécessaires existent dans la version 2.1.355 installée, mais l'ensemble n'a pas encore été essayé.
2. **Une seule entrée d'historique pour plusieurs modifications.** Le système d'annulation ne suit qu'une modification ouverte à la fois, d'où le blocage de l'édition manuelle.
3. **Qualité des modèles.** Claude place bien des formes simples, mais les proportions et les silhouettes demanderont des essais sur les consignes et les outils.

## 12. Laissé au constructeur

Noms et format exact des outils, organisation des fichiers, bibliothèques, cadre de test, textes des messages, format d'enregistrement des conversations, rédaction des consignes données à Claude.
