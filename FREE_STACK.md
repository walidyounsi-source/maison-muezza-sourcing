# Pile à 0 € et limites d’exploitation

État documentaire au **13 décembre 2026**. Les pages officielles Workers, D1 et Cron ont été consultées depuis les sources publiées par Cloudflare sur GitHub. Les pages contractuelles Cloudflare, les pages d’aide Google et l’API française ont été refusées par le proxy de cette instance. Les liens ci-dessous permettent de vérifier les conditions et l’éligibilité du compte avant toute activation réelle. Seulement utiliser une offre sans carte, abonnement, essai ou dépassement payant.

| Service | Offre retenue et plafonds | Garde-fou |
| --- | --- | --- |
| Cloudflare Workers + Assets | Workers Free, 100 000 requêtes dynamiques/jour, 10 ms CPU par invocation Free et 5 déclencheurs cron par compte. | Conserver le plan Workers Free. Trois règles cron, travail fractionné, un seul connecteur HTTP par cycle, 24 requêtes source/jour. [Limites](https://developers.cloudflare.com/workers/platform/limits/) |
| Cloudflare D1 | D1 sur Workers Free, 5 M lectures et 100 000 écritures de lignes/jour selon la grille Free, jusqu’à 500 Mo par base et 5 Go par compte. 50 requêtes D1 par invocation Free. | Une seule base privée et lots bornés. Le plan Free rejette les opérations au plafond. Le tableau de bord mesure les actions internes, pas les métriques exactes du compte D1. [Tarifs](https://developers.cloudflare.com/d1/platform/pricing/) · [Limites](https://developers.cloudflare.com/d1/platform/limits/) |
| Gmail API | Gmail existant, OAuth 2.0. Quotas de référence Google en unités par minute : 1 200 000 par projet et 15 000 par utilisateur. Les limites de la boîte Gmail et les politiques anti-abus s’appliquent en plus. | 300 appels API, 5 nouveaux destinataires professionnels, 10 messages et 2 tests au maximum par jour. Connexion et autorisation explicite. Les erreurs d’authentification ou de livraison suspendent les envois. [Quota API](https://developers.google.com/workspace/gmail/api/reference/quota) · [Règles Gmail](https://support.google.com/mail/answer/1366858) |
| Annuaire des Entreprises | API de recherche publique française, sans compte dans le mode public. Le code officiel et sa documentation sont consultables sur GitHub. | Activation séparée, requêtes espacées, respect de Retry-After. Une erreur de quota reporte la source. Vérifier la licence de chaque jeu et les règles liées aux données personnelles. [Documentation officielle](https://github.com/annuaire-entreprises-data-gouv-fr/search-api) · [Fiche API](https://www.data.gouv.fr/dataservices/api-recherche-dentreprises/) |
| GitHub | Dépôt de code existant. | Aucune exécution planifiée via GitHub Actions et aucun achat. [Conditions des produits GitHub](https://docs.github.com/en/site-policy/github-terms/github-terms-for-additional-products-and-features) |
| Outils locaux | React, Vite, TypeScript, PDF.js, Papa Parse et read-excel-file. Fonts Inter et Playfair Display sous SIL OFL, licences livrées. | Lecture et extraction locales dans le navigateur. Aucun appel à un modèle IA, aucun serveur d’OCR et aucune API de change. [NPM](https://www.npmjs.com/policies/terms) |

## Conditions avant activation

Vérifiez que Workers Free et D1 sont disponibles pour votre compte et que l’usage professionnel respecte les conditions Cloudflare. Consultez les paramètres Billing et conservez l’offre **Workers Free**. Une alerte budgétaire n’empêche pas une facturation. Si un écran exige une carte, une offre payante ou l’activation de la facturation, interrompez l’installation et utilisez le mode local. [Conditions Cloudflare](https://www.cloudflare.com/terms/)

Vérifiez les règles Google de votre projet OAuth et de la boîte Gmail, ainsi que l’autorisation d’utiliser les sources pour du sourcing professionnel. Si la vérification OAuth ne peut pas être obtenue dans la contrainte de 0 €, conservez le mode manuel. [Règles des données utilisateur Google](https://developers.google.com/terms/api-services-user-data-policy)

## Limites du fonctionnement gratuit

- Les limites de CPU, stockage et trafic dépendent du compte et de la plateforme. L’état d’un déploiement réel et sa tenue sous charge restent à tester après autorisation.
- La recherche internationale utilise les flux autorisés que l’administrateur configure. Les requêtes proposées sont utilisables manuellement. Aucun accès à un moteur généraliste n’est inclus.
- L’application gère une organisation par instance et par base. Un autre client doit recevoir son propre Worker, sa propre base et ses propres secrets.
- L’extraction CSV/XLSX attend des en-têtes reconnus et prend jusqu’à 100 lignes par document. Les PDF fournissent le texte des huit premières pages. Les PDF scannés, tableaux complexes, anciens fichiers XLS et annexes Gmail nécessitent une intervention manuelle.
- L’envoi peut être retardé par l’horaire du destinataire, le quota, un incident, la taille du lot contrôlé ou l’indisponibilité d’un service. Aucun engagement de disponibilité permanente.
