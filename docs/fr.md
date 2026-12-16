# Harman Luxury Audio

Pilotez les streamers réseau **Harman Luxury Audio** — **Arcam Radia ST5 /
ST60**, et les streamers **JBL Synthesis** et **Mark Levinson** de la même
plateforme — depuis Gladys, **100 % en local** : ce qui joue, volume,
sourdine, lecture / pause / suivant, aléatoire et répétition, marche et veille.

> Cette intégration n'est affiliée ni à Harman, ni à Arcam, JBL ou Mark
> Levinson. **Développée sans le matériel : vos retours sont les bienvenus.**
> Elle suit l'API locale que partagent ces streamers (StreamUnlimited
> StreamSDK), telle que l'intégration Home Assistant la lit, et des réponses
> réelles enregistrées sur un autre appareil StreamSDK ; dites-nous ce qui
> marche et ce qui ne marche pas sur votre modèle.

## Présentation

L'intégration parle à chaque streamer par son API JSON locale
(`https://<adresse>/api`, un certificat que le streamer signe lui-même). Elle
n'a besoin d'aucun compte ni d'aucun cloud.

Devraient fonctionner : Arcam Radia ST5 et ST60 (les modèles sur lesquels
l'intégration Home Assistant a été faite), les streamers JBL Synthesis et Mark
Levinson de la même plateforme Harman Luxury Audio. D'autres appareils
StreamSDK (Hegel, par exemple) répondent en général à la même API : ils sont
trouvés aussi.

**À ne pas confondre avec** l'intégration Harman Kardon (`gladys-harman-kardon`),
qui pilote les amplis audio-vidéo Harman Kardon par un autre protocole.

## Prérequis

- Gladys Assistant **5.3.0** ou plus récent (widget Musique de Gladys 5.3).
- Le streamer sur le même réseau que Gladys, ou joignable depuis lui (une
  adresse fixe aide quand il est sur un autre réseau).

## Configuration

### Trouver les streamers

Ouvrez l'onglet **Découverte** de l'intégration : les streamers qui répondent
sur votre réseau (SSDP, comme Home Assistant les trouve) sont listés ; ajoutez
ceux que vous voulez. L'action **Rechercher les streamers** fait de même et dit
ce qui a répondu.

### Champs de configuration

- **Adresses des streamers (facultatif)** : adresses IP ou noms d'hôte,
  séparés par des virgules, pour un streamer que la découverte n'atteint pas
  (VLAN, autre sous-réseau).
- **Langue des noms et messages** : noms des fonctionnalités des streamers
  ajoutés à partir de maintenant (Gladys les garde une fois ajoutés), et
  messages des commandes et des scènes. Français par défaut.

### Actions

- **Rechercher les streamers** : cherche sur le réseau maintenant et liste les
  streamers. Elle échoue (en rouge) quand rien ne répond, ou qu'une adresse
  configurée reste muette.
- **Tester une adresse** : interroge une adresse et dit quel streamer y répond.

## Ce que fait chaque streamer

### Lecture et volume

- **État de lecture** : en lecture, en pause, arrêté (ou en chargement) ;
  modifiable : lecture, pause, arrêt.
- **Lecture**, **Pause**, **Précédent**, **Suivant** : des boutons pour les
  scènes.
- **Volume** en pourcentage (la plage propre au streamer, 0 à 99 sur un Arcam,
  est convertie dans les deux sens), **Sourdine**.
- **Position** (modifiable : un saut), **Aléatoire**, **Répétition** (non,
  tout, un morceau) — quand la source les permet.

C'est la source en cours qui décide de ce qui se fait par le réseau, comme
dans la page web du streamer : **l'arrêt marche toujours** ; une radio en
direct n'a pas de pause, la pause l'arrête donc ; un flux en pause reprend
(Spotify Connect par sa propre reprise) ; **passer au suivant est souvent
réservé à l'application qui joue** (Spotify Connect, AirPlay). Gladys le dit
quand une commande n'est pas permise, au lieu de faire semblant. Rien à
reprendre après un arrêt : lancez la musique depuis l'application.

### Marche et veille

**Marche / veille** indique si le streamer est allumé ou en veille réseau. La
modifier demande au streamer de se réveiller ou de se mettre en veille ;
certains micrologiciels le refusent (l'intégration Home Assistant l'a trouvé en
lecture seule sur son ST5) : Gladys le dit alors, utilisez la télécommande.

### Titres et source

**Titre**, **Artiste**, **Album**, **Pochette**, **Durée**, et **Source** : le
service qui joue (Spotify, AirPlay, Chromecast, TIDAL, radio Internet...).
Rien de chargé, ou en veille : les textes sont vidés.

## Lecteur Musique de Gladys 5.3

Ajoutez le widget **Musique** de Gladys à un tableau de bord et choisissez le
streamer : il affiche la pochette, le titre, l'artiste et l'album, la barre de
progression, et les commandes lecture / pause / suivant / précédent,
aléatoire, répétition, sourdine et volume. Une radio en direct n'a pas de
durée : la barre affiche « direct ». Pas de navigation, de file d'attente ni
de recherche : l'API StreamSDK utilisée ici ne les offre pas.

## Widget

Le widget **Harman Luxury** de l'intégration montre ce que joue un streamer,
son état, sa source et son volume en direct, avec les boutons précédent,
lecture/pause, suivant et sourdine (chaque groupe se masque dans les réglages
du widget). En veille, il propose **Allumer**. Il affiche le nom donné dans
Gladys.

## Déclencheurs de scène

- **Harman Luxury : nouveau morceau** : un streamer commence un autre morceau
  (ou une radio affiche une autre chanson). Variables : streamer, titre,
  artiste, album, source. Pause et reprise ne le déclenchent pas, ni le premier morceau vu après le
  démarrage de l'intégration.
- **Harman Luxury : source changée** : un streamer joue depuis une autre source
  (Spotify après AirPlay, la radio après Spotify...). Variables : streamer,
  nouvelle source, source précédente.

Lancer ou arrêter la lecture et la veille sont des états de l'appareil :
utilisez les fonctionnalités **État de lecture** et **Marche / veille** dans
les déclencheurs de scène de Gladys.

## Action de scène

**Faire varier le volume Harman Luxury** : amène le volume à un niveau
progressivement, en 0 à 90 secondes (deux pas par seconde au plus), en
retirant d'abord la sourdine. Un volume réglé à la main entre-temps arrête la
variation.

## Exemples de scènes

- Réveil : à 7 h, faire passer le streamer de la chambre de 5 à 35 en 90
  secondes.
- Coucher : à 23 h, baisser le salon à 0 en 60 secondes, puis mettre son état
  de lecture à « arrêté ».
- Quand AirPlay démarre sur le streamer (source changée), allumer la prise de
  l'ampli.

## Actualisation et trafic réseau

L'intégration interroge elle-même chaque streamer ajouté : toutes les 5
secondes pendant la lecture, toutes les 15 secondes sinon, toutes les 30
secondes en veille, chaque minute tant qu'il ne répond pas, et deux fois juste
après une commande. Une lecture, c'est environ six petites requêtes sur votre
réseau local, une à la fois. Rien ne sort de votre réseau, sauf les pochettes
des services de streaming, lues sur leurs serveurs.

## Dépannage

- **Rien dans Découverte** : lancez **Tester une adresse** avec l'adresse IP du
  streamer (son application ou votre box l'indique), puis ajoutez-la dans la
  configuration.
- **« Ne répond pas »** : vérifiez que le streamer est branché et sur le
  réseau ; en veille profonde (pas la veille réseau), il ne répond pas du tout.
- **« ... ne permet pas cette commande »** : Spotify Connect, AirPlay et
  d'autres sources réservent le passage au suivant (et plus) à leur application ;
  passez par leur application.
- **Plus de détails** : réglez `LOG_LEVEL=debug` sur l'intégration.

## Limites

- Développée sans le matériel, d'après l'intégration Home Assistant et les
  réponses enregistrées d'un autre appareil StreamSDK : dites-nous ce que vous
  voyez.
- Pas de choix d'entrée (l'API utilisée ici ne donne pas la liste des
  entrées), ni navigation, file d'attente ou recherche.
- Marche / veille par le réseau selon le micrologiciel.
- Une pochette plus grande que ce que le cœur accepte (300 Ko) est réduite
  dans l'intégration.
