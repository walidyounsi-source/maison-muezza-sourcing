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
      "products": [
        {"name": "Produit publié", "brand": "Nuxe", "reference": "SKU-01", "category": "Soin"}
      ]
    }
  ]
}
```

Le flux peut renvoyer les mêmes données à chaque lecture ou prendre en charge les paramètres `q`, `country` et `language`. Pour le second cas, ajouter `muezza_search=1` à l’URL configurée. Le robot retire ce marqueur local et utilise à chaque cycle une requête sélectionnée à partir des marques, gammes et pays. Les pays sont des codes ISO. Les adresses trouvées dans un annuaire tiers nécessitent une vérification humaine avant toute sollicitation.

Les règles privilégient les sources déjà utiles et réservent régulièrement un cycle à l’exploration. Une source sans fournisseur exploitable peut encore apporter des pistes. Un produit ou une marque observée via données structurées apparaît dans **Marques et produits**, avec sa provenance. Les formats existants en catalogue public ne prouvent aucun stock.

## Suivi des fournisseurs

Après la migration 0008, la veille par défaut démarre toutes les deux heures à la minute 15 UTC. Les options un ou deux cycles quotidiens restent disponibles. ENABLE_EU_REGISTRY permet les requêtes des connecteurs publics [Brønnøysundregistrene](https://data.brreg.no/enhetsregisteret/api/enheter) et [PRH](https://avoindata.prh.fi/opendata-ytj-api/v3/companies). Les filtres de pays et la suspension par source restent applicables. Un échec permet une tentative sur un autre hôte. Les fiches de registre restent à vérifier, sans déduction de coordonnées.

Dans Sourcing → Sources, distinguer les flux interrogés automatiquement et les liens de preuve associés aux fiches, accessibles via la recherche et la pagination. Les liens ne donnent aucune autorisation de collecte automatique. Le bouton indique la progression et le résultat ou le motif du report.
