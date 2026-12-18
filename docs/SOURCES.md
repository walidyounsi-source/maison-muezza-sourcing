# Sources de recherche

Activer chaque source seulement si l’accès automatisé et la réutilisation professionnelle sont autorisés. Les sources ci-dessous comprennent un connecteur public configuré et des catégories de sources candidates à vérifier auprès de leurs éditeurs.

| Source | Usage |
| --- | --- |
| [Annuaire des Entreprises](https://www.data.gouv.fr/dataservices/api-recherche-dentreprises/) | Découverte en France sur les codes d’activité 46.45Z et 20.42Z avec un flux dédié aux lots et au déstockage. Activer via `ENABLE_FR_REGISTRY=1`. |
| [Portefeuille officiel L’Oréal](https://www.loreal.com/fr/nos-marques/) | Référence pour vérifier et ajouter des marques avec une URL probante. Les marques initiales du cahier des charges sont des cibles et les autres marques restent à confirmer auprès de la source officielle. |
| Listes d’exposants, distributeurs, annuaires professionnels | URL HTTPS manuelle ou HTML structuré après validation des conditions de la source. Un lien extrait reste une piste. |
| Flux RSS/Atom et sitemaps publics | Le connecteur repère les URL publiées. Pour consulter une URL découverte dans un cycle ultérieur, qualifier la piste et autoriser la source dans l’interface. |
| JSON partenaire ou export public autorisé | Connecteur `directory`, avec provenance et structure décrites ci-dessous. |
| Recommandations et imports CSV | Ajouter la piste depuis son URL ou importer un CSV. Les recommandations reconnues dans les réponses des fils Gmail produisent des pistes à vérifier. |

Aucun accès automatisé à Google Search et aucun contournement des CAPTCHA. Les sources HTTP externes sont limitées aux hôtes exacts de `SOURCE_HOSTS`, utilisent HTTPS et refusent les redirections. Les sources HTML, RSS, sitemap et JSON consultent `robots.txt` et se mettent en attente si un délai empêche le parcours. La lecture de la source suit des seuils de taille, de durée, de fréquence et de quota. L’API officielle de registre suit le contrat d’accès de son API.

## Exemple de flux annuaire JSON

```json
{
  "suppliers": [
    {
      "name": "Exemple de structure",
      "website": "https://supplier.example.org/",
      "country": "IT",
      "category": "Grossiste",
      "brands": "Nuxe",
      "description": "Extrait factuel de la source",
      "lots": [
        {"name": "Lot mixte hors catalogue", "url": "https://supplier.example.org/lots/01", "description": "Ancienne collection, disponibilité à confirmer"}
      ],
      "products": [
        {"name": "Produit publié", "brand": "Nuxe", "reference": "SKU-01", "category": "Soin"}
      ]
    }
  ]
}
```

Le flux peut renvoyer les mêmes données à chaque lecture ou prendre en charge les paramètres `q`, `country` et `language`. Pour le second cas, ajouter `muezza_search=1` à l’URL configurée. Le robot retire ce marqueur local et utilise à chaque cycle une requête sélectionnée à partir des marques, gammes et pays. Les pays sont des codes ISO. Les adresses trouvées dans un annuaire tiers nécessitent une vérification humaine avant toute sollicitation.

Les règles privilégient les sources déjà utiles et réservent régulièrement un cycle à l’exploration. Une source sans fournisseur exploitable peut encore apporter des pistes. Un produit ou une marque observée via données structurées apparaît dans **Marques et produits**, avec sa provenance. Les formats existants en catalogue public ne prouvent aucun stock.

La rubrique **Lots spécifiques** filtre les pistes issues des flux autorisés et des saisies manuelles. Elle conserve le texte, la date de collecte, l’URL de l’offre et la source du flux. Les requêtes des annuaires compatibles alternent entre fournisseurs et lots. Elles couvrent notamment les surstocks, les fins de série, les miniatures, les formats voyage et hôteliers, les coffrets, les changements d’emballage et les lots mixtes. Les mentions « testeur », « échantillon » et « ne peut pas être vendu » déclenchent un signal de restriction. Une mention favorable dans une annonce reste à confirmer avec les justificatifs de traçabilité, d’origine et de revente.

## Suivi des fournisseurs

Après la migration 0008, la veille par défaut démarre toutes les deux heures à la minute 15 UTC. Les options un ou deux cycles quotidiens restent disponibles. ENABLE_EU_REGISTRY permet les requêtes des connecteurs publics [Brønnøysundregistrene](https://data.brreg.no/enhetsregisteret/api/enheter) et [PRH](https://avoindata.prh.fi/opendata-ytj-api/v3/companies). Les filtres de pays et la suspension par source restent applicables. Un échec permet une tentative sur un autre hôte. Les fiches de registre restent à vérifier, sans déduction de coordonnées.

Dans Sourcing → Sources, distinguer les flux interrogés automatiquement et les liens de preuve associés aux fiches, accessibles via la recherche et la pagination. Les liens ne donnent aucune autorisation de collecte automatique. Le bouton indique la progression et le résultat ou le motif du report.

## Vérification et scores fournisseur

Dans la fiche **Vérification**, contrôler un SIREN ou SIRET par l’Annuaire des Entreprises lorsque le connecteur français est activé. Les réponses exactes des registres configurés alimentent aussi les preuves pendant la découverte. Les contrôles officiels français arrivant à échéance peuvent être repris dans les cycles disponibles, avec le quota et le délai de reprise du connecteur. Un échec ou une absence de correspondance donne un état « Non vérifié ». Une entreprise active dans un registre n’atteste ni son domaine Internet ni la propriété de ses stocks.

Documenter manuellement la TVA, les mentions légales et l’ancienneté, le domaine de contact, Trustpilot, Google Reviews, les références B2B, les livraisons, les litiges, l’authenticité et les signalements. Saisir un lien et la date du fait pour toute validation ou alerte. Les avis récents et récurrents pèsent davantage dans le risque. Une source absente ou inaccessible ne crée pas de risque de fraude. Les preuves positives expirent après 180 jours ou si les données associées changent. Les alertes exigent une réévaluation explicite.

La pertinence commerciale combine les marques, le prix et les lots confirmés, le minimum, la livraison, la récurrence et l’activité. La confiance repose sur les preuves en cours de validité. Le risque combine les restrictions existantes et les observations documentées. Le filtre **À vérifier** isole les fiches qui demandent un contrôle manuel. Les envois autonomes attendent une immatriculation et un contact vérifiés, avec les protections existantes. Un signalement critique requiert une décision Admin et bloque tout envoi tant qu’il reste actif.
