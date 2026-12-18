<p align="center">
  <img src="docs/logo.png" width="128" alt="Logo CueDeck">
</p>

<h1 align="center">CueDeck</h1>

<p align="center">
  <strong>La régie son, image et vidéo qui tient sur un seul bouton : GO.</strong><br>
  Pour les cérémonies, remises de prix, conférences, spectacles et présentations.
</p>

<p align="center">
  <a href="https://github.com/te2dyn/CueDeck/releases/latest"><img src="https://img.shields.io/github/v/release/te2dyn/CueDeck?label=version&color=3ddc84" alt="Dernière version"></a>
  <img src="https://img.shields.io/badge/macOS-Intel%20%26%20Apple%20Silicon-111317" alt="macOS">
  <img src="https://img.shields.io/badge/Windows-10%20%2F%2011-111317" alt="Windows">
  <img src="https://img.shields.io/badge/langue-fran%C3%A7ais-111317" alt="En français">
</p>

<p align="center">
  <a href="https://github.com/te2dyn/CueDeck/releases/latest"><strong>⬇ Télécharger CueDeck</strong></a>
</p>

---

<p align="center">
  <img src="docs/show.png" alt="CueDeck en mode Show : la liste des cues, l'aperçu de la sortie et les cues en cours">
</p>

## Le principe

Vous préparez à l'avance la conduite de votre événement sous forme de **liste de cues** : une musique, une image, un texte à l'écran, un fondu… Le jour J, il suffit d'appuyer sur **GO** (la barre d'espace) pour passer à l'étape suivante. CueDeck enchaîne, fait les fondus et affiche le bon visuel sur le vidéoprojecteur pendant que vous gardez les yeux sur la scène.

## Ce que CueDeck sait faire

|  |  |
|---|---|
| ♪ **Audio** | MP3, WAV, AAC, FLAC… avec volume, points d'entrée et de sortie, boucle, fondus d'entrée et de sortie. |
| ▶ **Vidéo et images** | Affichées en plein écran sur le 2ᵉ écran ou le vidéoprojecteur, avec fondus enchaînés. |
| **T Texte** | Titres, noms des lauréats ou sous-titres incrustés à l'écran, sans passer par PowerPoint. |
| ◢ **Fondus et stops** | Baisser une musique en douceur, couper un média précis ou passer à l'écran noir. |
| ⤓ **Enchaînements** | Une cue peut en lancer une autre en même temps ou à la fin de la précédente : un seul GO pour toute une séquence. |
| ⌨ **Médias prioritaires** | Applaudissements, jingle, musique d'attente… sur une touche du clavier, à tout moment, sans perturber la conduite. |
| 🖥 **Aperçu de la sortie** | Ce que voit le public s'affiche en miniature dans la régie. |
| ✎ **Mémos** | Des notes pour soi (« attendre le signal du régisseur ») directement dans la conduite. |
| 🛑 **Sécurité** | « Tout arrêter » coupe tout en fondu (deux fois de suite : coupure immédiate). Des alertes s'affichent si un fichier manque, si les écrans sont en recopie vidéo ou si la sortie audio est débranchée. |
| ⬆ **Mises à jour** | CueDeck se met à jour tout seul, sans jamais afficher de fenêtre pendant un show. |

## Deux modes

**Création** pour préparer : glissez-déposez vos fichiers dans la liste, réglez chaque cue dans le panneau de droite et testez-la.

<p align="center">
  <img src="docs/creation.png" alt="CueDeck en mode Création">
</p>

**Show** pour le direct : l'interface se verrouille et met en avant le bouton GO, la prochaine cue, vos notes et le temps restant de chaque média.

Pendant ce temps, le public ne voit que l'essentiel :

<p align="center">
  <img src="docs/sortie.jpg" width="720" alt="Ce que voit le public sur le vidéoprojecteur">
</p>

## Installer

