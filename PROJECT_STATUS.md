# Maison Muezza Sourcing — intégration de la version récupérée

## Références

- Déploiement source du 15 décembre 2026 à 23 h 18, heure de Paris. L’archive anonymisée `muezza.zip` porte la référence `28ba6db16beb9167c006deb6f5c4ca3da21ac3b6`. Le ZIP contient les fichiers et les neuf migrations, sans objets Git, secrets, export D1 ni données personnelles.
- Import local de l’archive au commit `92d978f`, sur `integration/cloudflare-production`. Optimisations reportées depuis `da24727` et `5ea3086`. La branche est locale. La PR brouillon #1 montre toujours la branche d’optimisation antérieure.

## Intégration et vérifications

- Conservation du téléchargement Gmail et de l’import de catalogues, des envois mis en attente, des notifications push et des registres européens.
- Quotas et créneaux, refroidissement 429 par domaine, critères de qualification automatique, informations système et accès manuel aux sources commerciales intégrés. Les créneaux supplémentaires restent désactivés par défaut.
- 29 tests réussis, contrôle TypeScript, ESLint, build Vite et compilation Wrangler à blanc. Vérification des quatre compteurs et de leurs infobulles sur ordinateur, tablette et mobile, en clair et sombre.
- Les onze migrations passent sous D1 local. Les migrations 0010 et 0011 conservent les colonnes d’origine des 31 tables dans un scénario peuplé de données fictives. Les contrôles d’intégrité et les clés étrangères passent. Les migrations 0001 à 0009 ont été conservées à l’identique de l’archive.

## Coordination GitHub, Codex et Cloudflare

Le dépôt GitHub actuel reste public à la demande du propriétaire pour le partage avec sa sœur. La version active du Worker utilise D1 `muezza` avec les migrations 0001 à 0009. Les 214 colonnes de la base publiée correspondent au schéma des neuf migrations récupérées. Les accès API à la facturation et aux déclencheurs de build ont répondu HTTP 403. [Références et points de validation](docs/PILOTAGE.md)

## Reprise suivante

Le prochain jalon est de vérifier que Cloudflare ne surveille pas la branche de la PR brouillon, puis de publier la mise à jour contrôlée sur le dépôt de référence public. La validation se poursuit sur une copie privée et isolée de D1 avec Gmail et les autres sorties réseau neutralisés. La vérification de la facturation du compte reste à confirmer dans Cloudflare. La production nécessite la sauvegarde, les paramètres privés injectés hors Git et une autorisation explicite. Aucun envoi réel, changement Cloudflare ni publication de cette branche. [Plan de reprise](docs/REPRISE_PRODUCTION.md)
