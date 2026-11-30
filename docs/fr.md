# Ametis Amiens

Les prochains bus du réseau **Ametis** (Amiens Métropole) dans Gladys : temps d'attente à vos arrêts, retards, suppressions et alertes trafic.

L'intégration lit les **données ouvertes** du réseau publiées sur [transport.data.gouv.fr](https://transport.data.gouv.fr/datasets/ametis) (Licence Ouverte 2.0) : les horaires théoriques (GTFS), corrigés par le temps réel (GTFS-RT). Pas de compte, pas de clé d'API. Les horaires sont téléchargés une fois par jour et gardés dans le volume `/data` du conteneur ; le temps réel est lu à chaque rafraîchissement.

## Installation

1. Dans Gladys, ouvrez **Intégrations**, puis le store des intégrations externes.
2. Cherchez **Ametis Amiens** et cliquez sur **Installer**.
3. Attendez le démarrage du conteneur : l'intégration apparaît dans la liste.

## Configuration

1. Dans l'onglet **Configuration**, utilisez l'action **Trouver un arrêt** : tapez un nom (« Gare du Nord », « Hôtel de Ville »…). Chaque quai est listé avec son **code**, ses lignes et ses destinations. Un arrêt est un quai, donc un **sens de circulation** : choisissez celui qui part dans la bonne direction.
2. Saisissez les codes dans le champ **Arrêts**, séparés par des virgules (ex. `1045, 128`).
3. Facultatif :
   - **Lignes** : ne garder que certaines lignes (ex. `N1, N2`) ; vide = toutes ;
   - **Annonce « bus imminent »** : nombre de minutes avant le passage pour le déclencheur « Bus imminent » (5 par défaut) ;
   - **Seuil de retard** : retard à partir duquel le déclencheur « Bus en retard » se déclenche (5 minutes par défaut) ;
   - **Intervalle de rafraîchissement** : de 30 à 600 secondes (60 par défaut).
4. Enregistrez. L'action **Tester les données Ametis** vérifie que les données sont joignables. Un code d'arrêt inconnu est signalé dans l'état de connexion.

## Appareils

Allez dans **Découverte** pour ajouter les appareils :

- **un appareil par arrêt suivi** (« Ametis Gare du Nord quai A (1045) ») :
  - _Next departure_ : minutes avant le prochain bus ;
  - _Next line_ : ligne et destination du prochain bus (ex. `N1 → ETOUVIE`) ;
  - _Delay of the next departure_ : son retard en minutes (négatif s'il est en avance) ;
  - _Following departure_ : minutes avant le bus suivant ;
  - _Next departures_ : les trois prochains passages en une ligne de texte ;
- **Ametis network** : nombre d'alertes trafic en cours et titre de la dernière.

Les bus supprimés sont ignorés dans ces valeurs. Les passages sans donnée temps réel sont donnés à l'heure théorique.

## Scènes et tableaux de bord

### Déclencheurs

- **Bus imminent** : un bus passe à un arrêt suivi dans le nombre de minutes configuré. Variables : arrêt, ligne, destination, minutes, heure de passage, retard.
- **Bus en retard** : un bus a au moins le retard configuré. Variables : arrêt, ligne, destination, retard, heure de passage, heure théorique.
- **Bus supprimé** : une course est supprimée, ou le bus ne desservira pas l'arrêt. Variables : arrêt, ligne, destination, heure théorique.
- **Nouvelle alerte trafic** : Ametis publie une nouvelle perturbation. Variables : ligne, titre, description, lignes concernées, effet (`detour`, `no_service`…). Les alertes déjà en cours au démarrage de l'intégration ne déclenchent rien.

Chaque déclencheur se filtre par **arrêt** et par **ligne**, et ne se déclenche qu'**une fois par passage**.

### Actions

- **Actualiser les passages** : relit le temps réel tout de suite. Sorties : nombre de passages à venir, nombre d'alertes.
- **Obtenir le prochain bus** : pour un arrêt (et une ligne, facultatif), renvoie ligne, destination, minutes, retard, heure, et une **phrase toute prête** dans la langue choisie (« Ligne N1 vers ETOUVIE dans 4 min (17:32) »), à envoyer par message ou à faire lire par une enceinte.

Exemple : « tous les jours de semaine à 7 h 40, obtenir le prochain bus à mon arrêt, puis m'envoyer la phrase ».

### Widget

**Prochains bus** : les prochains passages (ligne, destination, heure, retard, suppression) d'un arrêt choisi ou de tous les arrêts suivis, le temps d'attente du prochain bus, la dernière alerte trafic et un bouton **Actualiser**.

## Aide

Une question, un problème ? Demandez sur le [forum de la communauté Gladys](https://community.gladysassistant.com) ou ouvrez une issue sur le [dépôt GitHub](https://github.com/prohand/gladys-ametis-amiens/issues).
