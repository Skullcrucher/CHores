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

1. Trancher deux dossiers du conseil : trois options chacun, des effets parfois définitifs.
2. Accepter ou non des contrats à échéance (prime et 12 points, ou −20 points et −5 d'adhésion).
3. Lancer des chantiers, un par agent des travaux : captage, usine, conduite, réservoir, protection, agrandissement, fuites.
4. Piloter : prix de l'eau, emprunts, renouvellement du réseau, agents, régime des captages, priorité des communes.
5. Valider, puis choisir une riposte si l'aléa est une crise.

## Règles

Chaîne : captage (eau brute) → conduite d'eau brute → usine → conduite d'eau potable → communes. Une usine peut aussi se construire sur le captage.

| Ressource | Investissement | Débit au choix | Délai | Point faible |
|---|---|---|---|---|
| Nappe profonde | 350 k€ + 200 €/(m³/j) | 500 à 3 000 m³/j | 1 an | Nappe partagée, qui se vide |
| Nappe alluviale | 220 k€ + 125 €/(m³/j) | 500 à 3 000 | aucun | Crue |
| Eau de surface | 300 k€ + 200 €/(m³/j) | 1 000 à 10 000 | aucun | Été, sécheresse |
| Dessalement (eau potable) | 900 k€ + 2 200 €/(m³/j) | 1 000 à 9 000 | 2 ans | 3,6 kWh/m³ |
| Achat au voisin (eau potable) | 400 k€ + 200 €/(m³/j) | 500 à 3 500 au total | 1 an | 0,95 €/m³, réduit en sécheresse |

| Filière d'usine | Classes gagnées | Investissement | Exploitation |
|---|---|---|---|
| Désinfection | 0 | 50 k€ + 40 €/(m³/j) | 0,02 €/m³ |
| Filtration | 1 | 250 k€ + 400 €/(m³/j) | 0,10 €/m³ |
| Charbon actif | 2 | 400 k€ + 700 €/(m³/j) | 0,18 €/m³ |
| Membranes | 4 | 700 k€ + 1 100 €/(m³/j) | 0,34 €/m³ |

- **Agrandissements** : captages et usines s'agrandissent plus tard, avec 20 % de surcoût et une part fixe. Une usine peut changer de filière dans le même chantier.
- **Conduites** : DN125, 200, 300, 400, de 170 à 520 € par mètre posé, plus le relief, la rivière et les zones humides. Un tronçon = 2 km.
- **Qualité** : une lettre de A à E pour l'eau brute, la même échelle pour l'eau traitée et l'eau au robinet. L'usine reçoit la moyenne de ses captages et gagne les classes de sa filière. Il faut livrer du A ou du B. L'eau brute se dégrade, vite près des cultures.
- **Été** : quatre mois de pointe, moins d'eau en rivière.
- **Réservoirs** : un réservoir couvre trois fois son volume en besoin quotidien, pour les communes à 8 km de conduite au plus et 60 m plus hautes que lui au plus. Le besoin non couvert exige 35 % de débit en plus (heure de pointe). Pendant une panne, une rupture ou une crue, il tient 70 % du besoin couvert.
- **Nappes** : trois stocks partagés. Au-delà de la recharge le niveau baisse ; sous 60 % les forages perdent du débit.
- **Communes** : chacune a son adhésion et son prix toléré. Sous 12, elle quitte le syndicat trois ans.
- **Finances** : compte d'exploitation, emprunts sur 10 à 30 ans refusés au-delà de 12 ans de désendettement, aides de l'Agence de l'eau sous conditions.
- **Escalade** : besoins en hausse, rivière et recharge en baisse, trois règles nouvelles par saison, double crise finale.
- **Score annuel** : desserte 25 %, continuité 20 %, qualité 15 %, adhésion 15 %, milieu 15 %, finances 10 %. Total ramené à 1000, dernières années plus lourdes, plus ou moins les contrats.

Les prix sont des ordres de grandeur français simplifiés, à faire relire par un professionnel pour un usage pédagogique. Repères publics utilisés : prix moyen de 2,32 €/m³ et renouvellement d'environ 0,6 % par an ([SISPEA 2023](https://economie.eaufrance.fr/sites/default/files/2025-07/rapport_sispea_2023_vf.pdf)). Les coûts de travaux ne viennent pas d'une source unique.

## Code

- `engine.js` : toutes les règles, sans interface. Une partie = une graine + des décisions, rejouées à l'identique. Les réglages d'équilibre sont en tête de fichier.
- `store.js` : enregistrement (base partagée ou appareil), codes, calendrier.
- `app.js`, `style.css`, `index.html` : interface.
- Tests : `node --test` dans ce dossier.
