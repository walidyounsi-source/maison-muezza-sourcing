# Reprise de la version de production

## Ce qui a été récupéré

Vérification en lecture seule du 16 décembre 2026. Cloudflare annonce la version Worker `00f7eea8-b73e-46f3-8f69-c27b0a1e7dc4`, déployée par Wrangler le 15 décembre à 22:18:01 UTC. Le bundle compilé `index.js`, les métadonnées de version, les noms et types de bindings, les tâches planifiées et la liste des migrations D1 sont accessibles. Les vérifications Cloudflare centrées sur les source maps ont retourné un multipart contenant uniquement `index.js`. Le bundle référence `index.js.map`, absent de la réponse. Le frontend sur le domaine configuré et sur workers.dev a retourné HTTP 403 depuis cet environnement.

Les branches et objets Git disponibles, les reflogs, le stash, les dossiers de travail, GitHub Actions, les releases, les PR, les déploiements GitHub et les forks accessibles n’ont pas fourni de révision correspondant à ce déploiement. L’annotation Cloudflare identifie Wrangler comme origine. Aucun commit Git n’y est associé. L’accès à l’intégration Workers Builds a répondu HTTP 403.

| Élément | Récupération |
| --- | --- |
| Worker | JavaScript compilé récupéré pour audit. Les sources modulaires et la carte source restent à récupérer. |
| Frontend | Sources, assets originaux et configuration de compilation à récupérer. |
| D1 | Les noms `0005_notifications.sql`, `0006_files.sql`, `0007_tracking.sql`, `0008_workflow.sql`, `0009_push.sql` apparaissent dans le journal. Le contenu SQL, y compris les transformations historiques, reste à récupérer. |
| Tâches planifiées | `15 * * * *` sourcing, `*/30 * * * *` Gmail, `30 18 * * *` rapports, `*/5 * * * *` notifications. Les noms et types des bindings peuvent être comparés au fichier de configuration d’origine, à récupérer. |
| Push, fichiers, mise en attente et registres européens | Présents dans le bundle de production. Une révision complète doit préserver leurs routes, leur interface, leurs bindings et leur compatibilité D1. |

## Fournir l’original

1. Ouvrir le dossier du projet depuis lequel Wrangler a déployé le Worker le 15 décembre. Dans l’ancien environnement Codex, revenir à la tâche de déploiement et repérer le dossier qui contient à la fois `wrangler.jsonc` et les cinq fichiers SQL listés ci-dessus.
2. Si un commit contient cette version, pousser cette révision sur une **branche privée existante du projet**, par exemple `recovery/cloudflare-production`. Indiquer le nom de la branche et le SHA complet. Vérifier que les fichiers non suivis utiles figurent dans le commit.
3. Si la version n’existe que dans un dossier ou une sauvegarde, créer une archive de `worker/`, `src/`, `public/`, `migrations/`, des manifests et du lockfile, des fichiers de config nettoyés et des tests. Exclure `.dev.vars`, les fichiers `.env` réels, la base D1, les jetons, les fichiers de log et les pièces jointes. Fournir l’archive dans ce fil ou dans un dossier privé accessible à Codex.
4. Si ce dossier a disparu, rechercher une sauvegarde du poste qui a exécuté Wrangler ou une archive du build comportant les cartes source du Worker et du frontend. Pour les migrations, fournir les fichiers SQL originaux depuis une sauvegarde Git ou locale. Le journal D1 contient leurs noms et dates.

## Validation hors production et sauvegarde

