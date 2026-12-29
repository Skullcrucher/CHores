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

1. Trancher le dossier du conseil : trois options, des effets parfois définitifs.
2. Accepter ou non des contrats à échéance (15 points et une prime, ou −25 points et de la confiance perdue).
3. Lancer jusqu'à 4 chantiers : captage, conduite, réservoir, protection, fuites. Emprunt possible.
4. Régler tarif, entretien, régime des captages et ordre de priorité des communes.
5. Valider, puis choisir une riposte si l'aléa est une crise.

## Règles

| Captage | Coût | Volume | Délai | Point faible |
|---|---|---|---|---|
| Nappe profonde | 10 M€ | 14 | 1 an | S'épuise si pompée à plus de 80 % |
| Nappe alluviale | 7 M€ | 15 | aucun | Crue ; captages à espacer |
| Eau de surface | 11 M€ | 26 | 1 an | Sécheresse, débit en baisse chaque année |
| Dessalement | 19 M€ | 30 | 2 ans | Énergie, milieu naturel |

- Conduites : débit maximal de 14, 30 ou 60. Prix par tronçon : 0,7 M€ + 0,55 M€ par niveau de dénivelé, multiplié par 1, 1,45 ou 2,1. Supplément en rivière, marais ou montagne.
- Qualité A à E : fixe le coût de traitement. Protéger un captage gagne un cran.
- Confiance : sous 30, aides divisées par deux ; sous 15, un seul chantier par an.
- Escalade : besoins en hausse, rivière en baisse, deux règles nouvelles par saison, double crise la dernière année.
- Score annuel : desserte 25 %, continuité 25 %, confiance 20 %, coût 15 %, milieu 15 %. Les dernières années pèsent davantage. Total ramené à 1000, plus ou moins les contrats, moins 1,5 point par M€ de dette finale.
- Trois difficultés : Apprenti, Confirmé, Expert.

Montants et volumes sont des unités de jeu, pas des références techniques.

## Code

- `engine.js` : toutes les règles, sans interface. Une partie = une graine + des décisions, rejouées à l'identique. Les réglages d'équilibre sont en tête de fichier.
- `store.js` : enregistrement (base partagée ou appareil), codes, calendrier.
- `app.js`, `style.css`, `index.html` : interface.
- Tests : `node --test` dans ce dossier.
