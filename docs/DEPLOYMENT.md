# Hébergement, D1, planification et iPhone

**Instance existante.** Utiliser le plan de [validation et reprise](REPRISE_PRODUCTION.md). Vérifier sur une copie de D1 puis attendre la validation de la publication. Les instructions de création de base ci-dessous concernent une nouvelle installation.


Ce guide prépare l’installation. Effectuer un déploiement uniquement sur autorisation du propriétaire du projet.

## Base et hébergement

1. Vérifier les conditions et les limites dans [FREE_STACK.md](../FREE_STACK.md). Utiliser un compte **Cloudflare Workers Free** et le sous-domaine `workers.dev` inclus. Le build statique et les API partagent le même domaine, donc Cloudflare Pages et Supabase sont facultatifs.
2. Exécuter `npm ci`, `npm run lint`, `npm test` et `npm run build` avec Node 22.13 ou ultérieur.
3. Depuis un environnement connecté à Cloudflare, ouvrir la session Wrangler du propriétaire avec `npx wrangler login`. Créer une base D1 avec `npx wrangler d1 create muezza`. Copier uniquement l’UUID indiqué dans `d1_databases[0].database_id` de `wrangler.jsonc`. Appliquer `npx wrangler d1 migrations apply muezza --remote`.
4. Configurer les secrets avec `npx wrangler secret put NOM` ou l’onglet Settings du Worker. Fournir quatre secrets distincts issus de `openssl rand -hex 32` pour `SESSION_SECRET`, `TOKEN_SECRET`, `ADMIN_KEY` et `MANAGER_KEY`. Garder les deux clés de connexion dans le gestionnaire de mots de passe et les attribuer séparément. Configurer `APP_ORIGIN` avec l’URL HTTPS exacte de la production, par exemple `https://muezza-sourcing.<compte>.workers.dev` sans barre oblique finale. La CLI peut créer le Worker au premier ajout de secret ; utiliser le tableau de bord de l’application initiale ou préparer les secrets avant de partager l’URL.
5. Pour le registre français, définir `ENABLE_FR_REGISTRY=1`. Pour les autres sources, définir `SOURCE_HOSTS` avec des noms d’hôtes publics séparés par des virgules. Utiliser uniquement des domaines pour lesquels l’usage a été vérifié.
6. Sur autorisation, publier avec `npx wrangler deploy`. Vérifier `/api/health`, se connecter sous chaque rôle, ajouter puis vérifier une source autorisée, lancer une recherche et consulter son journal. La publication `workers.dev` rend l’écran d’authentification accessible sur Internet. Les données requièrent une session serveur. Si l’usage Free réel ne répond pas aux exigences, interrompre les automatisations.

## Tâches planifiées

Les déclencheurs dans `wrangler.jsonc` sont en UTC.

| Cron | Traitement |
| --- | --- |
| `*/15 * * * *` | Vérification des créneaux de sourcing toutes les 15 min UTC. |
| `1,16,31,46 * * * *` | Préparation de brouillons, lecture des fils Gmail CRM, relances et envoi autorisé. |
| `*/5 * * * *` | Livraison des notifications push. |
| `5,10,20,25,35,40,50,55 * * * *` | Créneaux supplémentaires conditionnés par les variables d’activation. |
| `30 18 * * *` | Rapport glissant 24 h, rapport glissant 7 j le dimanche, nettoyage de l’état OAuth et des compteurs de connexion anciens. |

Les envois fournisseurs utilisent les horaires locaux du destinataire et les plafonds journaliers calculés sur l’heure de Paris. Les tests et rapports internes partagent le plafond d’e-mails. Le toggle de suspension des envois prend effet avant un nouvel appel Gmail. Un appel déjà transmis à Gmail ne peut pas être rappelé par l’application.

Vérifier après publication que les déclencheurs apparaissent dans le dashboard Cloudflare. Pour un test local, lancer Wrangler avec `--test-scheduled` et invoquer la tâche avec la commande ci-dessous (adapter le port à Wrangler). Utiliser une base de test et des identifiants Gmail absents pour exclure tout envoi. [Cron Triggers](https://developers.cloudflare.com/workers/configuration/cron-triggers/)

```bash
curl -fsS -X POST 'http://localhost:8787/cdn-cgi/local/explorer/api/local/scheduled?worker=muezza-sourcing' \
  -H 'Content-Type: application/json' --data '{"cron":"30 18 * * *"}'
```

## Installation sur iPhone

Ouvrir l’URL HTTPS dans Safari, appuyer sur **Partager**, puis **Sur l’écran d’accueil**. Choisir le nom Muezza Sourcing. Ouvrir l’icône et se connecter avec sa clé. La PWA affiche un écran hors connexion et ne conserve pas de messages ni de fiches CRM hors ligne.

Les migrations 0010 et 0011 ajoutent les paramètres, compteurs et la vue de score. Sauvegardez la base avant toute application distante et conservez ses identifiants. Les plafonds d’envoi existants sont repris. La cadence après migration est de 15 minutes par défaut pour les deux tâches. [Audit d’exploitation](OPERATIONS.md)
