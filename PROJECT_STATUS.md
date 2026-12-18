# Maison Muezza Sourcing — intégration de la version récupérée

## Branche active et corrections V2

- `feat/sourcing-v2-p0` part du commit `88f6a42` de `main`. La PR #1 est fusionnée depuis `b5a454f`. Le frontend React/Vite/TypeScript utilise un Worker Cloudflare et D1. Les sources et les migrations 0001 à 0011 sont présentes.
- P0 local. La pause générale conserve les réglages et la file, bloque les nouveaux départs automatiques et laisse la réception Gmail active. Une requête Gmail déjà transmise ne peut plus être rappelée. L’envoi immédiat exige le rôle Admin, un Gmail testé et les contrôles d’adresse, de conformité et de quotas. Un risque commercial élevé peut faire l’objet d’une confirmation par message, journalisée. Le scénario d’un grossiste britannique est couvert par fixture, la fiche réelle LW Wholesale reste à vérifier.
- Les compteurs de lecture sont communs au tableau de bord et à la messagerie. Les nouveaux modèles FR/EN présentent le positionnement de Maison Muezza, et les brouillons contenant l’ancien texte exact sont mis en attente pour révision avant envoi. Le push utilise `aes128gcm`, conserve les clés VAPID existantes et indique les erreurs de l’abonnement et du service push.
- 31 tests locaux avec Gmail et Web Push simulés, ESLint, TypeScript, build Vite, compilation Wrangler à blanc et onze migrations D1 locales. Pause, reprise et boîte des non-lus contrôlées dans Chromium en desktop et sur viewport iPhone. Service worker du build actif dans Chromium. Livraison sur iPhone et Gmail de production à valider.
- P1 terminé sur la branche locale. La boîte de réception gère le classement, la corbeille, les favoris, les filtres et les actions groupées. Lecture et libellés sont synchronisés sur les fils CRM avec `gmail.modify`. La rédaction ajoute « Répondre à tous », À, CC, CCI, le transfert et les pièces jointes sortantes. Les références du message d’origine sont conservées lors d’une réponse. Le transfert s’ouvre dans un nouveau fil. Le brouillon sauvegarde les destinataires et le contenu pendant la saisie. Les envois à plusieurs destinataires et les transferts demandent une validation Admin. Chaque destinataire compte dans le plafond d’envoi.
- Le cron traite les envois programmés et les relances. La première suggestion arrive après 3 jours ouvrés, la seconde après 7 jours ouvrés suivant le premier envoi de relance. Les délais, les notifications et l’envoi automatique sont réglables. La messagerie permet de relancer, reporter ou abandonner. Une réponse pertinente arrête la séquence. Gmail est relu avant l’envoi.
- Migrations 0014 et 0015 appliquées en D1 local et vérifiées sur une base 0013 peuplée, avec contrôle d’intégrité et de clés étrangères. 35 tests passent avec Gmail et Web Push simulés, ainsi qu’ESLint, TypeScript, Vite et l’assemblage Wrangler à blanc. Rédaction, pièces jointes et actions de relance contrôlées dans Chromium sur ordinateur et sur écran iPhone simulé.
- P2 local. Les lots spécifiques disposent de requêtes multilingues, d’un filtre par type et de signaux de restriction de revente. Chaque piste conserve sa source, sa date et son extrait. Le registre français vérifie le SIREN ou SIRET, et les fiches consignent les observations et liens de preuve pour la TVA, les avis, les mentions légales, la réputation et les risques. Les notes de pertinence, de confiance et de risque sont séparées. La prospection autonome attend l’identité et le contact vérifiés. Un risque critique documenté bloque tout envoi.
- Migrations 0016 et 0017 validées en D1 local et sur une base 0015 peuplée. 37 tests passent avec connecteurs simulés. Le filtre des lots, les signalements datés et les trois scores ont été vérifiés dans Chromium sur ordinateur et sur écran iPhone simulé. Trustpilot, Google Reviews et TVA restent des contrôles à documenter manuellement.
- Prochaine action de développement. Commencer P3 par les notifications d’événements et leurs préférences, puis la session persistante et les passkeys, avec validation distincte sur iPhone réel.
- La publication Cloudflare reste soumise à autorisation sur le SHA exact. La branche locale attend la vérification des déclencheurs Cloudflare avant envoi sur GitHub. Vérifier la connexion réelle, les notifications sur iPhone et la fiche LW Wholesale sur les données autorisées avant mise en production. [Déploiement et retour arrière](docs/REPRISE_PRODUCTION.md)

## Références

- Déploiement source du 15 décembre 2026 à 23 h 18, heure de Paris. L’archive anonymisée `muezza.zip` porte la référence `28ba6db16beb9167c006deb6f5c4ca3da21ac3b6`. Le ZIP contient les fichiers et les neuf migrations, sans objets Git, secrets, export D1 ni données personnelles.
- Import local de l’archive au commit `92d978f`. La PR #1 contient le code unifié depuis `2c2cb2c`, sur `feat/sourcing-optimisation` vers `main`.

## Intégration et vérifications

- Conservation du téléchargement Gmail et de l’import de catalogues, des envois mis en attente, des notifications push et des registres européens.
- Quotas et créneaux, refroidissement 429 par domaine, critères de qualification automatique, informations système et accès manuel aux sources commerciales intégrés. Les créneaux supplémentaires restent désactivés par défaut.
- 29 tests réussis, contrôle TypeScript, ESLint, build Vite et compilation Wrangler à blanc. Vérification des quatre compteurs et de leurs infobulles sur ordinateur, tablette et mobile, en clair et sombre.
- Les onze migrations passent sous D1 local. Les migrations 0010 et 0011 conservent les colonnes d’origine des 31 tables dans un scénario peuplé de données fictives. Les contrôles d’intégrité et les clés étrangères passent. Les migrations 0001 à 0009 ont été conservées à l’identique de l’archive.

## Coordination GitHub, Codex et Cloudflare

Le dépôt GitHub actuel reste public à la demande du propriétaire pour le partage avec sa sœur. La version active du Worker utilise D1 `muezza` avec les migrations 0001 à 0009. Les 214 colonnes de la base publiée correspondent au schéma des neuf migrations récupérées. Les accès API à la facturation et aux déclencheurs de build ont répondu HTTP 403. [Références et points de validation](docs/PILOTAGE.md)

## Reprise suivante

Le propriétaire a confirmé Workers Free. Un signet Time Travel a été relevé et un export chiffré a été déchiffré puis restauré dans SQLite en mémoire. Après 0010 et 0011, toutes les valeurs des colonnes préexistantes des 32 tables sont conservées. Intégrité, clés étrangères et lecture de la vue de notation vérifiées. La sauvegarde et sa clé sont privées dans l’environnement de travail.

La messagerie reprend la signature de la base pour les brouillons, les modifications et les envois. L’adresse du compte Gmail connecté et la signature sont présentes en production. Au déploiement, injecter cette adresse comme variable privée `GMAIL_ACCOUNT`, conserver les autres liaisons et cibler la vraie base D1. Obtenir l’autorisation du propriétaire pour le SHA de la PR. Relever un signet frais et suspendre les envois avant de migrer et de basculer le trafic. [Plan de reprise](docs/REPRISE_PRODUCTION.md)
