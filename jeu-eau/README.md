# Syndicat des eaux

Jeu de gestion par équipes, dans le navigateur. Une saison = 10 années de mandat, une par jour ouvré, 5 à 10 minutes par jour.
Toutes les équipes reçoivent le même territoire, le même budget et les mêmes aléas.

## Jouer

Ouvrir `index.html` : aucune installation, aucune compilation. L'entraînement contre quatre robots démarre tout de suite.

Pour une saison, onglet **Saison** :

- **Partie partagée** : si la page est publiée comme artifact Claude avec sa base de données, équipes, propositions et classement sont communs et en direct.
- **Codes d'équipe** : partout ailleurs (GitHub Pages, fichier local). L'organisateur envoie le code de saison, chaque équipe crée son syndicat, joue, puis renvoie son code. L'import recalcule la partie : un score ne peut pas être inscrit à la main.

Pas de mot de passe par équipe : le jeu repose sur la confiance entre participants.

## Une journée type

1. Lire le bulletin : deux aléas possibles, un seul frappera, avec la part d'habitants qui garderait l'eau.
2. Lancer jusqu'à 3 chantiers : captage, conduite (jusqu'à 3 tracés au choix), réservoir, protection, chasse aux fuites.
3. Régler le tarif et l'ordre de priorité des communes.
4. Proposer à l'équipe ou valider. Bilan, puis classement.

## Règles

| Choix | Ce qu'il coûte | Ce qu'il apporte | Son point faible |
|---|---|---|---|
| Nappe profonde | 7 M€ | 16 volumes, eau très propre | S'épuise si pompée à plus de 85 % |
| Nappe alluviale | 6 M€ | 17 volumes, exploitation peu chère | Crue ; captages à espacer |
| Eau de surface | 9 M€ | 26 volumes | Sécheresse ; qualité en baisse vers l'aval |
| Dessalement | 15 M€ | 28 volumes, insensible à la météo | Énergie, milieu naturel |

- Conduite : 0,7 M€ par tronçon + 0,55 M€ par niveau de dénivelé, supplément en rivière, marais ou montagne.
- Qualité A à E : fixe le coût de traitement par volume. Protéger un captage (3 M€) gagne un cran.
- Réservoir (4 M€) : 7 volumes en crise s'il est au moins aussi haut que les communes desservies, 4 sinon.
- Score : desserte 30 %, continuité 30 %, coût de l'eau 20 %, milieu naturel 20 %. Les dernières années pèsent davantage. Total sur 1000.

Montants et volumes sont des unités de jeu, pas des références techniques.

## Code

- `engine.js` : toutes les règles, sans interface. Une partie = une graine + des décisions, rejouées à l'identique. Les réglages d'équilibre sont en tête de fichier.
- `store.js` : enregistrement (base partagée ou appareil), codes, calendrier.
- `app.js`, `style.css`, `index.html` : interface.
- Tests : `node --test` dans ce dossier.
