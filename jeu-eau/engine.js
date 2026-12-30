/* Moteur du jeu : règles pures, sans interface ni horloge.
   Une partie = une graine + la liste des décisions de l'équipe.
   Tout le reste (réseau, budget, scores) se recalcule, à l'identique partout. */
(() => {
  'use strict';

  // ---------- Territoire (identique pour toutes les équipes) ----------
  // M mer · C côte · P plaine · G grandes cultures · A alluvions · R rivière · L lac
  // W zone humide · F forêt/colline · K plateau calcaire · N montagne
  const COLS = 13, ROWS = 9;
  const TERRAIN = [
    'MMCFKKKFFNNNN',
    'MCPKKKFFNNLNN',
    'MCPPKKGFFRRNN',
    'MMCPGGGARAFFN',
    'MMCWPGAARAFFN',
    'MCWAAARRAPPFF',
    'MMRRRRRAPGGFF',
    'MMCAAAAPGGFKK',
    'MMCCPPGGFFKKK'].join('');
  const ALT = [
    '0002333345555',
    '0012333344355',
    '0011222332345',
    '0001122222345',
    '0000111111334',
    '0001111112233',
    '0000011122234',
    '0001111222333',
    '0000111233343'].join('').split('').map(Number);
  const id = (r, c) => r * COLS + c;
  const rc = i => [Math.floor(i / COLS), i % COLS];

  // need : besoin moyen en m³/jour. ete : multiplicateur estival. max : prix de l'eau toléré, en €/m³.
  const TOWNS = [
    { id: 'montrive', at: id(5, 9), name: 'Montrive', kind: 'Ville-centre', pop: 18000, need: 3400, ete: 1.05, max: 2.7 },
    { id: 'sablon', at: id(7, 2), name: 'Port-Sablon', kind: 'Station balnéaire', pop: 7000, need: 1500, ete: 2.1, max: 3.0 },
    { id: 'valforge', at: id(3, 3), name: 'Valforge', kind: 'Pôle industriel', pop: 3000, need: 2200, ete: .95, max: 2.35 },
    { id: 'marais', at: id(4, 4), name: 'Marais-le-Vieux', kind: 'Bourg', pop: 5200, need: 950, ete: 1.15, max: 2.5 },
    { id: 'essarts', at: id(7, 7), name: 'Les Essarts', kind: 'Bourg agricole', pop: 5600, need: 1050, ete: 1.3, max: 2.4 },
    { id: 'aubrac', at: id(0, 3), name: 'Saint-Aubin', kind: 'Village de plateau', pop: 2600, need: 450, ete: 1.2, max: 2.6 },
    { id: 'roche', at: id(8, 9), name: 'Rochebrune', kind: 'Village de colline', pop: 3400, need: 620, ete: 1.15, max: 2.55 },
    { id: 'hautcombe', at: id(2, 8), name: 'Hautcombe', kind: 'Hameau de montagne', pop: 900, need: 170, ete: 1.5, max: 2.8 }
  ];
  const townAt = Object.fromEntries(TOWNS.map(t => [t.at, t]));

  // ---------- Prix. Montants en milliers d'euros (k€) sauf mention contraire. Tout se règle ici. ----------
  const KM = 2;                       // longueur d'un tronçon entre deux cases
  // Captages (raw) : eau brute, à traiter en usine. Dessalement et achat livrent une eau déjà potable.
  // Prix : base + per × débit choisi (k€ par m³/jour). fix, fixPer : charges fixes par an, même logique. kwh, buy : par m³.
  const TYPES = {
    nappe: { name: 'Forage en nappe profonde', short: 'Forage profond', raw: true, base: 350, per: .2, min: 500, max: 3000, def: 1500, fix: 10, fixPer: .006, kwh: .55, buy: 0, delay: 1, on: 'KG' },
    alluviale: { name: 'Champ captant alluvial', short: 'Captage alluvial', raw: true, base: 220, per: .125, min: 500, max: 3000, def: 1500, fix: 8, fixPer: .005, kwh: .30, buy: 0, delay: 0, on: 'A' },
    surface: { name: 'Prise d’eau en rivière', short: 'Prise en rivière', raw: true, base: 300, per: .2, min: 1000, max: 10000, def: 4000, fix: 15, fixPer: .008, kwh: .35, buy: 0, delay: 0, on: 'RL' },
    dessalement: { name: 'Usine de dessalement', short: 'Dessalement', base: 900, per: 2.2, min: 1000, max: 9000, def: 3000, fix: 80, fixPer: .08, kwh: 3.6, buy: .25, delay: 2, on: 'C' },
    achat: { name: 'Interconnexion avec le voisin', short: 'Achat d’eau', base: 400, per: .2, min: 500, max: 3500, def: 2500, fix: 10, fixPer: .008, kwh: .10, buy: .95, delay: 1, on: 'PGF' }
  };
  const NEIGHBOUR = 3500;             // le voisin ne vend pas plus, en m³/jour, tous points d'achat confondus
  /* Cinq polluants suivis partout. max : limite légale au robinet. scale : valeurs des classes 5 (A), 4,5, 3,5 (limite), 2,5 et 1 (E). */
  const PARAMS = {
    n: { name: 'Nitrates', unit: 'mg/L', max: 50, dec: 0, from: 'engrais et élevages', scale: [2, 25, 50, 75, 120] },
    p: { name: 'Pesticides', unit: 'µg/L', max: .5, dec: 2, from: 'traitements des cultures', scale: [0, .1, .5, 1, 3] },
    f: { name: 'PFAS', unit: 'µg/L', max: .1, dec: 3, from: 'rejets industriels', scale: [0, .02, .1, .2, .5] },
    t: { name: 'Turbidité', unit: 'NFU', max: 1, dec: 1, from: 'érosion et crues, l’eau est trouble', scale: [0, .5, 1, 25, 100] },
    b: { name: 'Bactéries', unit: '/100 mL', max: 0, dec: 0, from: 'eaux usées et élevages', scale: [0, 20, 200, 5000, 50000] }
  };
  /* Étapes de traitement, dans l'ordre où l'eau les traverse. keep : part de chaque polluant qui reste (1 si absent).
     base, per : k€ et k€ par m³/jour · fix : k€ par an · op : €/m³ traité. */
  const STAGES = [
    { id: 1, name: 'Chaux et floculation', short: 'Floculation', keep: { t: .15, b: .3, p: .9 }, base: 90, per: .12, fix: 8, op: .035, why: 'Agglomère les particules. À associer au filtre à sable.' },
    { id: 2, name: 'Filtre à sable', short: 'Sable', keep: { t: .15, b: .4 }, base: 90, per: .13, fix: 6, op: .02, why: 'Retient les particules restées dans l’eau.' },
    { id: 4, name: 'Ozone', short: 'Ozone', keep: { b: 1e-4, p: .5 }, base: 110, per: .15, fix: 12, op: .045, why: 'Désinfecte et casse une partie des pesticides.' },
    { id: 8, name: 'Charbon actif', short: 'Charbon', keep: { p: .15, f: .2 }, base: 150, per: .3, fix: 18, op: .07, why: 'Piège pesticides et PFAS. Ne désinfecte pas.' },
    { id: 32, name: 'Ultraviolets (UV)', short: 'UV', keep: { b: 1e-4 }, base: 40, per: .04, fix: 4, op: .015, why: 'Désinfecte à bas coût, mais seulement une eau claire.' }
  ];
  // Une filière = la somme des numéros de ses étapes, jusqu'à ALL. Aucune ne retire les nitrates. PLANTS[f] en donne le nom et les coûts cumulés.
  const ALL = STAGES.reduce((a, x) => a | x.id, 0);
  const PLANTS = Array.from({ length: ALL + 1 }, (_, f) => {
    if ((f & ALL) !== f) return null;
    const steps = STAGES.filter(x => f & x.id), sum = n => steps.reduce((a, x) => a + x[n], 0);
    return { steps, name: steps.map(x => x.short).join(' + ') || 'Aucune étape', base: sum('base'), per: sum('per'), fix: sum('fix'), op: sum('op') };
  });
  // Actions sur l'environnement d'un captage. Elles ne prennent pas de chantier. yr : k€ par an.
  const MEASURES = {
    1: { key: 'perim', name: 'Périmètre de protection', cost: 120, yr: 8, aid: .7, why: 'Bactéries, PFAS et turbidité n’augmentent plus. Nitrates et pesticides progressent moins vite.' },
    2: { key: 'agri', name: 'Contrats avec les agriculteurs', cost: 90, yr: 35, aid: .7, why: 'Moins d’engrais et de traitements dans les champs : nitrates et pesticides reculent chaque année.' },
    3: { key: 'haies', name: 'Haies, prairies et zones humides', cost: 220, yr: 10, aid: .7, why: 'Filtration naturelle : turbidité et nitrates baissent. Favorable à la biodiversité.' },
    4: { key: 'alerte', name: 'Station d’alerte', cost: 110, yr: 12, aid: .5, why: 'Repère une pollution accidentelle à temps : le captage ne s’arrête que quelques heures.' }
  };
  const PLANT = { min: 500, max: 15000, def: 2000, fixPer: .008, delay: f => f === 32 ? 0 : 1 }, STEP = 250, EXTRA = 1.2;   // EXTRA : surcoût d'une extension
  const SIZES = { 1: { name: 'DN125', cap: 1000, ml: 170 }, 2: { name: 'DN200', cap: 2700, ml: 250 }, 3: { name: 'DN300', cap: 6000, ml: 380 }, 4: { name: 'DN400', cap: 11000, ml: 520 } };  // ml : € par mètre posé
  const TANKS = { 1: { name: '500 m³', vol: 500, cost: 450 }, 2: { name: '1 000 m³', vol: 1000, cost: 700 }, 3: { name: '2 000 m³', vol: 2000, cost: 1150 }, 4: { name: '4 000 m³', vol: 4000, cost: 1950 } };
  // Toute eau potable passe par un réservoir. Son autonomie = volume / consommation des communes qu'il dessert.
  // À partir de FULL heures il absorbe l'heure de pointe ; en dessous, usines et conduites doivent fournir jusqu'à PEAK de plus.
  // HOURS : durée de référence des coupures, en heures. Elle varie avec le niveau, l'année et les agents d'exploitation.
  const RIVER_LOW = 20000, FULL = 8, PEAK = .35, HOURS = { panne: 22, rupture: 16, crue: 36, courant: 20, toxique: 30 };
  const COST = { leak: 140, staff: 52, office: 200, kwh: .17, pipeKm: 1.1, user: .010, levy: .30, vat: .055, tank: 8, truck: .22 };
  const RENEW = [{ name: '0 %', r: 0 }, { name: '0,6 %', r: .006 }, { name: '1,2 %', r: .012 }, { name: '2 %', r: .02 }];
  const RENEW_ML = 230, STREET = .008;   // € par mètre renouvelé · km de réseau de rue par habitant desservi
  // Aides de l'Agence de l'eau, en part du coût. Conditions : prix d'au moins 1,80 €/m³ et 0,6 % de renouvellement.
  const AID = { pipe: .3, src: .2, desal: .1, res: .2, treat: .25, leak: .4 }, AID_PRICE = 1.8;
  const PRICE = { start: 2.3, min: 1.2, max: 3.6, step: .3 };
  const LOANS = { sums: [500, 1500, 4000], years: [10, 20, 30], rate: { 10: .031, 20: .035, 30: .039 }, limit: 12 };
  const TEAMS = {
    exploitation: { name: 'Exploitation', why: 'limite les fuites et les effets des crises' },
    travaux: { name: 'Travaux', why: 'un agent = un chantier possible par an' },
    qualite: { name: 'Qualité', why: 'freine la dégradation des captages' },
    usagers: { name: 'Usagers', why: 'réduit les impayés, rassure les communes' }
  };
  const LEVELS = {
    apprenti: { name: 'Apprenti', start: 3800, k: .65, aid: 2600 },
    confirme: { name: 'Confirmé', start: 2600, k: 1, aid: 1800 },
    expert: { name: 'Expert', start: 1300, k: 1.3, aid: 1100 }
  };
  const GRADE = ['', 'E', 'D', 'C', 'B', 'A'];
  const RIVER = [[1,10],[2,10],[2,9],[3,8],[4,8],[5,7],[5,6],[6,6],[6,5],[6,4],[6,3],[6,2]].map(x => id(...x));
  const AQUIFERS = {
    nord: { name: 'Nappe du plateau nord', recharge: 3900 }, sud: { name: 'Nappe du plateau sud', recharge: 2700 }, alluvions: { name: 'Nappe alluviale', recharge: 4600 }
  };
  const aquiferOf = s => s.type === 'alluviale' ? 'alluvions' : s.type === 'nappe' ? (rc(s.at)[0] <= 4 ? 'nord' : 'sud') : null;
  const WEIGHTS = { desserte: .25, continuite: .20, qualite: .15, confiance: .15, finances: .10, milieu: .15 };

  const EVENTS = {
    calme: { name: 'Année calme', text: 'Pluies normales, pas d’incident : le réseau tourne comme prévu.', hint: 'Rien à craindre.', cost: 0 },
    subvention: { name: 'Plan national pour l’eau', text: 'Votre dossier est retenu : 400 k€ de plus.', hint: '400 k€ en plus.', cost: -400 },
    secheresse: { name: 'Sécheresse', text: 'La rivière est au plus bas, les alluvions suivent, le voisin garde son eau.', hint: 'Rivière et alluvions s’épuisent, le voisin réduit ses ventes.', cost: 40 },
    crue: { name: 'Crue de la rivière', text: 'Captages alluviaux noyés, conduites traversant la rivière coupées.', hint: 'Captages alluviaux et traversées de rivière coupés.', cost: 220 },
    pollution: { name: 'Pesticides dans l’eau brute', text: 'Tout captage sans périmètre ni contrats agricoles, dont l’usine n’a pas de charbon actif est fermé.', hint: 'Ferme les captages sans périmètre ni contrats agricoles, sauf si leur usine a du charbon actif.', cost: 60 },
    canicule: { name: 'Canicule et afflux touristique', text: 'La demande s’envole, surtout à Port-Sablon.', hint: 'Forte hausse de la demande, surtout à Port-Sablon.', cost: 30 },
    energie: { name: 'Flambée de l’électricité', text: 'Le kilowattheure double presque, toute l’année.', hint: 'Facture d’électricité en forte hausse.', cost: 0 },
    panne: { name: 'Panne de la plus grosse usine', text: 'Votre principale usine est à l’arrêt. Les communes vivent sur leurs réservoirs.', hint: 'Votre plus grosse usine s’arrête.', cost: 130 },
    rupture: { name: 'Rupture de la conduite maîtresse', text: 'Le tronçon le plus chargé du réseau a cédé.', hint: 'Le tronçon le plus chargé casse. Une boucle, ou un réservoir du bon côté, évite la coupure.', cost: 170 },
    courant: { name: 'Coupure générale d’électricité', text: 'Usines et pompes à l’arrêt. Seule l’eau qui descend d’un réservoir plus haut coule encore.', hint: 'Toutes les usines s’arrêtent. Seuls les réservoirs plus hauts que les communes servent encore.', cost: 60 },
    toxique: { name: 'Camion-citerne renversé dans la rivière', text: 'Un solvant descend la rivière. Prises d’eau et captages alluviaux ferment le temps du passage.', hint: 'Ferme prises en rivière et captages alluviaux. Une station d’alerte limite l’arrêt.', cost: 80 }
  };
  const isHard = k => k !== 'calme' && k !== 'subvention';
  const RESPONSES = [
    { name: 'Tenir sans mesure', why: 'Aucune dépense de plus. Les communes privées d’eau s’en souviendront.' },
    { name: 'Citernes et eau en bouteille', why: 'Couvre la moitié du manque, pour environ 220 € par m³/jour manquant.' },
    { name: 'Restrictions d’usage', why: 'La demande baisse de 20 %. Mal vécu partout : −4 d’adhésion.' },
    { name: 'Pompage d’urgence et groupes électrogènes', why: 'Captages et usines poussés de 25 %, ou relancés sans courant. Milieu naturel −15 cette année, nappes entamées.' }
  ];
  const RULES = {
    norme: { name: 'Seuils de qualité abaissés', text: 'L’eau distribuée doit désormais être classée A. La classe B ne suffit plus.' },
    quota: { name: 'Quota sur la rivière', text: 'Tous vos prélèvements en rivière sont limités à 4 000 m³/jour.' },
    carbone: { name: 'Fin du tarif réglementé', text: 'L’électricité coûte 35 % de plus, pour toujours.' },
    nappes: { name: 'Arrêté de sauvegarde des nappes', text: 'Forages profonds limités à 75 % de leur capacité, régime forcé interdit.' },
    fuites: { name: 'Décret fuites', text: 'Sous 80 % de rendement, pénalité de 300 k€ par an.' }
  };

  /* Dossiers du conseil : deux par an. m : k€ · an : k€ par an · tr : adhésion de toutes les communes · tt : adhésion d'une commune
     lk : rendement (points) · dem : demande · mi : milieu · en : kWh · w : chantiers cette année · lvl : niveau de la nappe nord · bio : cultures propres */
  const FILES = {
    usine: { name: 'Valforge veut s’agrandir', text: 'L’industriel participe à vos investissements s’il obtient plus d’eau.', o: [['Accepter', { m: 700, dem: { valforge: 1.4 }, tt: { valforge: 12 } }], ['Accepter avec recyclage imposé', { m: 250, dem: { valforge: 1.12 }, mi: 2 }], ['Refuser', { tt: { valforge: -14 } }]] },
    bio: { name: 'Nitrates dans les cultures', text: 'Les captages voisins des grandes cultures se dégradent.', o: [['Payer les agriculteurs pour changer', { an: -110, bio: 1, tt: { essarts: 6 } }], ['Imposer un arrêté', { bio: 1, tt: { essarts: -22 }, tr: -2 }], ['Laisser faire', { mi: -4 }]] },
    camping: { name: 'Un village de vacances à Port-Sablon', text: 'Mille lits en bord de mer, et autant de douches en août.', o: [['Autoriser', { m: 450, dem: { sablon: 1.3 }, tt: { sablon: 8 } }], ['Autoriser une version réduite', { m: 160, dem: { sablon: 1.1 } }], ['S’opposer', { tt: { sablon: -13 }, mi: 2 }]] },
    marais: { name: 'L’avenir du marais', text: 'Un promoteur le convoite, les naturalistes aussi.', o: [['Le restaurer', { m: -380, mi: 7, tt: { marais: 6 } }], ['Le vendre', { m: 520, mi: -9, tt: { marais: -12 } }], ['Ne rien décider', { mi: -2 }]] },
    compteurs: { name: 'Compteurs connectés', text: 'Repérer les fuites en direct, à condition d’équiper les foyers.', o: [['Équiper tout le territoire', { m: -900, lk: 5, tr: -2 }], ['Équiper les zones sensibles', { m: -350, lk: 2 }], ['Renoncer', { lk: -.5 }]] },
    greve: { name: 'Les agents menacent de faire grève', text: 'Ils réclament une revalorisation.', o: [['Revaloriser', { an: -75, tr: 1 }], ['Verser une prime', { m: -140 }], ['Tenir bon', { w: -2, tr: -3 }]] },
    voisin: { name: 'Le syndicat voisin manque d’eau', text: 'Il demande un achat régulier par Rochebrune.', o: [['Signer', { an: 210, dem: { roche: 2.4 }, mi: -2 }], ['Aider une seule fois', { m: 90, lvl: -.05 }], ['Refuser', { tr: -2 }]] },
    golf: { name: 'Un golf sur le plateau', text: 'Une belle recette, un arrosage qui fait jaser.', o: [['Autoriser', { an: 130, lvl: -.12, tr: -4, mi: -4 }], ['Autoriser aux eaux usées recyclées', { an: 35, tr: -1 }], ['Refuser', { tt: { aubrac: -6 }, tr: 1 }]] },
    solaire: { name: 'Du solaire pour les pompes', text: 'Un investissement lourd, amorti en quelques années.', o: [['Construire la centrale', { m: -1100, en: .65, mi: 3 }], ['Équiper quelques sites', { m: -380, en: .87 }], ['Attendre', {}]] },
    pirate: { name: 'Cyberattaque', text: 'La télégestion est bloquée, une rançon est exigée.', o: [['Payer', { m: -260, tr: -2 }], ['Tout reconstruire', { m: -120, w: -2 }], ['Passer en manuel', { lk: -3 }]] },
    lotissement: { name: 'Un nouveau quartier à Montrive', text: 'La ville grandit, avec ou sans vous.', o: [['Raccorder 2 000 logements', { m: 650, dem: { montrive: 1.22 }, tt: { montrive: 5 } }], ['Exiger un quartier sobre', { m: 240, dem: { montrive: 1.09 } }], ['Bloquer le projet', { tt: { montrive: -13 } }]] },
    prive: { name: 'Offre d’un groupe privé', text: 'Un gros chèque aujourd’hui contre une part des recettes.', o: [['Accepter', { m: 1500, an: -230, tr: -6 }], ['Négocier un partenariat limité', { m: 600, an: -85, tr: -2 }], ['Rester en régie', { tr: 1 }]] },
    bouteille: { name: 'Une usine d’embouteillage', text: 'Elle vise la nappe du plateau nord.', o: [['Accorder la licence', { an: 190, lvl: -.18, tr: -5 }], ['Licence plafonnée', { an: 80, lvl: -.07, tr: -2 }], ['Refuser', { tr: 1 }]] },
    social: { name: 'Factures impayées', text: 'Des familles ne suivent plus.', o: [['Créer un tarif social', { an: -95, tr: 6 }], ['Verser une aide unique', { m: -160, tr: 3 }], ['Relancer fermement', { m: 110, tr: -6 }]] },
    plomb: { name: 'Branchements en plomb', text: 'Il en reste 600 dans le vieux Montrive.', o: [['Tout remplacer', { m: -780, tt: { montrive: 14 }, lk: 1 }], ['Étaler sur dix ans', { an: -95, tt: { montrive: 4 } }], ['Attendre un contrôle', { tt: { montrive: -11 } }]] },
    irrigation: { name: 'Bassine d’irrigation', text: 'Les agriculteurs des Essarts veulent stocker l’eau d’hiver.', o: [['Cofinancer', { m: -300, tt: { essarts: 14 }, mi: -6 }], ['Conditionner à des pratiques propres', { m: -300, bio: 1, tt: { essarts: 3 }, mi: -3 }], ['S’y opposer', { tt: { essarts: -13 }, mi: 3 }]] },
    ecole: { name: 'Campagne d’économies d’eau', text: 'Mousseurs, récupérateurs, ateliers dans les écoles.', o: [['Grande campagne', { m: -260, all: .94, mi: 2 }], ['Affichage', { m: -50, all: .99 }], ['Pas maintenant', {}]] },
    foncier: { name: 'Terres à vendre près des captages', text: 'La SAFER vous propose 60 hectares.', o: [['Acheter et boiser', { m: -480, bio: 1, mi: 4 }], ['Acheter une parcelle clé', { m: -170, mi: 1 }], ['Passer son tour', {}]] },
    cadre: { name: 'Votre directeur technique démissionne', text: 'Le syndicat d’à côté paie mieux.', o: [['Surenchérir', { an: -45 }], ['Recruter un débutant', { w: -1, lk: -1 }], ['Confier l’intérim à un cabinet', { m: -130 }]] },
    pompiers: { name: 'Les pompiers alertent', text: 'La pression manque aux bornes incendie de Rochebrune et des Essarts.', o: [['Mettre à niveau', { m: -340, tt: { roche: 10, essarts: 6 } }], ['Installer des citernes', { m: -120, tt: { roche: 3 } }], ['Contester le rapport', { tt: { roche: -10, essarts: -5 } }]] },
    piscine: { name: 'Remplissage des piscines', text: 'Port-Sablon en compte 900, toutes remplies en juin.', o: [['Interdire avant l’été', { tt: { sablon: -9 }, dem: { sablon: .93 } }], ['Taxer', { an: 70, tt: { sablon: -4 } }], ['Laisser couler', { dem: { sablon: 1.04 } }]] },
    turbine: { name: 'Une microcentrale sur vos conduites', text: 'Le dénivelé de Hautcombe peut produire du courant.', o: [['Investir', { m: -420, an: 75, mi: 1 }], ['Louer le site', { an: 18 }], ['Refuser', {}]] },
    audit: { name: 'La chambre régionale des comptes', text: 'Elle épingle votre gestion patrimoniale.', o: [['Lancer un schéma directeur', { m: -210, lk: 1.5, w: 1 }], ['Répondre point par point', { m: -40, tr: -1 }], ['Ignorer', { tr: -5 }]] },
    reuse: { name: 'Eaux usées réutilisées', text: 'La station de Valforge pourrait arroser et refroidir.', o: [['Construire la boucle', { m: -640, dem: { valforge: .78 }, mi: 4 }], ['Projet pilote', { m: -200, dem: { valforge: .93 }, mi: 1 }], ['Décliner', {}]] }
  };

  // ---------- Géométrie ----------
  function neighbors(i) {
    const [r, c] = rc(i), o = r % 2;
    return [[r, c - 1], [r, c + 1], [r - 1, c - 1 + o], [r - 1, c + o], [r + 1, c - 1 + o], [r + 1, c + o]]
      .filter(([a, b]) => a >= 0 && a < ROWS && b >= 0 && b < COLS).map(x => id(...x));
  }
  function dist(a, b) {
    const cube = i => { const [r, c] = rc(i); const q = c - (r - (r & 1)) / 2; return [q, r, -q - r]; };
    const A = cube(a), B = cube(b);
    return Math.max(...A.map((v, k) => Math.abs(v - B[k])));
  }
  const edgeKey = (a, b) => a < b ? a + '-' + b : b + '-' + a;
  const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
  const k = v => Math.round(v);

  function siteOk(type, i) {
    if (!Object.hasOwn(TYPES, type) || !TYPES[type].on.includes(TERRAIN[i]) || townAt[i]) return false;
    return type !== 'achat' || rc(i)[0] === ROWS - 1;            // le voisin est au sud
  }
  const nearCrops = i => TERRAIN[i] === 'G' || neighbors(i).some(n => TERRAIN[n] === 'G');
  // Ce qui pèse sur l'eau autour d'une case : part de cultures et de nature à 4 km, proximité de l'industrie et des villes (0 à 1).
  function pressures(type, i) {
    const u = RIVER.indexOf(i) / (RIVER.length - 1);
    if (type === 'surface') return { crop: .1 + .35 * u, indus: .1 + .5 * u, town: .2 + .6 * u, nature: .6 - .45 * u };   // la rivière cumule tout l'amont
    let all = 0, crop = 0, nature = 0; [...TERRAIN].forEach((T, j) => { const d = dist(i, j); if (d > 2 || T === 'M') return; const w = 3 - d; all += w; if (T === 'G') crop += w; if ('FWN'.includes(T)) nature += w; });
    return { crop: crop / all, nature: nature / all, indus: Math.max(0, 1 - dist(i, TOWNS[2].at) / 4), town: clamp(TOWNS.reduce((a, t) => a + (dist(i, t.at) <= 2 ? t.pop / 18000 / dist(i, t.at) : 0), 0), 0, 1) };
  }
  const CLEAN = { n: 3, p: .01, f: .002, t: .1, b: 0, out: true };            // eau dessalée ou achetée
  // Un an de plus : ce que devient l'eau brute d'un captage, selon les pressions et les actions engagées.
  function age(s, w, { bio = false, staff = 1 } = {}) {
    const P = pressures(s.type, s.at), on = x => (s.acts || []).includes(x), k = clamp(1.3 - .15 * staff, .4, 1.3), c = P.crop * (bio ? .2 : 1), river = s.type === 'surface', o = { ...w };
    const slow = k * (on('perim') ? .5 : 1) * (on('haies') ? .6 : 1);
    if (on('agri')) { o.n *= .96; o.p *= .88; } else { o.n += (.3 + 7 * c) * slow; o.p += (.004 + .1 * c) * slow; }
    if (!on('perim')) { o.f += (.0005 + .009 * P.indus) * k; o.t += (river ? .4 : .01) * k; o.b *= 1 + .03 * k; } else o.b *= .95;
    if (on('haies')) { o.t *= .9; o.n *= .985; }
    return o;
  }
  // Eau brute d'une case l'année donnée, sans aucune action de protection.
  function rawWater(type, i, year = 0) {
    if (!TYPES[type].raw) return { ...CLEAN };
    const P = pressures(type, i), c = P.crop, u = RIVER.indexOf(i) / (RIVER.length - 1);
    let w = type === 'surface' ? { n: 10 + 26 * u, p: .15 + .9 * u, f: .02 + .09 * u, t: 5 + 20 * u, b: 800 + 9000 * u }
      : type === 'nappe' ? { n: 6 + 75 * c, p: .02 + .7 * c, f: .004 + .08 * P.indus, t: .3, b: 3 + 10 * P.town } : { n: 13 + 65 * c, p: .05 + .8 * c, f: .008 + .1 * P.indus, t: .7, b: 40 + 150 * P.town };
    for (let y = 0; y < year; y++) w = age({ type, at: i }, w);
    return w;
  }
  const newWater = (state, type, i) => rawWater(type, i, state.bio ? 0 : state.year);
  // Classe d'un polluant, de 5 (A) à 1 (E), puis classe d'une eau : celle de son plus mauvais polluant.
  // out : eau déjà traitée, où une seule bactérie suffit à la rendre non conforme.
  function paramClass(x, v, out = false) {
    if (out && x === 'b') return v < 1 ? 5 : Math.min(2.5, paramClass(x, v));
    const V = PARAMS[x].scale, C = [5, 4.5, 3.5, 2.5, 1]; if (v <= V[0]) return 5;
    for (let n = 1; n < 5; n++) if (v <= V[n]) return C[n - 1] + (C[n] - C[n - 1]) * (v - V[n - 1]) / (V[n] - V[n - 1]);
    return 1;
  }
  const classOf = w => typeof w === 'number' ? w : Math.min(...Object.keys(PARAMS).map(x => paramClass(x, w[x], w.out)));
  const worst = w => Object.keys(PARAMS).sort((a, b) => paramClass(a, w[a], w.out) - paramClass(b, w[b], w.out))[0];
  const mix = list => { const c = list.reduce((a, [, q]) => a + q, 0); if (!c) return null; const o = Object.fromEntries(Object.keys(PARAMS).map(x => [x, list.reduce((a, [w, q]) => a + w[x] * q, 0) / c])); if (list.every(([w]) => w.out)) o.out = true; return o; };
  const grade = q => GRADE[clamp(Math.round(classOf(q) - 1e-9), 1, 5)];
  // ---------- Usines ----------
  const plantOk = i => !townAt[i] && !'MRL'.includes(TERRAIN[i]);
  const limit = state => state.rules.includes('norme') ? 4.5 : 3.5;               // classe exigée au robinet : B, puis A
  function treat(w, f) {
    const o = Object.fromEntries(Object.keys(PARAMS).map(x => [x, w[x]]));
    for (const T of PLANTS[f].steps) { const dim = T.id === 32 && o.t > PARAMS.t.max; for (const x in T.keep) o[x] *= dim ? .1 : T.keep[x]; }   // l'eau trouble arrête les UV
    o.out = true; return o;
  }
  const byPrice = Array.from({ length: ALL }, (_, n) => n + 1).filter(f => PLANTS[f]).sort((a, b) => PLANTS[a].base + 2000 * PLANTS[a].per + 5000 * PLANTS[a].op - PLANTS[b].base - 2000 * PLANTS[b].per - 5000 * PLANTS[b].op);
  // Filière la moins chère qui rend cette eau conforme, en gardant les étapes déjà en place (from).
  // Les nitrates sont mis à part : aucune étape n'y change rien.
  const plantFor = (state, q, from = 0) => byPrice.find(f => (f & from) === from && classOf(treat({ ...q, n: 0 }, f)) >= limit(state)) || ALL;
  const srcCost = (type, cap) => k(TYPES[type].base + TYPES[type].per * cap);
  const plantCost = (f, cap) => k(PLANTS[f].base + PLANTS[f].per * cap);
  const extCost = (s, cap) => k(TYPES[s.type].per * (cap - s.cap) * EXTRA + TYPES[s.type].base * .2);
  // Agrandir, changer de filière, ou les deux dans le même chantier.
  const upCost = (p, f, cap) => { const O = PLANTS[p.f], N = PLANTS[f]; return k(N.base - O.base + (N.per - O.per) * cap + (cap > p.cap ? O.per * (cap - p.cap) * EXTRA + O.base * .2 : 0)); };
  // Quels captages alimentent quelles usines, par les conduites d'eau brute ou sur la même case.
  function links(state) {
    const comp = components(state.raw), same = (a, b) => a === b || (comp.has(a) && comp.get(a) === comp.get(b)), feeds = new Map(), to = new Map();
    for (const p of state.plants) feeds.set(p, state.sources.filter(s => TYPES[s.type].raw && same(s.at, p.at)));
    for (const s of state.sources) to.set(s, state.plants.filter(p => feeds.get(p).includes(s)));
    return { feeds, to };
  }
  // Eau brute qui arrive à l'usine : moyenne des captages, pondérée par leur débit.
  function inflow(state, p, L = links(state)) {
    let list = L.feeds.get(p).filter(s => s.ready <= state.year && s.mode !== 'reserve'); if (!list.length) list = L.feeds.get(p);
    return mix(list.map(s => [s.w, s.cap]));
  }
  // Quels réservoirs reçoivent l'eau de quels ouvrages (usines, dessalement, achat), par les conduites d'eau traitée.
  function supply(state) {
    const comp = components(state.trt), to = new Map(), feeds = new Map(state.tanks.map(k => [k, []]));
    for (const o of [...state.plants, ...state.sources.filter(s => !TYPES[s.type].raw)]) { const c = comp.get(o.at), list = c === undefined ? [] : state.tanks.filter(k => comp.get(k.at) === c); to.set(o, list); for (const k of list) feeds.get(k).push(o); }
    return { to, feeds };
  }
  const outflow = (state, p, L) => { const q = inflow(state, p, L); return q === null ? null : treat(q, p.f); };

  // ---------- Conduites ----------
  function edgeCost(a, b, d = 2) {   // k€ pour un tronçon
    const T = [TERRAIN[a], TERRAIN[b]]; let c = SIZES[d].ml * KM * (1 + .12 * Math.abs(ALT[a] - ALT[b]));
    if (T.includes('W')) c *= 1.25; if (T.includes('N')) c *= 1.35;
    return c + 75 * T.filter(t => t === 'R' || t === 'L').length;
  }
  // Trois réseaux : 0 distribution (réservoir → communes), 1 eau brute (captage → usine), 2 eau traitée (usine → réservoir).
  const net = (state, b) => b === 2 ? state.trt : b ? state.raw : state.pipes;
  const laying = (state, a, b, d, raw) => { const has = net(state, raw).get(edgeKey(a, b)); return has >= d ? 0 : edgeCost(a, b, d) * (has ? .85 : 1); };
  function pathCost(state, path, d = 2, raw = 0) {
    let c = 0; const seen = new Set();
    for (let n = 1; n < path.length; n++) { const e = edgeKey(path[n - 1], path[n]); if (!seen.has(e)) { seen.add(e); c += laying(state, path[n - 1], path[n], d, raw); } }
    return k(c);
  }
  function route(from, goal, weight) {
    const d = new Map([[from, 0]]), prev = new Map(), todo = new Set([from]); let to = null;
    while (todo.size) {
      let u = null; for (const x of todo) if (u === null || d.get(x) < d.get(u)) u = x;
      todo.delete(u); if (u !== from && goal(u)) { to = u; break; }
      for (const v of neighbors(u)) {
        if (TERRAIN[v] === 'M') continue;
        const n = d.get(u) + weight(u, v);
        if (n < (d.get(v) ?? Infinity) - 1e-9) { d.set(v, n); prev.set(v, u); todo.add(v); }
      }
    }
    if (to === null) return null;
    const p = [to]; while (p[0] !== from) p.unshift(prev.get(p[0]));
    return p;
  }
  function describePath(state, path, d, raw) {
    const fresh = [];
    for (let n = 1; n < path.length; n++) if (laying(state, path[n - 1], path[n], d, raw)) fresh.push([path[n - 1], path[n]]);
    const inner = [...new Set(fresh.flat())];
    return { path, cost: pathCost(state, path, d, raw), km: fresh.length * KM, climb: fresh.reduce((s, [a, b]) => s + Math.abs(ALT[a] - ALT[b]), 0) * 60,
      river: inner.filter(i => TERRAIN[i] === 'R' && !state.sources.some(s => s.at === i)).length, wet: inner.filter(i => TERRAIN[i] === 'W').length };
  }
  function routes(state, from, to, d = 2, raw = 0) {
    if (from === to) return [];
    const pipes = net(state, raw), comp = components(pipes), same = comp.has(from) && comp.get(from) === comp.get(to);
    const fragile = i => i !== from && i !== to && 'RWL'.includes(TERRAIN[i]) ? 2500 : 0;
    const has = (a, b) => pipes.has(edgeKey(a, b)), reuse = w => (a, b) => has(a, b) ? 5 + laying(state, a, b, d, raw) : w(a, b), cost = (a, b) => edgeCost(a, b, d);
    const list = same ? [
      ['renfort', 'Remplacer par plus gros', 'Plus de débit, même tracé.', (a, b) => has(a, b) ? 1 : 1e5],
      ['boucle', 'Créer une boucle', 'Second chemin en cas de rupture.', (a, b) => has(a, b) ? 2e4 : cost(a, b)]
    ] : [
      ['eco', 'Au moins cher', 'Épouse le relief.', reuse(cost)],
      ['direct', 'Le plus court', 'Moins de réseau à entretenir.', reuse((a, b) => 1000 + cost(a, b) * .01)],
      ['sur', 'Le plus sûr', 'Évite rivière et zones humides.', reuse((a, b) => cost(a, b) + fragile(a) + fragile(b))]
    ];
    const seen = new Set(), out = [];
    for (const [key, name, why, w] of list) {
      const p = route(from, i => i === to, raw ? (a, b) => w(a, b) + (townAt[b] ? 1e6 : 0) : w); if (!p || (raw && p.some(i => townAt[i]))) continue;   // seule la distribution traverse les communes
      const h = p.join(); if (seen.has(h)) continue; seen.add(h);
      const x = describePath(state, p, d, raw); if (x.km) out.push({ key, name, why, ...x });
    }
    return out;
  }
  function components(pipes) {
    const adj = new Map();
    for (const k of pipes.keys()) { const [a, b] = k.split('-').map(Number); (adj.get(a) || adj.set(a, []).get(a)).push(b); (adj.get(b) || adj.set(b, []).get(b)).push(a); }
    const comp = new Map(); let n = 0;
    for (const s of adj.keys()) if (!comp.has(s)) {
      const st = [s]; comp.set(s, n);
      while (st.length) for (const v of adj.get(st.pop())) if (!comp.has(v)) { comp.set(v, n); st.push(v); }
      n++;
    }
    return comp;
  }

  // ---------- État ----------
  const levelOf = season => LEVELS[season && Object.hasOwn(LEVELS, season.level) ? season.level : 'confirme'];
  function initial(season) {
    const L = levelOf(season), s = {
      money: L.start, hard: L.k, aidMax: L.aid, aid: L.aid, price: PRICE.start, lastPrice: PRICE.start, renew: 1, rend: 75, works: 0, maxWorks: 4, year: 0, total: season ? season.total : 10,
      staff: { exploitation: 4, travaux: 4, qualite: 1, usagers: 1 }, lastStaff: 10, loans: [], borrowed: 0, bonus: 0, milieu: 0, energy: 1, bio: false, yearly: 0, dem: {}, rules: [], contracts: [], done: [],
      mood: Object.fromEntries(TOWNS.map(t => [t.id, 55])), member: { montrive: true }, gone: {},
      aquifers: { nord: 1, sud: 1, alluvions: 1 },
      sources: [{ type: 'surface', at: id(5, 7), acts: [], w: rawWater('surface', id(5, 7)), cap: 4000, old: true, ready: 0, mode: 'normal' }],
      plants: [{ at: id(5, 8), f: 7, cap: 4000, ready: 0 }], tanks: [{ at: id(4, 10), v: 2 }], pipes: new Map(), raw: new Map(), trt: new Map(), prio: TOWNS.map(t => t.id)
    };
    s.raw.set(edgeKey(id(5, 7), id(5, 8)), 3); s.trt.set(edgeKey(id(5, 8), id(4, 9)), 3); s.trt.set(edgeKey(id(4, 9), id(4, 10)), 3); s.pipes.set(edgeKey(id(5, 9), id(4, 10)), 3);
    return s;
  }
  const clone = s => ({ ...s, staff: { ...s.staff }, dem: { ...s.dem }, mood: { ...s.mood }, member: { ...s.member }, gone: { ...s.gone }, aquifers: { ...s.aquifers }, rules: [...s.rules], loans: s.loans.map(x => ({ ...x })),
    contracts: s.contracts.map(x => ({ ...x })), done: [...s.done], sources: s.sources.map(x => ({ ...x, acts: [...x.acts], w: { ...x.w } })), plants: s.plants.map(x => ({ ...x })), tanks: s.tanks.map(x => ({ ...x })), pipes: new Map(s.pipes), raw: new Map(s.raw), trt: new Map(s.trt), prio: [...s.prio] });
  const isTile = i => Number.isInteger(i) && i >= 0 && i < TERRAIN.length;
  const onNetwork = (state, i) => neighbors(i).some(n => state.pipes.has(edgeKey(i, n)));
  const debt = state => k(state.loans.reduce((s, l) => s + l.pay * (1 - (1 + l.rate) ** -l.left) / l.rate, 0));
  const annuity = (m, y) => k(m * LOANS.rate[y] / (1 - (1 + LOANS.rate[y]) ** -y));
  const trust = state => { const p = TOWNS.reduce((s, t) => s + t.pop, 0); return TOWNS.reduce((s, t) => s + state.mood[t.id] * t.pop, 0) / p; };
  const aidOk = state => state.price >= AID_PRICE - 1e-9 && state.renew >= 1;
  const km = state => (state.pipes.size + state.raw.size + state.trt.size) * KM;
  // Chaque commune raccordée apporte ses kilomètres de rues, à entretenir et à renouveler.
  const streets = state => TOWNS.reduce((s, t) => s + (state.pipes.size && onNetwork(state, t.at) && !(state.gone[t.id] > state.year) ? t.pop * STREET : 0), 0);

  // ---------- Chantiers. check renvoie {gross, aid, cost} ou {error} ; sert à l'interface et aux parties importées. ----------
  function check(state, a) {
    const no = error => ({ error }); let gross = 0, rate = 0;
    if (!a || typeof a !== 'object') return no('Décision illisible.');
    const src = i => state.sources.find(s => s.at === i), plant = i => state.plants.find(p => p.at === i), free = i => !src(i) && !plant(i) && !state.tanks.some(t => t.at === i) && !townAt[i];
    const size = (v, lo, hi) => Number.isInteger(v) && v >= lo && v <= hi && v % STEP === 0;
    if (a.t === 'loan') {
      if (!LOANS.sums.includes(a.m) || !LOANS.years.includes(a.y)) return no('Prêt inconnu.');
      if (state.borrowed >= 2) return no('Deux emprunts par an au maximum.');
      const y = evaluate(state), years = (debt(state) + a.m) / Math.max(1, y.caf + (y.scores.desserte < 60 ? 250 : 0));
      if (years > LOANS.limit) return no(`La banque refuse : il faudrait ${years > 99 ? 'plus de 99' : Math.round(years)} ans pour rembourser, ${LOANS.limit} au maximum.`);
      return { cost: -a.m, gross: -a.m, aid: 0 };
    }
    if (a.t === 'src') {
      if (!isTile(a.at) || !siteOk(a.k, a.at)) return no('Cette ressource n’existe pas ici.');
      const T = TYPES[a.k];
      if (!free(a.at) && !(T.raw && plant(a.at) && !src(a.at))) return no('La case est déjà occupée.');
      if (!size(a.cap, T.min, T.max)) return no('Débit hors limites.');
      gross = srcCost(a.k, a.cap); rate = a.k === 'dessalement' ? AID.desal : AID.src;
    } else if (a.t === 'ext') {
      const s = src(a.at); if (!s) return no('Rien à agrandir ici.');
      if (s.cap >= TYPES[s.type].max) return no('Cet ouvrage est déjà à sa taille maximale.');
      if (!size(a.cap, s.cap + STEP, TYPES[s.type].max)) return no('Choisissez un débit supérieur.');
      gross = extCost(s, a.cap); rate = s.type === 'dessalement' ? AID.desal : AID.src;
    } else if (a.t === 'plant') {
      if (!isTile(a.at) || !plantOk(a.at)) return no('Impossible de construire une usine ici.');
      if (!free(a.at) && !(src(a.at) && TYPES[src(a.at).type].raw && !plant(a.at))) return no('La case est déjà occupée.');
      if (!Number.isInteger(a.f) || !PLANTS[a.f] || a.f < 1) return no('Filière de traitement inconnue.');
      if (!size(a.cap, PLANT.min, PLANT.max)) return no('Capacité hors limites.');
      gross = plantCost(a.f, a.cap); rate = AID.treat;
    } else if (a.t === 'up') {
      const p = plant(a.at); if (!p) return no('Pas d’usine ici.');
      if (!Number.isInteger(a.f) || !PLANTS[a.f] || (a.f & p.f) !== p.f) return no('Les étapes déjà en place ne se retirent pas.');
      if (!size(a.cap, p.cap, PLANT.max) || (a.cap === p.cap && a.f === p.f)) return no('Augmentez la capacité ou ajoutez une étape de traitement.');
      gross = upCost(p, a.f, a.cap); rate = AID.treat;
    } else if (a.t === 'pipe') {
      const p = a.p;
      if (!Object.hasOwn(SIZES, a.d)) return no('Diamètre inconnu.');
      if (!Array.isArray(p) || p.length < 2 || p.length > 60 || !p.every(isTile)) return no('Tracé invalide.');
      for (let n = 1; n < p.length; n++) if (!neighbors(p[n - 1]).includes(p[n])) return no('Tracé discontinu.');
      if (p.some(i => TERRAIN[i] === 'M')) return no('Pas de conduite en mer.');
      if (a.b !== undefined && ![0, 1, 2].includes(a.b)) return no('Réseau inconnu.');
      if (a.b && p.some(i => townAt[i])) return no(a.b === 1 ? 'L’eau brute ne peut pas traverser une commune.' : 'L’eau traitée doit passer par un réservoir avant une commune.');
      gross = pathCost(state, p, a.d, a.b); rate = AID.pipe; if (!gross) return no('Cette conduite existe déjà à ce diamètre.');
    } else if (a.t === 'res') {
      if (!Object.hasOwn(TANKS, a.v)) return no('Volume inconnu.');
      if (!isTile(a.at) || !free(a.at) || 'MRL'.includes(TERRAIN[a.at])) return no('Impossible de construire ici.');
      gross = TANKS[a.v].cost; rate = AID.res;
    } else if (a.t === 'prot') {
      const s = state.sources.find(s => s.at === a.at);
      if (!s || !TYPES[s.type].raw) return no('Rien à protéger ici.');
      if (!Object.hasOwn(MEASURES, a.m)) return no('Action inconnue.');
      const M = MEASURES[a.m]; if (s.acts.includes(M.key)) return no('Cette action est déjà en place.');
      gross = M.cost; rate = M.aid;
    } else if (a.t === 'leak') {
      if (state.rend >= 89.9) return no('Le réseau est déjà au meilleur niveau.');
      gross = COST.leak; rate = AID.leak;
    } else return no('Décision inconnue.');
    if (a.t !== 'prot' && state.works >= state.maxWorks) return no('Votre service travaux est complet pour cette année.');
    const aid = aidOk(state) ? Math.min(state.aid, k(gross * rate * (trust(state) < 30 ? .5 : 1))) : 0, cost = gross - aid;
    if (cost > state.money) return { error: `Trésorerie insuffisante : il faut ${cost.toLocaleString('fr-FR')} k€.`, gross, aid, cost };
    return { gross, aid, cost };
  }
  function apply(state, a) {
    const v = check(state, a); if (v.error) return v;
    state.money -= v.cost; state.aid -= v.aid;
    if (a.t === 'loan') { state.loans.push({ pay: annuity(a.m, a.y), rate: LOANS.rate[a.y], left: a.y }); state.borrowed++; return v; }
    if (a.t === 'prot') { state.sources.find(s => s.at === a.at).acts.push(MEASURES[a.m].key); return v; }
    state.works++;
    if (a.t === 'src') state.sources.push({ type: a.k, at: a.at, acts: [], w: newWater(state, a.k, a.at), cap: a.cap, ready: state.year + TYPES[a.k].delay, mode: 'normal' });
    if (a.t === 'ext') state.sources.find(s => s.at === a.at).cap = a.cap;
    if (a.t === 'plant') state.plants.push({ at: a.at, f: a.f, cap: a.cap, ready: state.year + PLANT.delay(a.f) });
    if (a.t === 'up') Object.assign(state.plants.find(p => p.at === a.at), { f: a.f, cap: a.cap });
    if (a.t === 'pipe') for (let n = 1; n < a.p.length; n++) { const e = edgeKey(a.p[n - 1], a.p[n]), m = net(state, a.b); m.set(e, Math.max(+a.d, m.get(e) || 0)); }
    if (a.t === 'res') state.tanks.push({ at: a.at, v: +a.v });
    if (a.t === 'leak') state.rend = Math.min(90, state.rend + 1.8);
    return v;
  }

  // ---------- Hydraulique ----------
  const MODES = { reserve: { name: 'Réserve', k: 0 }, normal: { name: 'Normal', k: 1 }, force: { name: 'Forcé', k: 1.25 } };
  function capacity(state, s, { summer = false, recall = false } = {}) {
    if (s.ready > state.year) return 0;
    let mode = MODES[s.mode].k; if (recall && s.mode === 'reserve') mode = 1;
    let c = s.cap; const aq = aquiferOf(s);
    if (aq) c *= Math.min(1, state.aquifers[aq] / .6);
    if (s.type === 'nappe' && state.rules.includes('nappes')) { c *= .75; mode = Math.min(1, mode); }
    if (s.type === 'alluviale' && summer) c *= .9;
    if (s.type === 'surface') {
      c *= (summer ? .8 : 1) * (1 - .015 * state.year) * (s.old ? .95 ** state.year : 1);
      if (state.rules.includes('quota')) c *= Math.min(1, 4000 / state.sources.filter(o => o.type === 'surface' && o.ready <= state.year).reduce((a, o) => a + o.cap, 0));
    }
    if (s.type === 'achat') c *= Math.min(1, NEIGHBOUR / state.sources.filter(o => o.type === 'achat' && o.ready <= state.year).reduce((a, o) => a + o.cap, 0));
    return c * mode;
  }
  const need = (t, state) => t.need * (1 + .012 * state.year) * (state.dem[t.id] || 1) * (state.dem.all || 1) * (1 - .08 * (state.price - 2.3));

  const adjacency = (pipes, cut) => { const adj = new Map(); for (const key of pipes.keys()) { if (cut && cut(key, key)) continue; const [a, b] = key.split('-').map(Number); (adj.get(a) || adj.set(a, []).get(a)).push(b); (adj.get(b) || adj.set(b, []).get(b)).push(a); } return adj; };
  /* Autonomie en heures. Chaque commune partage sa consommation entre les réservoirs de son réseau : plus ils sont gros et proches,
     plus ils en prennent ; un réservoir trop bas compte peu, car il faut pomper. Autonomie = volume / consommation desservie.
     cut : conduites coupées · gravity : sans électricité, seuls comptent les réservoirs plus hauts que la commune (à 60 m près). */
  function autonomy(state, { cut = null, gravity = false, dem = () => 1 } = {}) {
    const adj = adjacency(state.pipes, cut), S = supply(state), full = components(state.pipes), fed = new Set(), up = o => o.ready <= state.year;
    for (const k of state.tanks) if (S.feeds.get(k).some(up) && full.has(k.at)) fed.add(full.get(k.at));
    const tanks = new Map(state.tanks.map(k => [k, { demand: 0, hours: 0, towns: [], from: [] }])), parts = new Map(TOWNS.map(t => [t.id, []]));
    for (const k of state.tanks) {
      if (!fed.has(full.get(k.at))) continue;
      const far = new Map([[k.at, 0]]), queue = [k.at]; for (const u of queue) for (const v of adj.get(u) || []) if (!far.has(v)) { far.set(v, far.get(u) + 1); queue.push(v); }
      for (const t of TOWNS) if (far.has(t.at) && !(state.gone[t.id] > state.year)) { const high = ALT[k.at] + 1 >= ALT[t.at]; if (high || !gravity) parts.get(t.id).push([k, TANKS[k.v].vol / (1 + far.get(t.at)) * (high ? 1 : .3)]); }
    }
    for (const t of TOWNS) { const list = parts.get(t.id), sum = list.reduce((a, x) => a + x[1], 0); for (const x of list) { x[1] /= sum; const o = tanks.get(x[0]); o.demand += x[1] * need(t, state) * dem(t); if (x[1] > .02) o.towns.push(t.id); } }
    for (const [k, o] of tanks) { o.hours = o.demand > 0 ? TANKS[k.v].vol * 24 / o.demand : 0; o.from = S.feeds.get(k); o.fed = fed.has(full.get(k.at)); }
    return { tanks, towns: Object.fromEntries(TOWNS.map(t => [t.id, parts.get(t.id).reduce((a, [k, w]) => a + w * tanks.get(k).hours, 0)])) };
  }
  // Part de l'heure de pointe absorbée par les réservoirs, de 0 à 1.
  const cover = (state, A = autonomy(state)) => Object.fromEntries(TOWNS.map(t => [t.id, Math.min(1, A.towns[t.id] / FULL)]));

  /* Débits : chaque commune, dans l'ordre de priorité, tire l'eau la moins chère que captages, usines
     et conduites peuvent encore fournir (chemins augmentants). Trois étages : le nœud RAW + i porte
     l'eau brute de la case i, TRT + i l'eau traitée, i l'eau distribuée ; une usine relie les deux premiers, un réservoir les deux derniers. */
  const RAW = 500, TRT = 1000, arc = (a, b) => a * 10000 + b;
  // Note de qualité, de 0 à 100, d'une eau de classe q (1 à 5).
  const points = q => q >= 4 ? 80 + 20 * (q - 4) : q >= 3 ? 40 + 40 * (q - 3) : Math.max(0, 20 * (q - 1));
  function flow(state, { cap = () => 1, dem = () => 1, cut = null, recall = false, cov = cover(state), summer = false, push = 1 } = {}) {
    const adj = new Map(), room = new Map(), pipes = [], join = (a, b, ab, ba) => { (adj.get(a) || adj.set(a, []).get(a)).push(b); (adj.get(b) || adj.set(b, []).get(b)).push(a); room.set(arc(a, b), ab); room.set(arc(b, a), ba); };
    for (const [map, off] of [[state.pipes, 0], [state.raw, RAW], [state.trt, TRT]]) for (const [key, d] of map) {
      const name = ['', 'b', 't'][off / RAW] + key; if (cut && cut(key, name)) continue;
      const [a, b] = key.split('-').map(Number), c = SIZES[d].cap; join(a + off, b + off, c, c); pipes.push([name, a + off, b + off, c]);
    }
    const L = links(state), out = new Map(), plantAt = new Map(), plants = new Map();
    for (const p of state.plants) { const c = p.ready > state.year ? 0 : p.cap * cap(p) * push; plants.set(p, c); plantAt.set(p.at, p); out.set(p, outflow(state, p, L)); if (c > 1) join(RAW + p.at, TRT + p.at, c, 0); }
    for (const k of state.tanks) join(TRT + k.at, k.at, 1e6, 0);
    const left = new Map(), used = new Map(), vol = new Map(), at = new Map(), served = {}, tap = {}, wrong = {}, rend = state.rend / 100, ok = limit(state) - 1e-9;
    for (const s of state.sources) { const c = capacity(state, s, { summer, recall }) * cap(s) * push; if (c > 1) { left.set(s, c); at.set((TYPES[s.type].raw ? RAW : TRT) + s.at, s); } }
    let kwh = 0, chem = 0, bad = 0, delivered = 0, total = 0, note = 0;
    for (const pid of state.prio) {
      const t = TOWNS.find(t => t.id === pid); tap[t.id] = null; wrong[t.id] = 0; if (state.gone[t.id] > state.year) { served[t.id] = 0; continue; }
      const peak = 1 + PEAK * (1 - cov[t.id]), want = need(t, state) * dem(t) / rend * peak; let miss = want, got = 0, off = 0; const parts = [];
      while (miss > 1 && adj.has(t.at)) {
        const prev = new Map([[t.at, -1]]), via = new Map([[t.at, null]]), tank = new Map(), queue = [t.at]; let best = null;
        for (let q = 0; q < queue.length; q++) {
          const u = queue[q], s = at.get(u);
          if (s && left.get(s) > 1) {
            const T = TYPES[s.type], p = via.get(u), h = ALT[tank.get(u)], e = T.kwh + .25 * (Math.max(0, h - ALT[s.at]) + Math.max(0, ALT[t.at] - h)), eur = T.buy + (p ? PLANTS[p.f].op : 0), w = p ? out.get(p) : CLEAN, tq = classOf(w), c = e * COST.kwh * state.energy + eur + (tq < ok ? .6 : 0);
            if (!best || c < best.c - 1e-9) best = { s, u, c, e, eur, tq, w };
          }
          for (const v of adj.get(u) || []) if (!prev.has(v) && room.get(arc(v, u)) > 1) { prev.set(v, u); via.set(v, v >= RAW && v < TRT && u >= TRT ? plantAt.get(u - TRT) : via.get(u)); tank.set(v, v >= TRT && u < RAW ? u : tank.get(u)); queue.push(v); }
        }
        if (!best) break;
        let q = Math.min(miss, left.get(best.s));
        for (let v = best.u; prev.get(v) !== -1; v = prev.get(v)) q = Math.min(q, room.get(arc(v, prev.get(v))));
        for (let v = best.u; prev.get(v) !== -1; v = prev.get(v)) { const u = prev.get(v); room.set(arc(v, u), room.get(arc(v, u)) - q); room.set(arc(u, v), room.get(arc(u, v)) + q); }
        left.set(best.s, left.get(best.s) - q); used.set(best.s, (used.get(best.s) || 0) + q);
        const real = q / peak; vol.set(best.s, (vol.get(best.s) || 0) + real); kwh += real * best.e; chem += real * best.eur; total += real; note += real * points(best.tq); got += real; parts.push([best.w, real]);
        if (best.tq < ok) { bad += real; off += real; }
        miss -= q;
      }
      if (got > 0) { tap[t.id] = mix(parts); wrong[t.id] = off / got; }
      served[t.id] = clamp(1 - miss / want, 0, 1); if (served[t.id] > .995) served[t.id] = 1;
      delivered += served[t.id] * want * rend / peak;
    }
    const load = new Map(pipes.map(([name, a, b, c]) => [name, Math.abs(c - room.get(arc(a, b)))]));
    for (const [p, c] of plants) plants.set(p, c > 1 ? Math.max(0, c - room.get(arc(RAW + p.at, TRT + p.at))) : 0);
    return { served, used, vol, plants, tap, wrong, kwh, chem, bad: total ? bad / total : 0, note: total ? note / total : 0, delivered, total, load, share: TOWNS.reduce((s, t) => s + t.pop * served[t.id], 0) / TOWNS.reduce((s, t) => s + t.pop, 0) };
  }

  const crewNeed = state => 2 + km(state) / 25 + state.sources.length * .2 + state.plants.length * .3 + streets(state) / 110;
  const crew = state => state.staff.exploitation / crewNeed(state);
  // Gravité d'une crise : niveau, année, agents d'exploitation. Une coupure dure d'autant plus longtemps.
  const gravity = state => state.hard * (.85 + .035 * state.year) * (1.25 - .3 * Math.min(1.3, crew(state)));
  const duration = (state, ev) => Math.max(0, ...listOf(ev).map(e => HOURS[e] ? Math.max(3, k(HOURS[e] * clamp(.35 + .75 * gravity(state), .5, 1.7))) : 0));
  const listOf = ev => Array.isArray(ev) ? ev : [ev];

  /* Bilan d'une année : huit mois d'hiver, quatre mois d'été, et un épisode critique de dix jours. */
  function evaluate(state, event = 'calme', resp = 0) {
    const evs = listOf(event), hit = evs.some(isHard), g = gravity(state);
    const loss = x => 1 - clamp(x * g, 0, .95), hot = t => t.ete, cold = () => .93;
    if (!hit) resp = 0;
    const auto = autonomy(state), cov = cover(state, auto), winter = flow(state, { dem: cold, cov }), summer = flow(state, { dem: hot, summer: true, cov });
    const top = [...summer.plants, ...[...summer.used].filter(x => !TYPES[x[0].type].raw)].sort((a, b) => b[1] - a[1])[0]?.[0], main = [...summer.load].filter(x => x[0][0] !== 'b').sort((a, b) => Math.abs(b[1] - a[1]) > 1 ? b[1] - a[1] : (b[0][0] === 't') - (a[0][0] === 't'))[0]?.[0];
    const crosses = key => key.replace(/^[bt]/, '').split('-').some(i => TERRAIN[i] === 'R' && !state.sources.some(s => s.at === +i));
    const L = links(state), guarded = s => s.acts.includes('perim') || s.acts.includes('agri'), pure = s => !TYPES[s.type].raw || guarded(s) || L.to.get(s).some(p => p.f & 8);
    const dry = evs.includes('secheresse'), heat = evs.includes('canicule'), demand = t => (heat ? t.ete * (1 + (t.id === 'sablon' ? .35 : .2) * g) : dry ? t.ete : 1) * (resp === 2 ? .8 : 1);
    const cutBy = list => list.includes('crue') || list.includes('rupture') ? (key, name) => (list.includes('crue') && crosses(key)) || (list.includes('rupture') && name === main) : null;
    const run = (list, dem) => flow(state, {
      recall: true, cov, summer: dry || heat, push: resp === 3 ? 1.25 : 1, dem, cut: cutBy(list),
      cap: s => {
        let c = 1; const river = s.type === 'surface' || s.type === 'alluviale';
        if (list.includes('secheresse')) c *= loss({ surface: .55, alluviale: .35, nappe: .1, dessalement: 0, achat: .5 }[s.type] || 0);
        if (list.includes('crue') && s.type === 'alluviale') c *= loss(.75);
        if (list.includes('toxique') && river) c *= s.acts.includes('alerte') ? .75 : 0;
        if (list.includes('courant')) c *= resp === 3 ? .4 : 0;
        if (list.includes('pollution') && s.type && !pure(s)) c = 0;
        if (list.includes('panne') && s === top) c = 0;
        return c;
      }
    });
    /* Coupure de D heures : ce qui coule encore, plus les réserves. Les réservoirs ne comblent pas un manque qui dure toute l'année.
       out : heures sans eau dans chaque commune. */
    const outage = (list, dem) => {
      const f = run(list, dem), hours = duration(state, list); f.out = Object.fromEntries(TOWNS.map(t => [t.id, 0])); f.hours = hours; if (!hours) return f;
      const before = run(list.filter(e => !HOURS[e]), dem), res = autonomy(state, { cut: cutBy(list), gravity: list.includes('courant') && resp !== 3, dem }).towns;
      for (const t of TOWNS) { const b = before.served[t.id]; f.served[t.id] = Math.min(b, f.served[t.id] + b * res[t.id] / hours); f.out[t.id] = b > .01 ? hours * (1 - f.served[t.id] / b) : 0; }
      f.share = TOWNS.reduce((s, t) => s + t.pop * f.served[t.id], 0) / TOWNS.reduce((s, t) => s + t.pop, 0); return f;
    };
    const crisis = outage(evs, demand), backup = outage(['panne'], () => 1);
    const comp = components(state.pipes), up = s => s.ready <= state.year, sup = supply(state), works = o => up(o) && (o.type ? true : L.feeds.get(o).some(up)), live = new Set(state.tanks.filter(k => sup.feeds.get(k).some(works)).map(k => comp.get(k.at)));
    const linked = TOWNS.filter(t => comp.has(t.at) && live.has(comp.get(t.at)) && !(state.gone[t.id] > state.year));
    const pops = TOWNS.reduce((s, t) => s + t.pop, 0), served = Object.fromEntries(TOWNS.map(t => [t.id, winter.served[t.id] * 2 / 3 + summer.served[t.id] / 3]));
    let missing = linked.reduce((s, t) => s + need(t, state) * (1 - crisis.served[t.id]), 0), respCost = 0;
    if (resp === 1) {
      respCost = k(missing * COST.truck); missing *= .5; for (const t of linked) { crisis.served[t.id] = (1 + crisis.served[t.id]) / 2; crisis.out[t.id] /= 2; }
      crisis.share = TOWNS.reduce((s, t) => s + t.pop * crisis.served[t.id], 0) / pops;
    }

    // Compte d'exploitation, en k€ par an
    const day = x => (winter[x] * 243 + summer[x] * 122) / 1000, sold = day('delivered'), unpaid = clamp(.05 - .012 * state.staff.usagers, .005, .06);
    const energy = day('kwh') * COST.kwh * state.energy * (evs.includes('energie') ? 1 + .8 * g : 1), chem = day('chem');
    const staffN = Object.values(state.staff).reduce((a, b) => a + b, 0);
    const length = km(state) + streets(state), people = linked.reduce((s, t) => s + t.pop, 0);
    const lines = [['Vente d’eau', sold * state.price * (1 - unpaid)], ['Redevances et TVA', -sold * (COST.levy + state.price * COST.vat)], ['Engagements du conseil', state.yearly], ['Personnel', -staffN * COST.staff], ['Électricité', -energy], ['Traitement et achats d’eau', -chem],
      ['Ouvrages et réseau', -(state.sources.filter(s => s.ready <= state.year).reduce((a, s) => a + (TYPES[s.type].fix + TYPES[s.type].fixPer * s.cap) * (s.mode === 'reserve' ? .6 : 1) + Object.values(MEASURES).reduce((b, m) => b + (s.acts.includes(m.key) ? m.yr : 0), 0), 0) + state.plants.filter(up).reduce((a, p) => a + PLANTS[p.f].fix + PLANT.fixPer * p.cap, 0) + state.tanks.length * COST.tank + length * COST.pipeKm + COST.office)], ['Compteurs et facturation', -people * COST.user],
      ['Renouvellement', -length * RENEW_ML * RENEW[state.renew].r], ['Pénalité fuites', state.rules.includes('fuites') && state.rend < 80 ? -300 : 0]].map(([n, v]) => [n, k(v)]).filter(x => x[1]);
    const caf = lines.reduce((s, x) => s + x[1], 0), annuities = state.loans.reduce((s, l) => s + l.pay, 0), incident = evs.reduce((s, e) => s + EVENTS[e].cost, 0);
    const owe = debt(state), years = owe ? (caf > 0 ? Math.min(99, owe / caf) : 99) : 0;
    const water = day('total'), unit = sold ? -lines.filter(x => x[1] < 0).reduce((s, x) => s + x[1], 0) / sold : 0;

    // Nappes : prélèvement moyen contre recharge
    const draw = {}; for (const a in AQUIFERS) draw[a] = 0;
    for (const [f, w] of [[winter, 2 / 3], [summer, 1 / 3]]) for (const [s, q] of f.vol) { const a = aquiferOf(s); if (a) draw[a] += q * w; }
    const recharge = a => AQUIFERS[a].recharge * (1 - .012 * state.year) * (dry ? .7 : 1);
    const by = (f, x) => [...f.vol].filter(([s]) => s.type === x).reduce((a, [, q]) => a + q, 0);
    const wet = [...new Set([...state.pipes.keys(), ...state.raw.keys(), ...state.trt.keys()].flatMap(e => e.split('-')))].filter(i => TERRAIN[i] === 'W').length;
    const impacts = [
      ['Prélèvement d’été en rivière', by(summer, 'surface') / 3800 * 22], ['Nappes pompées au-delà de leur recharge', Object.keys(AQUIFERS).reduce((s, a) => s + Math.max(0, draw[a] / recharge(a) - .9) * 45, 0)],
      ['Niveau des nappes', Object.values(state.aquifers).reduce((s, l) => s + Math.max(0, .9 - l) * 30, 0)], ['Électricité consommée', (water ? day('kwh') / water : 0) * 9], ['Rejets de saumure', by(summer, 'dessalement') / 3000 * 10],
      ['Conduites en zone humide', 5 * wet], ['Pollution des captages', 5 * [...winter.vol].filter(([s]) => TYPES[s.type].raw).reduce((a, [s, q]) => a + q * Math.max(0, 4 - classOf(s.w)), 0) / (winter.total || 1)], ['Haies et zones humides restaurées', -3 * state.sources.filter(s => s.acts.includes('haies')).length], ['Eau perdue dans les fuites', (90 - state.rend) * 1.4], ['Pompage d’urgence', resp === 3 ? 15 : 0], ['Décisions du conseil', -state.milieu]
    ].filter(x => Math.abs(x[1]) >= .5);

    // Adhésion de chaque commune
    const moods = {};
    for (const t of TOWNS) {
      const m = [], on = linked.includes(t), fresh = on && !state.member[t.id] && served[t.id] > .5;
      if (on) {
        m.push(['Eau qui manque au quotidien', -Math.min(16, 45 * (1 - served[t.id]))], ['Coupures pendant la crise', -Math.min(12, 22 * (1 - crisis.served[t.id]))], ['Eau non conforme', -14 * winter.wrong[t.id]], ['Eau excellente', winter.tap[t.id] && classOf(winter.tap[t.id]) >= 4.5 ? 2 : 0],
          ['Prix de l’eau', clamp((t.max - state.price) * 13, -15, 4)], ['Service sans accroc', served[t.id] > .97 && crisis.served[t.id] > .97 ? 5 : 0], ['Enfin raccordée', fresh ? 18 : 0]);
      } else m.push(['Toujours pas raccordée', state.year >= 2 ? -2 : -1]);
      m.push(['Service aux usagers', (state.staff.usagers - people / 12000) * 1.2], ['Restrictions', resp === 2 && on ? -4 : 0], ['Retour à la normale', (50 - state.mood[t.id]) * .14]);
      const parts = m.filter(x => Math.abs(x[1]) >= .4); moods[t.id] = { parts, after: clamp(state.mood[t.id] + parts.reduce((s, x) => s + x[1], 0), 0, 100) };
    }
    const trustAfter = TOWNS.reduce((s, t) => s + t.pop * moods[t.id].after, 0) / pops;
    const share = TOWNS.reduce((s, t) => s + t.pop * served[t.id], 0) / pops;
    const exposed = [...winter.vol].filter(([s]) => TYPES[s.type].raw && !guarded(s)).reduce((a, [, q]) => a + q, 0) / (winter.total || 1);
    const scores = {
      desserte: 100 * share, continuite: 50 * (crisis.share + backup.share), qualite: clamp(winter.note - 15 * exposed, 0, 100), confiance: trustAfter,
      finances: caf <= 0 ? 5 : clamp(100 - Math.max(0, years - 2) * 6 - [35, 15, 0, 0][state.renew] - Math.max(0, 25 - caf / Math.max(1, sold) * 60), 0, 100), milieu: clamp(100 - impacts.reduce((s, x) => s + x[1], 0), 0, 100)
    };
    const score = Object.keys(WEIGHTS).reduce((s, x) => s + WEIGHTS[x] * scores[x], 0);
    const joined = linked.reduce((s, t) => s + t.pop, 0);
    return { events: evs, cover: cov, auto, autonomy: joined ? linked.reduce((s, t) => s + t.pop * Math.min(48, auto.towns[t.id]), 0) / joined : 0, hit, resp, respCost, incident, winter, summer, crisis, backup, served, share, scores, score, lines, caf, annuities, debt: owe, years, unit, sold, impacts, moods, trustAfter, missing, draw, recharge: Object.fromEntries(Object.keys(AQUIFERS).map(a => [a, recharge(a)])),
      linked: linked.map(t => t.id), river: by(summer, 'surface') / (summer.total || 1), net: caf - annuities - incident - respCost };
  }

  // ---------- Contrats ----------
  function contractDone(state, c, y) {
    if (c.k === 'town') return y.served[c.v] >= .9;
    if (c.k === 'backup') return y.backup.share * 100 >= c.v;
    if (c.k === 'leak') return state.rend >= c.v;
    if (c.k === 'river') return y.river * 100 <= c.v && y.share >= .45;
    if (c.k === 'price') return state.price <= c.v / 100 + 1e-9 && y.share >= .5 && y.caf > 0;
    if (c.k === 'store') return y.autonomy >= c.v && y.share >= .4;
    if (c.k === 'eco') return state.sources.filter(s => TYPES[s.type].raw && s.acts.length).length >= c.v;
    return y.trustAfter >= c.v;
  }
  const contractText = c => ({ town: () => `Desservir ${TOWNS.find(t => t.id === c.v).name} à 90 %`, backup: () => `Garder ${c.v} % d’habitants servis sans votre plus grosse usine`, leak: () => `Atteindre ${c.v} % de rendement`,
    river: () => `Moins de ${c.v} % d’eau de rivière en été, avec 45 % de desserte`, price: () => `Vendre l’eau à ${(c.v / 100).toFixed(2).replace('.', ',')} €/m³ ou moins, avec 50 % de desserte`, store: () => `Atteindre ${c.v} h d’autonomie moyenne des réservoirs, avec 40 % de desserte`, eco: () => `Mener au moins une action de protection sur ${c.v} captage${c.v > 1 ? 's' : ''}`, trust: () => `Atteindre ${c.v} d’adhésion moyenne` })[c.k]();

  function endYear(state, event, resp) {
    const y = evaluate(state, event, resp); y.before = state.money; y.contracts = []; y.left = [];
    for (const c of state.contracts) {
      if (contractDone(state, c, y)) { y.contracts.push({ ...c, ok: true }); state.money += c.m; state.bonus += 12; }
      else if (c.due <= state.year) { y.contracts.push({ ...c, ok: false }); state.bonus -= 20; for (const t of TOWNS) y.moods[t.id].after = clamp(y.moods[t.id].after - 5, 0, 100); }
    }
    state.contracts = state.contracts.filter(c => !y.contracts.some(d => d.id === c.id)); state.done.push(...y.contracts.map(c => c.id));
    state.money += y.net; y.after = state.money; y.broke = state.money < 0;
    for (const t of TOWNS) {
      state.mood[t.id] = clamp(y.moods[t.id].after - (y.broke ? 5 : 0), 0, 100);
      if (y.linked.includes(t.id) && y.served[t.id] > .5) state.member[t.id] = true;
      if (state.member[t.id] && t.id !== 'montrive' && y.linked.includes(t.id) && state.mood[t.id] < 12) { state.gone[t.id] = state.year + 3; state.member[t.id] = false; state.mood[t.id] = 32; y.left.push(t.id); }
    }
    y.trustAfter = trust(state); y.scores.confiance = y.trustAfter;
    for (const a in AQUIFERS) state.aquifers[a] = clamp(state.aquifers[a] + clamp((1 - y.draw[a] / y.recharge[a]) * .3, -.2, .08) - (resp === 3 && y.draw[a] ? .05 : 0), .15, 1);
    for (const s of state.sources) if (TYPES[s.type].raw) s.w = age(s, s.w, { bio: state.bio, staff: state.staff.qualite });
    state.rend = clamp(state.rend - 1.5 + [0, .6, 1.3, 2.1][state.renew] + clamp((crew(state) - 1) * 2.2, -1.8, .8), 50, 90);
    state.loans = state.loans.map(l => ({ ...l, left: l.left - 1 })).filter(l => l.left > 0);
    state.year++;
    return y;
  }

  // ---------- Calendrier de saison, tiré de la graine ----------
  function rng(text) {
    let h = 2166136261; for (const ch of String(text)) h = Math.imul(h ^ ch.codePointAt(0), 16777619);
    return () => { h = h + 0x6D2B79F5 | 0; let t = Math.imul(h ^ h >>> 15, 1 | h); t = t + Math.imul(t ^ t >>> 7, 61 | t) ^ t; return ((t ^ t >>> 14) >>> 0) / 4294967296; };
  }
  const shuffle = (a, r) => { a = [...a]; for (let i = a.length - 1; i > 0; i--) { const j = Math.floor(r() * (i + 1)); [a[i], a[j]] = [a[j], a[i]]; } return a; };
  const cache = new Map();
  function schedule(seed, turns) {
    const key = turns + '|' + seed; if (cache.has(key)) return cache.get(key);
    const r = rng(seed), hard = Object.keys(EVENTS).filter(isHard), files = shuffle(Object.keys(FILES), r), rules = shuffle(Object.keys(RULES), r);
    const when = [.25, .5, .75].map(x => Math.round(turns * x)), out = []; let bag = [], last = '';
    const draw = no => { if (bag.length < 2) bag = [...bag, ...shuffle(hard, r)]; const n = bag.findIndex(x => x !== last && x !== no); return bag.splice(n, 1)[0]; };
    const doubles = Math.min(files.length - turns, turns);
    for (let i = 0; i < turns; i++) {
      const a = draw(''), end = i === turns - 1, soft = !end && r() < (i === 0 ? 1 : .2), b = soft ? (r() < .5 ? 'calme' : 'subvention') : draw(a);
      const hit = r() < .6 ? a : b; last = end ? '' : hit;
      const offers = [];
      if (i % 2 === 0 && i < turns - 2) {
        const towns = shuffle(TOWNS.slice(1), r), due = d => Math.min(turns - 1, i + d), m = t => k((220 + t.need * .22) / 10) * 10;
        offers.push({ k: 'town', v: towns[0].id, m: m(towns[0]), due: due(i ? 1 : 2) }, ...shuffle([
          { k: 'town', v: towns[1].id, m: m(towns[1]), due: due(2) }, { k: 'backup', v: Math.min(80, 30 + i * 7), m: 450, due: due(2) }, { k: 'leak', v: Math.min(88, 79 + i), m: 350, due: due(2) },
          { k: 'river', v: 35, m: 420, due: due(3) }, { k: 'trust', v: 62, m: 350, due: due(2) }, { k: 'price', v: 215, m: 400, due: due(2) }, { k: 'store', v: Math.min(20, 9 + i), m: 420, due: due(2) }, { k: 'eco', v: 1 + (i > 2) + (i > 5), m: 260, due: due(2) }], r).slice(0, 3));
        offers.forEach((o, n) => o.id = i + '.' + n);
      }
      out.push({ pair: r() < .5 ? [a, b] : [b, a], hit: end ? [a, b] : [hit], double: end, files: [files[i], ...(i < doubles ? [files[turns + i]] : [])], offers, rule: when.includes(i) ? rules[when.indexOf(i)] : null });
    }
    cache.set(key, out); return out;
  }

  // ---------- Déroulé ----------
  function applyFile(state, fid, choice) {
    const o = FILES[fid].o, e = (Number.isInteger(choice) && o[choice] || o[o.length - 1])[1];
    state.money += e.m || 0; state.yearly += e.an || 0; state.milieu += e.mi || 0; state.energy *= e.en || 1; state.maxWorks += e.w || 0; if (e.bio) state.bio = true;
    state.rend = clamp(state.rend + (e.lk || 0), 50, 90);
    for (const t of TOWNS) state.mood[t.id] = clamp(state.mood[t.id] + (e.tr || 0) + (e.tt && e.tt[t.id] || 0), 0, 100);
    for (const n in e.dem || {}) state.dem[n] = (state.dem[n] || 1) * e.dem[n];
    if (e.all) state.dem.all = (state.dem.all || 1) * e.all;
    if (e.lvl) state.aquifers.nord = clamp(state.aquifers.nord + e.lvl, .15, 1);
  }
  const cents = v => Math.round(v * 100) / 100;
  function priceRange(state) { return [Math.max(PRICE.min, cents(state.lastPrice - PRICE.step)), Math.min(PRICE.max, cents(state.lastPrice + PRICE.step))]; }
  // Début d'année : règle nouvelle, dossiers, prix, équipes, contrats, réglages.
  function begin(state, y, turn) {
    const t = turn || {}, ch = Array.isArray(t.choice) ? t.choice : [];
    state.works = 0; state.borrowed = 0; state.aid = state.aidMax; state.lastPrice = state.price; state.lastStaff = Object.values(state.staff).reduce((a, b) => a + b, 0);
    const S = t.staff, keys = Object.keys(TEAMS);
    if (S && typeof S === 'object' && keys.every(x => Number.isInteger(S[x]) && S[x] >= 0 && S[x] <= 30) && Math.abs(keys.reduce((a, x) => a + S[x], 0) - state.lastStaff) <= 3) state.staff = Object.fromEntries(keys.map(x => [x, S[x]]));
    state.maxWorks = Math.min(8, state.staff.travaux);
    if (y.rule) state.rules.push(y.rule);
    y.files.forEach((f, i) => applyFile(state, f, ch[i]));
    if (trust(state) < 20) state.maxWorks = Math.min(1, state.maxWorks);
    state.maxWorks = Math.max(0, state.maxWorks);
    if (Number.isFinite(t.price)) { const [a, b] = priceRange(state); state.price = cents(clamp(t.price, a, b)); }
    if (RENEW[t.renew] && Number.isInteger(t.renew)) state.renew = t.renew;
    const ids = TOWNS.map(t => t.id);
    if (Array.isArray(t.prio) && t.prio.length === ids.length && ids.every(x => t.prio.includes(x))) state.prio = [...t.prio];
    if (t.modes && typeof t.modes === 'object') for (const s of state.sources) if (Object.hasOwn(t.modes, s.at) && Object.hasOwn(MODES, t.modes[s.at])) s.mode = t.modes[s.at];
    const picks = Array.isArray(t.accept) ? y.offers.filter(o => t.accept.includes(o.id)) : [];
    if (picks.length) { const now = evaluate(state); for (const o of picks) if (state.contracts.length < 3 && !contractDone(state, o, now)) state.contracts.push({ ...o }); }
  }
  function takeTurn(state, y, turn) { begin(state, y, turn); for (const a of (turn && Array.isArray(turn.actions) ? turn.actions.slice(0, 14) : [])) apply(state, a); }
  const pending = (season, turns) => { const n = turns.length; return n > 0 && n <= season.total && schedule(season.seed, season.total)[n - 1].hit.some(isHard) && !Number.isInteger(turns[n - 1].resp); };
  function play(season, turns, upto = turns.length) {
    const cal = schedule(season.seed, season.total), state = initial(season), years = [];
    for (let i = 0; i < Math.min(upto, season.total); i++) { const t = turns[i]; takeTurn(state, cal[i], t); years.push(endYear(state, cal[i].hit, t && [0, 1, 2, 3].includes(t.resp) ? t.resp : 0)); }
    return { state, years, total: finalScore(state, years) };
  }
  const mean = (years, f) => { let s = 0, w = 0; years.forEach((y, i) => { const g = 1 + i * .25; s += f(y) * g; w += g; }); return w ? s / w : 0; };
  const finalScore = (state, years) => Math.max(0, Math.round(10 * mean(years, y => Object.keys(WEIGHTS).reduce((s, x) => s + WEIGHTS[x] * y.scores[x], 0)) + state.bonus));
  const seasonScores = years => Object.fromEntries(Object.keys(WEIGHTS).map(x => [x, mean(years, y => y.scores[x])]));

  // ---------- Robots : cherchent chaque année le chantier au meilleur rapport gain/prix ----------
  const BOTS = {
    plateau: { name: 'Régie du Plateau', kinds: ['nappe', 'alluviale'], price: 2.45 },
    riviere: { name: 'Eaux de la Rivière', kinds: ['surface', 'alluviale'], price: 2.3 },
    littoral: { name: 'Littoral et Voisins', kinds: ['achat', 'alluviale', 'dessalement'], price: 2.7 },
    mixte: { name: 'Alliance des Vallées', kinds: ['nappe', 'alluviale', 'surface', 'achat'], price: 2.5 }
  };
  function worth(state, evs) {
    const s = { ...state, sources: state.sources.map(x => ({ ...x, ready: Math.min(x.ready, state.year) })), plants: state.plants.map(x => ({ ...x, ready: Math.min(x.ready, state.year) })) };
    let v = 0; for (const e of evs) { const y = evaluate(s, e); v += (y.score + Math.min(0, y.caf - y.annuities) / 100 + Math.min(600, y.caf) / 200) / evs.length; } return v;
  }
  function botTurn(state0, y, style, noise = () => 1) {
    const B = BOTS[style], evs = [...new Set([y.pair.find(isHard), 'panne'])], late = state0.total - state0.year;
    const turn = { choice: [], accept: [], actions: [], price: state0.price + clamp(B.price - state0.price, -.15, .15), renew: state0.money > 900 ? 2 : 1, prio: state0.prio, modes: {}, staff: { ...state0.staff } };
    y.files.forEach((f, n) => { let best = null; FILES[f].o.forEach((o, i) => { const s = clone(state0); applyFile(s, f, i); const v = worth(s, ['panne']) + (s.money - state0.money) / 170 + (s.yearly - state0.yearly) * Math.min(5, late) / 220 + (s.maxWorks - state0.maxWorks) * .6; if (!best || v > best.v) best = { v, i }; }); turn.choice[n] = best.i; });
    if (crew(state0) < 1) turn.staff.exploitation++; else if (state0.staff.travaux < 6 && state0.money > 600) turn.staff.travaux++; else if (state0.staff.usagers < 4 && state0.money > 1200) turn.staff.usagers++;
    for (const o of y.offers) if (o.k === 'town' && TOWNS.find(t => t.id === o.v).need < 1600 && !turn.accept.length) turn.accept.push(o.id);
    const st = clone(state0); begin(st, y, turn);
    const feed = (s, at, d) => {   // eau traitée : vers le réservoir du réseau le moins cher à atteindre, ou un réservoir à poser sur une conduite
      const net = components(s.pipes), g = net.get(TOWNS[0].at), go = ok => route(at, ok, (a, b) => townAt[b] ? 1e6 : s.trt.has(edgeKey(a, b)) ? 20 : edgeCost(a, b)), out = [];
      const old = go(i => net.get(i) === g && s.tanks.some(t => t.at === i)); if (old) out.push([{ t: 'pipe', p: old, d, b: 2 }]);
      const fresh = go(i => net.get(i) === g && !townAt[i] && !'RL'.includes(TERRAIN[i]) && !s.sources.some(x => x.at === i) && !s.plants.some(x => x.at === i)); if (fresh && (!old || fresh.length < old.length)) out.push([{ t: 'res', at: fresh.at(-1), v: 2 }, { t: 'pipe', p: fresh, d, b: 2 }]);
      return out.filter(x => !x.at(-1).p.some(i => townAt[i]));
    };
    const link = (s, at) => { const net = components(s.pipes), g = net.get(TOWNS[0].at); return route(at, i => net.get(i) === g, (a, b) => edgeCost(a, b) * ('W'.includes(TERRAIN[b]) ? 1.3 : 1)); };
    for (let step = 0; step < 9 && turn.actions.length < 11 && st.works < st.maxWorks; step++) {
      const base = worth(st, evs), net = components(st.pipes), g = net.get(TOWNS[0].at), plans = [], waiting = new Set(st.contracts.map(c => c.v));
      for (const t of TOWNS) if (net.get(t.at) !== g) { const p = link(st, t.at); if (p) plans.push([{ t: 'pipe', p, d: t.need > 1200 ? 3 : 2 }]); }
      const L = links(st), dia = c => c > 2700 ? 3 : c > 1000 ? 2 : 1, busy = i => townAt[i] || st.plants.some(p => p.at === i) || st.tanks.some(t => t.at === i), cheap = (a, b) => edgeCost(a, b);
      for (const type of B.kinds) {
        const T = TYPES[type], aq = i => aquiferOf({ type, at: i }), taken = i => st.sources.filter(s => aquiferOf(s) === aq(i)).reduce((a, s) => a + s.cap, 0);
        const sites = [...TERRAIN].map((_, i) => i).filter(i => siteOk(type, i) && !st.sources.some(s => s.at === i) && !busy(i))
          .map(i => [Math.min(...[...net.keys()].filter(x => net.get(x) === g).map(x => dist(x, i))) * 1.3 + (5 - classOf(rawWater(type, i, st.year))) * 1.6 + (aq(i) ? 4 * taken(i) / AQUIFERS[aq(i)].recharge : 0), i]).sort((a, b) => a[0] - b[0]).slice(0, 2);
        for (const [, i] of sites) for (const cap of [T.def, T.def / 2].map(c => Math.round(c / STEP) * STEP)) {
          const a = { t: 'src', k: type, at: i, cap };
          if (!T.raw) { for (const x of feed(st, i, dia(cap))) plans.push([a, ...x]); continue; }
          const f = plantFor(st, Object.fromEntries(Object.entries(rawWater(type, i, st.year)).map(([x, v]) => [x, v * 1.15])));
          // Nouvelle usine sur place, ou sur la case libre la plus proche du réseau.
          const h = plantOk(i) ? i : neighbors(i).filter(n => plantOk(n) && !busy(n) && !st.sources.some(s => s.at === n)).sort((a, b) => dist(a, TOWNS[0].at) - dist(b, TOWNS[0].at))[0];
          if (h !== undefined) for (const x of feed(st, h, dia(cap))) plans.push([a, { t: 'plant', at: h, f, cap }, ...(h === i ? [] : [{ t: 'pipe', p: [i, h], d: dia(cap), b: 1 }]), ...x]);
          // Ou bien amener l'eau brute à l'usine existante la plus proche, agrandie.
          const p = route(i, n => st.plants.some(x => x.at === n), (a, b) => townAt[b] ? 1e6 : cheap(a, b)), o = p && st.plants.find(x => x.at === p.at(-1));
          if (o && !p.some(n => townAt[n])) plans.push([a, { t: 'pipe', p, d: dia(cap), b: 1 }, { t: 'up', at: o.at, cap: Math.min(PLANT.max, o.cap + cap), f: o.f | f }]);
        }
      }
      for (const p of st.plants) {
        const q = inflow(st, p, L), f = q === null ? p.f : plantFor(st, q, p.f), more = p.cap + 1000; if (f !== p.f) plans.push([{ t: 'up', at: p.at, cap: p.cap, f }]);
        plans.push([{ t: 'up', at: p.at, cap: more, f }]);
        for (const s of L.feeds.get(p)) { const e = { t: 'ext', at: s.at, cap: Math.min(TYPES[s.type].max, s.cap + 1000) }; plans.push([e], [e, { t: 'up', at: p.at, cap: more, f }]); }
      }
      const tight = [...flow(st, { summer: true, dem: t => t.ete }).load].map(([n, q]) => n[0] === 'b' ? [n.slice(1), q, st.raw, 1] : n[0] === 't' ? [n.slice(1), q, st.trt, 2] : [n, q, st.pipes, 0]).filter(([e, q, m]) => q > SIZES[m.get(e)].cap * .97 && m.get(e) < 4).slice(0, 4);
      for (const [e, , m, b] of tight) plans.push([{ t: 'pipe', p: e.split('-').map(Number), d: m.get(e) + 1, ...(b ? { b } : {}) }]);
      const now = autonomy(st).towns, gain = v => [...net.keys()].filter(i => !st.sources.some(s => s.at === i) && !busy(i) && !'RL'.includes(TERRAIN[i]))
        .map(i => { const c = autonomy({ ...st, tanks: [...st.tanks, { at: i, v }] }).towns; return [TOWNS.reduce((s, t) => s + (Math.min(24, c[t.id]) - Math.min(24, now[t.id])) * t.pop, 0), i]; }).sort((a, b) => b[0] - a[0])[0];
      for (const v of [2, 3, 4]) { const g = gain(v); if (g && g[0] > 5000) plans.push([{ t: 'res', at: g[1], v }]); }
      plans.push([{ t: 'leak' }]);
      for (const s of st.sources) if (TYPES[s.type].raw) for (const m of [1, 2]) if (!s.acts.includes(MEASURES[m].key)) plans.push([{ t: 'prot', at: s.at, m }]);
      let win = null;
      for (const p of plans) {
        const s = clone(st), m = s.money; if (p.some(a => apply(s, a).error)) continue;
        // Raccorder ne rapporte parfois rien tant que l'eau manque : on crédite un peu la demande reliée.
        const town = p[0].t === 'pipe' && townAt[p[0].p[0]];
        const v = (worth(s, evs) - base + (town ? 1 + (waiting.has(town.id) ? 4 : 0) : 0)) / ((m - s.money) / 100 + 1.5) * noise();
        if (v > .03 && (!win || v > win.v)) win = { v, s, p };
      }
      if (!win) { const a = { t: 'loan', m: 1500, y: 20 }; if (late > 2 && !apply(st, a).error) { turn.actions.push(a); continue; } const b = { t: 'loan', m: 500, y: 20 }; if (late > 2 && !apply(st, b).error) { turn.actions.push(b); continue; } break; }
      Object.assign(st, win.s); turn.actions.push(...win.p);
    }
    let r = null; if (y.hit.some(isHard)) for (let n = 0; n < 4; n++) { const v = evaluate(st, y.hit, n), w = v.score - v.respCost / 250; if (!r || w > r.w) r = { w, n }; }
    turn.resp = r ? r.n : 0;
    return turn;
  }
  function* botGame(season, style, noise) {
    const cal = schedule(season.seed, season.total), st = initial(season), turns = [];
    for (const y of cal) { const t = botTurn(st, y, style, noise); turns.push(t); takeTurn(st, y, t); endYear(st, y.hit, t.resp); yield turns; }
  }

  const api = { COLS, ROWS, KM, TERRAIN, ALT, TOWNS, townAt, TYPES, STAGES, ALL, PLANTS, PLANT, STEP, NEIGHBOUR, GRADE, COST, SIZES, TANKS, RENEW, AID, AID_PRICE, PRICE, LOANS, TEAMS, AQUIFERS, LEVELS, MODES, WEIGHTS, EVENTS, RESPONSES, RULES, FILES, BOTS, RIVER,
    id, rc, neighbors, dist, edgeKey, siteOk, rawWater, newWater, pressures, age, classOf, paramClass, worst, mix, PARAMS, MEASURES, HOURS, FULL, RIVER_LOW, supply, autonomy, duration, grade, plantOk, plantFor, plantCost, srcCost, extCost, upCost, limit, treat, links, inflow, outflow, aquiferOf, capacity, need, cover, PEAK, crew, crewNeed, km, streets, components, routes, route, pathCost, edgeCost, onNetwork, isHard, debt, annuity, trust, aidOk, priceRange, clone,
    initial, check, apply, begin, applyFile, takeTurn, evaluate, flow, endYear, schedule, pending, play, seasonScores, contractText, contractDone, botTurn, botGame };
  globalThis.Eau = api;
  if (typeof module !== 'undefined') module.exports = api;
})();