1. Partir de la révision source récupérée. Appliquer les changements de la PR par fonctionnalité et conserver les crons et contrôles déjà présents. Vérifier que le catalogue de migrations attendu dans `worker/system.js` inclut les migrations récupérées.
2. Dans Cloudflare, relever l’identifiant du déploiement actif, sa version, ses crons, ses types de bindings et l’état des migrations. Consigner le SHA de la branche complète. Avant toute opération de production, relever un signet D1 Time Travel et créer un export D1 dans un dossier chiffré et privé, avec accès limité. Vérifier la lisibilité et la restauration de l’export dans une base isolée. Conserver les secrets dans leur gestionnaire d’origine.
3. Restaurer l’export uniquement dans cette base isolée. L’isoler de Gmail, des notifications push et des déclencheurs réels dès sa création. Simuler Gmail via des fixtures et utiliser des destinataires fictifs. Comparer les tables, les comptes de lignes, les identifiants, les relations et le contenu avant/après les migrations, en local. Ne publier aucune donnée de comparaison permettant d’identifier une personne.
4. Tester les connecteurs autorisés, les 429 et les créneaux répétés, les plafonds et la qualification, puis les pièces jointes Gmail, les envois mis en attente et le push. Contrôler l’interface sur ordinateur et mobile. Mesurer par invocation le CPU Workers et les requêtes D1. Valider que chacun des cinq déclencheurs prévus peut être conservé dans le budget du compte.
5. Pour la production, après validation explicite, contrôler la facturation, préparer le retour arrière, geler les envois, appliquer les migrations compatibles et déployer la révision Git validée. Vérifier l’interface et les journaux avec les envois suspendus avant de reprendre progressivement.

## Lier GitHub et Cloudflare

- GitHub reçoit le code et les migrations. Cloudflare reçoit les builds d’un **commit propre, revu et poussé**. Utiliser un checkout propre, `npm ci`, les tests et le build reproductible. Éviter les modifications de code dans le tableau de bord Cloudflare.
- Marquer la version Worker **`git-<SHA complet>`** via le tag de version Wrangler. Consigner l’identifiant retourné et le SHA dans la release GitHub. Après le déploiement autorisé, lire son heure réelle dans Cloudflare Deployments. Enregistrer un reçu dans le journal D1 sous l’action `release.deployed`, avec l’identifiant de version dans `target` et l’heure du déploiement Cloudflare dans `created_at`. La section Informations système affiche l’heure du reçu correspondant à la version actuellement servie.
- En cas d’incident, suspendre les envois. Rétablir la précédente version Cloudflare validée et ses crons après vérification de sa compatibilité avec le schéma. Tester le retour du service avant réactivation. Une restauration D1 par Time Travel peut effacer les écritures postérieures au signet. L’effectuer uniquement après analyse des écritures intervenues et validation explicite, en s’appuyant sur la sauvegarde et le scénario testé sur copie.

## Vérification du coût du compte

L’API Cloudflare a répondu HTTP 403 pour l’abonnement, le profil et l’historique de facturation. Dans le tableau de bord, sélectionner le compte qui héberge le Worker, puis ouvrir **Manage Account → Billing → Subscriptions**. Vérifier **Workers Free** et examiner D1 et les autres produits payants éventuels. Dans **Billing history / Invoices**, contrôler le dernier relevé et le mois en cours. Dans **Workers & Pages**, contrôler les métriques et quotas Workers et D1. Fournir le nom du plan et les montants pertinents en masquant les coordonnées et moyens de paiement. La cible de 0 € ne vaut pas confirmation de facture.

## Créneaux supplémentaires à valider sur la copie

Les variables non secrètes `ENABLE_EXTRA_SOURCE_SLOTS=1` et `ENABLE_EXTRA_GMAIL_SLOTS=1` activent des passages décalés de cinq et dix minutes. Elles restent désactivées par défaut. Chaque invocation conserve le volume de travail d’une seule source ou d’un seul message. Le second passage sourcing évite les hôtes consultés durant le tour courant.

À quinze minutes, les 192 invocations sourcing autorisent un maximum structurel de 384 requêtes HTTP avant plafond. Avec des robots.txt en cache et une requête par source, le maximum théorique est de 192 avec des sources prêtes à chaque passage. Le second créneau Gmail porte la capacité structurelle à 64 envois sur huit heures dans un fuseau. Tester d’abord 10 nouveaux contacts et 20 envois, puis faire valider 20 et 40 après revue des rebonds, refus, plaintes connues et blocages. Les plafonds journaliers, l’autorisation humaine et les vérifications d’éligibilité restent applicables.
