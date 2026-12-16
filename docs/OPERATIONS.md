# Cadence, quotas et reprise après incident

## Audit du Worker déployé

Le 16 décembre 2026, l’inspection en lecture seule du Worker et de D1 a confirmé les éléments suivants.

| Valeur signalée | Origine vérifiée |
| --- | --- |
| 48 recherches par jour | Constante interne `SOURCE_LIMIT` du Worker déployé. Ce compteur inclut les requêtes vers robots.txt et les ressources. |
| 300 appels Gmail par jour | Constante interne du Worker déployé. |
| 5 premiers contacts et 10 envois | Paramètres D1 actifs et contrôles internes des places réservées par jour. |
| 24 cycles de sourcing par jour | Cron `15 * * * *` et paramètre D1 `continuous=1`. Le Worker vérifie Gmail toutes les 30 minutes. Deux autres crons exécutent les rapports et la livraison de notifications. |
| Reprise fixe après 24 h | Le Worker initialise un délai d’un jour et le remplace si Retry-After est exploitable. Les deux lignes D1 étaient en erreur 429 avec un écart de 1 440 minutes. Le délai enregistré précède de moins d’une seconde l’heure exacte de la tentative suivante calculée à partir de `last_at`, ce qui concorde avec le délai initialisé au début du cycle. L’en-tête HTTP original n’est pas journalisé. |

Le connecteur français a répondu HTTP 200 à un échantillon de requête lu depuis le poste Cloud. Le motif du premier 429 reste indéterminé. Le code déployé prend un verrou global de sourcing et évite de répéter un appel vers le même hôte à l’intérieur d’un cycle en échec. Les deux sources françaises partagent leur hôte. Chacune a enregistré trois tentatives, et leurs dernières erreurs étaient espacées de neuf heures. Ces données ne démontrent ni des appels simultanés ni un dépassement de débit imputable à cette instance.

## Écart entre Git et production

La base de cette branche est le dernier code source local disponible, au commit `b415514`. Le dépôt distant consulté ne publiait que le commit d’initialisation. Le Worker en production contient des fonctionnalités supplémentaires, dont les notifications push, le suivi des pièces jointes Gmail, la gestion d’envois mis en attente et les registres européens. D1 contient neuf migrations, dont cinq absentes du dépôt. Le bundle Worker exporté a permis l’audit des règles exécutées. Le code source frontend courant et les migrations 0005 à 0009 restent à récupérer.

Cette branche sert à valider les changements isolément. L’intégration en production nécessite d’abord l’historique source correspondant au Worker et aux assets déployés, puis le report de ces changements et les tests sur une copie de la base actuelle. Les numéros 0010 et 0011 évitent la collision de noms avec les migrations détectées.

## Réglages et capacité

- Le sourcing a jusqu’à 96 créneaux par jour. La messagerie a jusqu’à 96 créneaux décalés d’une minute. Les intervalles se règlent depuis les paramètres. Les créneaux utilisent un identifiant par minute et un verrou par tâche.
- Le plafond initial couvre 300 requêtes HTTP de sourcing. Il est réglable jusqu’à 1 000. Le moteur traite une source par invocation, pour un maximum théorique de 192 requêtes sur 96 cycles avec deux requêtes par source. Avec des robots.txt en cache ou le registre, le débit est souvent d’une requête par cycle. Mesurez les ressources et le débit des sources avant d’augmenter le parallélisme.
- Les recherches utilisent ETag et un cache de robots.txt de 24 h. Le registre conserve une pagination bornée à trois pages par requête et intercale ces pages avec de nouvelles recherches. Le moteur favorise les sources commerciales françaises déclarées, avec un créneau périodique d’exploration.
- HTTP 429 et 503 suspendent les sources du même hôte. Retry-After accepte les secondes et les dates HTTP. En l’absence d’indication exploitable, le délai est exponentiel, à partir de 15 minutes, avec un décalage aléatoire. L’interface montre la première date de reprise possible. La prochaine exécution dépend du calendrier et des autres sources prêtes.
- La messagerie comptabilise chaque requête Gmail côté application, avec un plafond initial de 1 000 opérations par jour. Un identifiant d’historique permet de lire uniquement les métadonnées des fils CRM inchangés. Le parcours des fils reste borné et les relances vérifient leur fil avant envoi.
- Chaque cycle Gmail transmet au plus un message, dans une fenêtre de 9 h à 17 h locale pour la prospection. Cela représente au plus 32 créneaux par jour pour des destinataires dans un même fuseau avec la cadence par défaut. Les paliers 10/20, 20/40, 30/60 et 50/100 sont des plafonds configurables. Ils nécessitent une revue explicite, un test Gmail réussi et l’absence d’incidents bloquants. Les rejets observés sont disponibles dans le CRM. Le classement en spam reste inconnu.
- Les compteurs de sourcing et de messagerie reviennent à zéro à minuit UTC. Les envois reviennent à zéro à minuit, heure de Paris. Les tentatives incertaines occupent une place jusqu’à rapprochement. La simulation bloque les transmissions, y compris les tests, tout en laissant la production de brouillons active.

