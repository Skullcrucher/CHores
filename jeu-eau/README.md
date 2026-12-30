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

Chaîne : captage (eau brute) → usine → réservoir (obligatoire) → communes, avec trois réseaux de conduites distincts : eau brute, eau traitée, distribution. Une usine peut aussi se construire sur le captage.

| Ressource | Investissement | Débit au choix | Délai | Point faible |
|---|---|---|---|---|
| Nappe profonde | 350 k€ + 200 €/(m³/j) | 500 à 3 000 m³/j | 1 an | Nappe partagée, qui se vide |
| Nappe alluviale | 220 k€ + 125 €/(m³/j) | 500 à 3 000 | aucun | Crue |
| Eau de surface | 300 k€ + 200 €/(m³/j) | 1 000 à 10 000 | aucun | Été, sécheresse |
| Dessalement (eau potable) | 900 k€ + 2 200 €/(m³/j) | 1 000 à 9 000 | 2 ans | 3,6 kWh/m³ |
| Achat au voisin (eau potable) | 400 k€ + 200 €/(m³/j) | 500 à 3 500 au total | 1 an | 0,95 €/m³, réduit en sécheresse |

Une usine combine une à cinq étapes, traversées dans cet ordre. Aucune ne retire les nitrates : il faut protéger le captage ou mélanger les eaux.

| Étape | Polluants retirés | Investissement | Exploitation |
|---|---|---|---|
| Chaux et floculation | turbidité 85 %, bactéries 70 %, pesticides 10 % | 90 k€ + 120 €/(m³/j) | 0,035 €/m³ |
| Filtre à sable | turbidité 85 %, bactéries 60 % | 90 k€ + 130 €/(m³/j) | 0,02 €/m³ |
| Ozone | bactéries 99,99 %, pesticides 50 % | 110 k€ + 150 €/(m³/j) | 0,045 €/m³ |
| Charbon actif | pesticides 85 %, PFAS 80 % | 150 k€ + 300 €/(m³/j) | 0,07 €/m³ |
| Ultraviolets | bactéries 99,99 %, si l'eau est à 1 NFU au plus (90 % sinon) | 40 k€ + 40 €/(m³/j) | 0,015 €/m³ |

- **Agrandissements** : captages et usines s'agrandissent plus tard, avec 20 % de surcoût et une part fixe. Une usine peut gagner des étapes de traitement dans le même chantier, jamais en perdre.
- **Conduites** : DN125, 200, 300, 400, de 170 à 520 € par mètre posé, plus le relief, la rivière et les zones humides. Un tronçon = 2 km. Toucher une conduite sur la carte, ou dans l'onglet Production, donne sa capacité, son débit et sa marge.
- **Qualité** : cinq polluants, comparés aux limites françaises au robinet : nitrates 50 mg/L, pesticides 0,5 µg/L, PFAS 0,1 µg/L, turbidité 1 NFU, bactéries 0. À l'écran, un visage par paramètre : vert sous la limite, orange au-dessus, rouge très au-dessus. Les chiffres se déplient. Chaque usine montre l'eau qui entre et l'eau qui sort. La lettre, de A à E, est celle du plus mauvais. A ou B = conforme. L'usine reçoit le mélange de ses captages.
- **Écologie des captages** : cultures, industrie et villes voisines font monter les polluants chaque année. Quatre actions, sans chantier : périmètre de protection, contrats agricoles, haies et zones humides, station d'alerte.
- **Été** : quatre mois de pointe, moins d'eau en rivière.
- **Réservoirs** : autonomie = volume / consommation des communes desservies, en heures. Une commune répartit sa consommation entre les réservoirs de son réseau, selon leur volume et leur distance. Sous 8 h, l'heure de pointe exige jusqu'à 35 % de débit en plus.
- **Coupures** : panne d'usine (22 h de référence), rupture de conduite (16 h), crue (36 h), coupure électrique (20 h), pollution accidentelle (30 h). La durée réelle dépend du niveau, de l'année et des agents d'exploitation. Une commune manque d'eau quand ses réservoirs sont vides. Sans électricité, seuls comptent ceux qui la dominent, à 60 m près.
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
