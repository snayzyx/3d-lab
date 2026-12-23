# À faire

Ce qui reste à corriger ou à décider dans 3D-Lab. Rien ici n'empêche de s'en servir.

## Sécurité

Les failles trouvées pendant la revue sont corrigées (voir `tests/app/security.test.mjs`). Ces points rendraient l'app plus solide encore :

- [ ] Limiter ce que la page peut charger et exécuter, avec une `Content-Security-Policy` dans `index.html`. Les plugins en dépendent : à essayer avec eux.
- [ ] Demander avant d'écrire une texture, une animation ou une collection hors du dossier du projet. Leur chemin vient du fichier ouvert (`texture.path`, `animation.path`, `export_path`).
- [ ] Ne plus reprendre l'historique d'annulation d'un `.bbmodel` reçu (`model.history` dans `js/formats/bbmodel.js`) : annuler peut alors changer des réglages de l'app (`js/undo.js`).
- [ ] Passer de Vue 2, qui n'est plus mis à jour, à Vue 3. C'est un gros chantier : toute l'interface l'utilise.

## Bugs venus de Blockbench

- [ ] `atWrapped` rend toujours le dernier élément de la liste (`js/util/array_util.js`).
- [ ] Les réglages proposés juste après la création d'une spline lisent `shape` au lieu de `result.shape` (`js/modeling/spline_editing.js`).
- [ ] « Fusionner les splines » ne fait rien (`merge_splines`, même fichier).
- [ ] Les meshes et les splines ne suivent pas toujours le changement de vue : `change_view_mode` est envoyé au lieu d'être écouté (fin de `mesh.js` et de `spline_mesh.js`, dans `js/outliner/types`).

## Textes

- [ ] Traduire « Generate Bounding Boxes » et les options qui vont avec (`js/modeling/generate_bounding_box.ts`).
- [ ] Le déplacement s'appelle « Traduction » dans l'onglet Affichage (`display.translation` dans `lang/fr.json`).

## À décider

- [ ] Garder ou non l'interface mobile (réglage « Mode d'interface »). Elle vient de Blockbench et n'a jamais été essayée avec le chat.
- [ ] Garder ou non les sessions d'édition à plusieurs (`js/edit_sessions.js`).

D'autres notes, écrites par les auteurs de Blockbench, sont dans le code : cherche `TODO` dans `js`.