## Services vérifiés au 16 décembre 2026

| Service | Limites et vérifications |
| --- | --- |
| Workers Free | 100 000 requêtes dynamiques par jour, 10 ms de CPU par exécution HTTP ou cron, 50 sous-requêtes externes par exécution, 5 déclencheurs cron par compte. Vérifié dans la documentation officielle publiée sur GitHub. [Documentation Workers](https://developers.cloudflare.com/workers/platform/limits/) |
| D1 Free | 5 millions de lignes lues et 100 000 lignes écrites par jour, 500 Mo par base, 5 Go par compte et 50 requêtes D1 par exécution. Les index peuvent augmenter les écritures comptabilisées. Vérifié dans la documentation officielle publiée sur GitHub. [Tarifs D1](https://developers.cloudflare.com/d1/platform/pricing/) · [Limites D1](https://developers.cloudflare.com/d1/platform/limits/) |
| Gmail API | 15 000 unités/minute par utilisateur et 1 200 000 par projet. À titre d’exemple, `threads.get` coûte 10 unités et `messages.send` 100 unités. La boîte Gmail applique des limites d’envoi et des règles anti-abus distinctes. [Quota par méthode](https://developers.google.com/workspace/gmail/api/reference/quota) · [Limites Gmail](https://support.google.com/mail/answer/22839) |
| Annuaire des Entreprises | Fiche publique et échantillon de recherche vérifiés. Respect des limites publiées et de Retry-After pour chaque hôte. Le registre apporte l’identité juridique. Les sites, catalogues et sources commerciales apportent les preuves d’offre. [Fiche publique](https://www.data.gouv.fr/dataservices/api-recherche-dentreprises/) |

La facturation réelle dépend de la configuration Cloudflare du compte. L’interface indique une cible de 0 € et l’absence de vérification du montant réel. Le code nécessite uniquement Workers Free et D1 Free, des sources autorisées et, pour la messagerie, un compte Gmail compatible avec le projet OAuth. [Services et conditions](../FREE_STACK.md)

## Données et opportunités

Les migrations sont additives. Les données restent dans la même base. Le nouveau score lit les marques actives, les éléments saisis dans la fiche et les lots confirmés. Un tarif sur demande reste une information à compléter. Le score de confiance et le risque existants restent visibles dans la fiche. Le seuil des premiers contacts démarre à zéro pour conserver les règles d’éligibilité précédentes.

Les connecteurs HTML, RSS, sitemap et annuaire JSON sont réutilisés. Aucun domaine commercial tiers n’a été activé. Chaque nouveau domaine nécessite une autorisation de collecte documentée et l’ajout dans `SOURCE_HOSTS`. La récupération automatique des pièces jointes Gmail et l’import de catalogues scannés restent à développer. [Sources](SOURCES.md) · [Gmail OAuth](GMAIL.md)
