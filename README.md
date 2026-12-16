# Muezza Sourcing

**Intégration locale.** Le code récupéré du déploiement Cloudflare du 15 décembre est la base de cette branche. Les optimisations se valident avec les onze migrations. [État du projet](PROJECT_STATUS.md)


Application de sourcing cosmétique de Maison Muezza. Developed by WAi Lab.

Le tableau de bord suit les sources, les fournisseurs, les brouillons, les conversations, les catalogues et les opportunités. Les cycles sont conçus pour tourner dans Cloudflare Workers après installation sur un compte **Workers Free**, y compris lorsque l’ordinateur est éteint. L’installation locale fonctionne avec D1 émulé et le mode manuel est actif par défaut.

## Démarrer en local

Node.js 22.13 ou supérieur avec npm. Depuis le répertoire du dépôt :

```bash
npm ci
cp .dev.vars.example .dev.vars
```

Dans `.dev.vars`, renseignez `SESSION_SECRET`, `TOKEN_SECRET`, `ADMIN_KEY` et `MANAGER_KEY` avec quatre sorties distinctes de `openssl rand -hex 32`. Ce fichier est ignoré par Git. Conservez `APP_ORIGIN=http://localhost:5173` pour le développement Vite.

```bash
npm run db:local
npm run build
npm run dev:worker
```

Dans un autre terminal :

```bash
npm run dev
```

Ouvrez `http://localhost:5173`. Choisissez le rôle et la clé correspondant à votre compte. Vite démarre sur la démonstration identifiable, qui ne lit ni n’écrit les données du CRM. « Se connecter » ouvre la session locale. Avec le build servi directement par Wrangler, ajoutez `?demo=1` pour afficher les exemples ; remplacez `APP_ORIGIN` par l’origine HTTP de Wrangler pour vous connecter à cette URL.

```bash
npm run lint
npm run typecheck
npm test
npm run build
```

Les tests couvrent les calculs, les requêtes multilingues, la sécurité des sessions et des connecteurs, le CRM, les doublons, les plafonds, la planification et le traitement Gmail sur réponses de référence. Les commandes locales utilisent une base isolée et les tests automatisés n’envoient aucun e-mail réel.

## Ce qui fonctionne

| Fonction | Parcours |
| --- | --- |
| Tableau de bord et CRM | Tableau, Kanban, recherche, filtres, fiches, favoris, sources, contrôles et CSV |
| Sourcing | Annuaire français activable, HTML et JSON-LD, RSS/Atom, sitemap, annuaire JSON simple ou compatible avec les requêtes multilingues, pistes manuelles |
| Qualification | Sélection Nuxe en priorité, gammes et formats éditables, détection de données structurées, score commercial, confiance et risque |
| Prospection | Brouillons contextualisés, validation, modes manuel/semi-automatique/automatique, plafonds, suspension, exclusions, suivi des conversations et relances |
| Analyses commerciales | Catalogues XLSX/CSV, extrait PDF, corrections, comparaison par EAN ou marque/référence, qualification Hidden Gems, comparaison des marges |
| Exploitation | Journaux, rapports, compteurs internes, identité administrateur/gestionnaire et PWA |

## Configuration externe

- [Installation Cloudflare Free, base, planification et iPhone](docs/DEPLOYMENT.md)
- [Autorisation et test Gmail OAuth](docs/GMAIL.md)
- [Sources autorisées et formats](docs/SOURCES.md)
- [Architecture, sécurité et sauvegardes](docs/ARCHITECTURE.md)
- [Quotas, conditions et limites gratuites](FREE_STACK.md)

Les connecteurs externes, les tâches Cloudflare hébergées et l’envoi Gmail exigent leur configuration. Les documents originaux restent chez l’utilisateur. Le registre français confirme une activité déclarée et ne fournit aucune preuve de stock, de marque distribuée ou de droit de revente. Un aperçu commercial, un score ou une checklist ne constituent pas une validation juridique.

## Exploitation et quotas

Les paramètres pilotent le sourcing, la messagerie et les paliers d’envoi. Vérifiez les limites de l’offre gratuite, les prérequis Gmail et la cadence effective avant toute mise en service. [Audit d’exploitation](docs/OPERATIONS.md)

Pour reprendre la version Cloudflare et vérifier le déploiement, consulter le [dossier de reprise](docs/REPRISE_PRODUCTION.md). Le [guide des sources commerciales](docs/SOURCES_COMMERCIALES.md) documente les parcours manuels et les autorisations requises.

[Où reprendre et où valider entre GitHub, Codex et Cloudflare](docs/PILOTAGE.md).
