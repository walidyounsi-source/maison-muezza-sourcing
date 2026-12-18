# Reprise de la version de production

## Référence récupérée

Le Worker Cloudflare `00f7eea8-b73e-46f3-8f69-c27b0a1e7dc4` correspond au déploiement Wrangler du 15 décembre 2026 à 22 h 18 UTC. L’archive `muezza.zip` contient le code récupéré et anonymisé et les migrations 0001 à 0009. Son commentaire indique la révision `28ba6db16beb9167c006deb6f5c4ca3da21ac3b6`. La reprise locale a créé son propre commit d’import `92d978f`, car le ZIP contenait les fichiers seuls. L’état d’intégration et ses tests sont décrits dans [PROJECT_STATUS.md](../PROJECT_STATUS.md).

## Validation hors production et sauvegarde

1. Partir de la branche locale d’intégration. Vérifier que le catalogue de migrations attendu dans `worker/system.js` correspond à la base cible avant tout déploiement.
2. Dans Cloudflare, relever l’identifiant du déploiement actif, sa version, ses crons, ses types de bindings et l’état des migrations. Consigner le SHA de la branche complète. Avant toute opération de production, relever un signet D1 Time Travel et créer un export D1 dans un dossier chiffré et privé, avec accès limité. Vérifier la lisibilité et la restauration de l’export dans une base isolée. Conserver les secrets dans leur gestionnaire d’origine.
3. Restaurer l’export uniquement dans cette base isolée. L’isoler de Gmail, des notifications push et des déclencheurs réels dès sa création. Simuler Gmail via des fixtures et utiliser des destinataires fictifs. Comparer les tables, les comptes de lignes, les identifiants, les relations et le contenu avant/après les migrations, en local. Ne publier aucune donnée de comparaison permettant d’identifier une personne.
4. Tester les connecteurs autorisés, les 429 et les créneaux répétés, les plafonds et la qualification, puis les pièces jointes Gmail, les envois mis en attente et le push. Contrôler l’interface sur ordinateur et mobile. Mesurer par invocation le CPU Workers et les requêtes D1. Valider que chacun des cinq déclencheurs prévus peut être conservé dans le budget du compte.
5. Pour la production, après validation explicite, contrôler la facturation, préparer le retour arrière, geler les envois, appliquer les migrations compatibles et déployer la révision Git validée. Vérifier l’interface et les journaux avec les envois suspendus avant de reprendre progressivement.

## Accès et notifications P3

- Appliquer les migrations 0018 et 0019. Garder la clé de chiffrement et les clés VAPID existantes. Pour rattacher un abonnement antérieur, ouvrir la cloche puis **Préférences** depuis la PWA de l’appareil, dans l’espace choisi. Consulter **Diagnostic Web Push** et tester la livraison, y compris PWA fermée. Sur iPhone, installer d’abord la PWA depuis Safari sur l’écran d’accueil et autoriser ses notifications, sur iOS 16.4 ou plus récent.
- Configurer `APP_ORIGIN` avec l’origine HTTPS exacte de l’application, sans chemin ni barre oblique finale. Chaque passkey est liée au nom d’hôte de son environnement. Conserver les clés Admin et Gestion en gestionnaire de secrets pour la récupération. En cas de perte d’un appareil, se connecter avec la clé, retirer sa passkey et révoquer ses sessions. La déconnexion de tous les appareils révoque également les anciennes sessions dont l’espace d’origine reste indéterminé.
- Vérifier sur l’instance isolée la création et la connexion avec une passkey sur le véritable iPhone, ainsi que la révocation et la récupération avec la clé. Après un retour à une version antérieure dépourvue de WebAuthn, utiliser la clé d’accès pour ouvrir une session.

## Lier GitHub et Cloudflare

- GitHub reçoit le code et les migrations. Cloudflare reçoit les builds d’un **commit propre, revu et poussé**. Utiliser un checkout propre, `npm ci`, les tests et le build reproductible. Éviter les modifications de code dans le tableau de bord Cloudflare.
- Marquer la version Worker **`git-<SHA complet>`** via le tag de version Wrangler. Consigner l’identifiant retourné et le SHA dans la release GitHub. Après le déploiement autorisé, lire son heure réelle dans Cloudflare Deployments. Enregistrer un reçu dans le journal D1 sous l’action `release.deployed`, avec l’identifiant de version dans `target` et l’heure du déploiement Cloudflare dans `created_at`. La section Informations système affiche l’heure du reçu correspondant à la version actuellement servie.
- En cas d’incident, suspendre les envois. Rétablir la précédente version Cloudflare validée et ses crons après vérification de sa compatibilité avec le schéma. Tester le retour du service avant réactivation. Une restauration D1 par Time Travel peut effacer les écritures postérieures au signet. L’effectuer uniquement après analyse des écritures intervenues et validation explicite, en s’appuyant sur la sauvegarde et le scénario testé sur copie.

## Vérification du coût du compte

L’API Cloudflare a répondu HTTP 403 pour l’abonnement, le profil et l’historique de facturation. Dans le tableau de bord, sélectionner le compte qui héberge le Worker, puis ouvrir **Manage Account → Billing → Subscriptions**. Vérifier **Workers Free** et examiner D1 et les autres produits payants éventuels. Dans **Billing history / Invoices**, contrôler le dernier relevé et le mois en cours. Dans **Workers & Pages**, contrôler les métriques et quotas Workers et D1. Fournir le nom du plan et les montants pertinents en masquant les coordonnées et moyens de paiement. La cible de 0 € ne vaut pas confirmation de facture.

## Créneaux supplémentaires à valider sur la copie

Les variables non secrètes `ENABLE_EXTRA_SOURCE_SLOTS=1` et `ENABLE_EXTRA_GMAIL_SLOTS=1` activent des passages décalés de cinq et dix minutes. Elles restent désactivées par défaut. Chaque invocation traite un message au plus. Une invocation de sourcing traite une source aboutie au plus, avec un essai de repli sur un autre hôte en cas d’erreur. Le second passage sourcing évite les hôtes consultés durant le tour courant.

À quinze minutes, les 192 invocations sourcing autorisent un maximum structurel de 384 requêtes HTTP hors repli et avant plafond. Avec des robots.txt en cache et une requête par source, le maximum théorique est de 192 avec des sources prêtes à chaque passage. Le second créneau Gmail porte la capacité structurelle à 64 envois sur huit heures dans un fuseau. Tester d’abord 10 nouveaux contacts et 20 envois, puis faire valider 20 et 40 après revue des rebonds, refus, plaintes connues et blocages. Les plafonds journaliers, l’autorisation humaine et les vérifications d’éligibilité restent applicables.
