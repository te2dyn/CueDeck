# CueDeck — prototype

Logiciel de régie pour présentations et cérémonies : une liste de cues (audio, vidéo, image, texte, fondu, stop, noir, mémo) avec un mode **Création** et un mode **Show**. Fonctionne sur macOS et Windows (Electron).

## Installer

Télécharger la dernière version dans les [Releases](https://github.com/te2dyn/CueDeck/releases/latest) :

- **Mac** : `CueDeck-x.y.z-mac-arm64.dmg` (puce Apple M1/M2/M3…) ou `-mac-x64.dmg` (Mac Intel), puis glisser CueDeck dans Applications.
  L'app n'est pas signée par Apple : au premier lancement, faire **clic droit › Ouvrir**. Si macOS indique que l'app est « endommagée », lancer dans le Terminal : `xattr -cr /Applications/CueDeck.app`.
- **Windows** : `CueDeck-x.y.z-win-x64.exe`. Au message « Windows a protégé votre ordinateur », cliquer sur **Informations complémentaires › Exécuter quand même**.

## Mises à jour

CueDeck vérifie au démarrage s'il existe une version plus récente : un bouton « ⬆ Mise à jour disponible » apparaît alors en bas de l'écran (aucune fenêtre ne surgit pendant un show). Menu **Aide › Rechercher les mises à jour…** pour vérifier à la main. L'installation ferme CueDeck, remplace l'application puis la relance.

### Publier une nouvelle version

1. Augmenter `version` dans `package.json` (ex. `0.3.0`).
2. Enregistrer (commit) puis créer l'étiquette correspondante et l'envoyer :
   ```bash
   git tag v0.3.0
   git push && git push --tags
   ```
3. GitHub Actions construit les versions Mac et Windows et publie la Release (≈ 10 min). Les logiciels installés la proposeront ensuite.

## Développer

1. Installer Node.js (version LTS) : https://nodejs.org
2. Dans un terminal :
   ```bash
   cd CueDeck
   npm install      # une seule fois
   npm start
   ```

## Créer un installable

```bash
npm run dist:mac   # .dmg (à lancer sur un Mac)
npm run dist:win   # installeur .exe (de préférence à lancer sur Windows)
```

## Utilisation

- **Glisser-déposer** des fichiers dans la liste pour créer des cues, ou utiliser les boutons « Ajouter ».
- **Espace** = GO · **Échap** = tout arrêter en fondu (deux fois = coupure sèche) · **↑ / ↓** = déplacer le curseur · **B** = écran noir
- **⌘/Ctrl + E** bascule Création / Show · **⌘/Ctrl + S** enregistre · **⌘/Ctrl + Z** annule
- **Enchaînement** : « Lancer la suivante aussitôt » (cues simultanées) ou « à la fin » (séquence).
- La **fenêtre de sortie** s'ouvre en plein écran sur le 2ᵉ écran s'il existe, sinon dans une fenêtre. Choix dans la barre du bas.
- Les projets (`.cuedeck`) enregistrent les chemins absolus **et** relatifs des médias : on peut déplacer le dossier projet + médias sur une autre machine.

## Structure

```
main.js              processus principal : fenêtres, menus, écrans, fichiers
preload.js           pont sécurisé vers les pages
src/control/         interface de régie + moteur de cues
src/output/          fenêtre de sortie (couches vidéo / image / texte)
```

## Formats

Audio : mp3, wav, m4a/aac, flac, ogg, opus · Vidéo : mp4 (H.264), webm, mov (H.264) · Image : jpg, png, gif, webp, svg.
Limites connues : AIFF et vidéos ProRes/HEVC ne sont pas lus par le moteur Chromium.