Téléchargez la dernière version dans les **[Releases](https://github.com/te2dyn/CueDeck/releases/latest)** :

- **Mac avec puce Apple (M1, M2, M3…)** : `CueDeck-x.y.z-mac-arm64.dmg`
- **Mac Intel** : `CueDeck-x.y.z-mac-x64.dmg`
- **Windows** : `CueDeck-x.y.z-win-x64.exe`

Sur Mac, ouvrez le fichier `.dmg` puis glissez CueDeck dans le dossier Applications.

> **Premier lancement :** CueDeck n'est pas encore signé par Apple ni par Microsoft, il faut donc l'autoriser une fois.
> - **Mac** : faites un **clic droit sur l'app › Ouvrir**. Si macOS indique que l'app est « endommagée », lancez dans le Terminal : `xattr -cr /Applications/CueDeck.app`
> - **Windows** : au message « Windows a protégé votre ordinateur », cliquez sur **Informations complémentaires › Exécuter quand même**.

Ensuite, CueDeck vérifie à chaque démarrage s'il existe une nouvelle version et affiche un discret bouton « ⬆ Mise à jour disponible » en bas de la fenêtre. Pour vérifier à la main, utilisez le menu **Aide › Rechercher les mises à jour…**

## Raccourcis clavier

| Touche | Action |
|---|---|
| **Espace** | GO : lance la cue suivante |
| **Échap** | Tout arrêter en fondu (deux fois de suite : coupure immédiate) |
| **↑ / ↓** | Déplacer le curseur dans la conduite |
| **B** | Écran noir |
| **⌘/Ctrl + E** | Passer du mode Création au mode Show |
| **⌘/Ctrl + S** | Enregistrer le projet |
| **⌘/Ctrl + Z** | Annuler |
| **Touche choisie** | Lancer ou arrêter un média prioritaire |

## Bon à savoir

- **Écran de sortie** : CueDeck s'affiche en plein écran sur le 2ᵉ écran s'il y en a un, sinon dans une fenêtre. Le choix se fait dans la barre du bas.
- **Projets portables** : un fichier `.cuedeck` retient l'emplacement des médias par rapport au projet. Vous pouvez copier le dossier (projet et médias) sur une clé USB et le rouvrir sur une autre machine.
- **Formats pris en charge** : audio MP3, WAV, M4A/AAC, FLAC, OGG, Opus · vidéo MP4 (H.264), WebM, MOV (H.264) · images JPG, PNG, GIF, WebP, SVG.
  Les fichiers AIFF et les vidéos ProRes ou HEVC ne sont pas lus : convertissez-les d'abord en WAV ou en MP4 (H.264).

---

<details>
<summary><strong>Pour les développeurs</strong></summary>

### Lancer depuis le code

Il faut [Node.js](https://nodejs.org) (version LTS).

```bash
cd CueDeck
npm install      # une seule fois
npm start
```

### Créer un installeur

```bash
npm run dist:mac   # .dmg (à lancer sur un Mac)
npm run dist:win   # installeur .exe (de préférence sur Windows)
```

### Publier une nouvelle version

1. Augmenter `version` dans `package.json` (ex. `0.4.0`).
2. Enregistrer (commit), créer l'étiquette correspondante et l'envoyer :
   ```bash
   git tag v0.4.0
   git push && git push --tags
   ```
3. GitHub Actions construit les versions Mac et Windows et publie la Release (≈ 10 min). Les CueDeck déjà installés la proposeront ensuite.

### Structure

```
main.js              processus principal : fenêtres, menus, écrans, fichiers
preload.js           pont sécurisé vers les pages
updater.js           mises à jour via les Releases GitHub
src/control/         interface de régie et moteur de cues
src/output/          fenêtre de sortie (couches vidéo, image et texte)
build/icon.svg       logo (source) ; build/icon.png sert à générer les icônes Mac et Windows
docs/                images de cette page
```

</details>
