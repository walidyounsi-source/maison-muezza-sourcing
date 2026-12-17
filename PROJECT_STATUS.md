# Maison Muezza Sourcing — intégration de la version récupérée

## Branche active et corrections V2

- `feat/sourcing-v2-p0` part du commit `88f6a42` de `main`. La PR #1 est fusionnée depuis `b5a454f`. Le frontend React/Vite/TypeScript utilise un Worker Cloudflare et D1. Les sources et les migrations 0001 à 0011 sont présentes.
- P0 local. La pause générale conserve les réglages et la file, bloque les nouveaux départs automatiques et laisse la réception Gmail active. Une requête Gmail déjà transmise ne peut plus être rappelée. L’envoi immédiat exige le rôle Admin, un Gmail testé et les contrôles d’adresse, de conformité et de quotas. Un risque commercial élevé peut faire l’objet d’une confirmation par message, journalisée. Le scénario d’un grossiste britannique est couvert par fixture, la fiche réelle LW Wholesale reste à vérifier.
- Les compteurs de lecture sont communs au tableau de bord et à la messagerie. Les nouveaux modèles FR/EN présentent le positionnement de Maison Muezza, et les brouillons contenant l’ancien texte exact sont mis en attente pour révision avant envoi. Le push utilise `aes128gcm`, conserve les clés VAPID existantes et indique les erreurs de l’abonnement et du service push.
- 31 tests locaux avec Gmail et Web Push simulés, ESLint, TypeScript, build Vite, compilation Wrangler à blanc et onze migrations D1 locales. Pause, reprise et boîte des non-lus contrôlées dans Chromium en desktop et sur viewport iPhone. Service worker du build actif dans Chromium. Livraison sur iPhone et Gmail de production à valider.
- P1 partiel. La boîte de réception ajoute le classement, la corbeille réversible, les favoris, les filtres et les actions groupées. L’historique s’ouvre pendant la rédaction et le brouillon est sauvegardé automatiquement. Le CRM synchronise lecture et libellés des fils connus par leur identifiant Gmail. Les autorisations existantes conservent lecture et envoi. Une reconnexion Admin avec `gmail.modify` active la synchronisation du classement et de la lecture dans les deux sens. Aucun appel Gmail réel dans les tests.
- L’administrateur peut programmer, déplacer ou annuler un envoi. Le cron Gmail existant traite les échéances, avec les mêmes contrôles et la pause générale. Les envois immédiats, programmés et automatiques sont distingués. Les migrations locales 0012 et 0013 préservent les valeurs préexistantes sur une base 0011 peuplée. 33 tests passent, dont réconciliation incrémentale, sélection d’identifiants CRM et concurrence à l’envoi. Vérifications desktop et iPhone simulé sur D1 isolée.
- Prochaine action de développement. Conserver le `Message-ID` de la réponse Gmail pour compléter la composition existante avec « Répondre à tous », CC, CCI, transfert et pièces jointes sortantes. Ensuite traiter les relances métier, puis les lots P2 et P3.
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
