# Architecture et sécurité

## Composants

React, Vite et TypeScript servent le tableau de bord, les fiches, les formulaires et le calcul local des marges. Un Worker sert le build, l’API JSON, OAuth et les tâches cron. D1 conserve les données du CRM, la mémoire des recherches, les documents extraits, l’outreach et les rapports. Les migrations sont dans `migrations/`. Les contacts, conditions et relances sont stockés sur la fiche et dans la file d’attente selon leur relation métier. Les produits observés et comparaisons de prix ont leurs propres lignes.

```mermaid
flowchart LR
  Interface[Interface et PWA] --> Worker[API Worker]
  Cron[Cron Triggers] --> Worker
  Worker --> D1[(Base D1 privée)]
  Worker --> Sources[Sources HTTPS autorisées]
  Worker --> Gmail[Gmail OAuth et API]
```

## Cloisonnement et sécurité

- Une organisation par instance et une base D1 privée. Les rôles administrateur et gestionnaire travaillent sur la même organisation avec permissions distinctes. D1 ne propose pas de RLS PostgreSQL. Pour une autre organisation, créer un autre Worker, une base indépendante et des secrets indépendants.
- Cookies HttpOnly, SameSite et Secure en HTTPS, signature HMAC, IDs de session stockés hachés, expiration huit heures et invalidation à la déconnexion. Les modifications vérifient l’origine. Les requêtes SQL utilisent des paramètres.
- Jetons Gmail chiffrés en AES-GCM côté serveur. Le flux OAuth utilise un état temporaire à usage unique et PKCE. Aucun jeton dans le navigateur, les exports ou le journal. Prévoir une réautorisation lors de la rotation de TOKEN_SECRET.
- Le HTML, les documents et les e-mails sont lus comme données. React affiche le texte échappé. Le CSP empêche l’inclusion de scripts distants. Les PDF sont traités dans un Worker navigateur. Le téléchargement de données source passe par HTTPS vers une liste d’hôtes administrée, sans redirections.
- La prospection vérifie des critères déterministes : exclusion, adresse publiée, motif de contact documenté, risque, fenêtre horaire, quotas et état des tâches. Une réponse bloque les relances. Une erreur Gmail peut suspendre le robot d’envoi. Les logs techniques et le budget des sous-requêtes doivent être surveillés après installation.
- La checklist par fournisseur et offre enregistre les preuves, les points à vérifier et les risques. Les collections hôtelières, miniatures, testeurs et mentions « Not for resale » requièrent une vérification. [Règlement (CE) 1223/2009](https://eur-lex.europa.eu/eli/reg/2009/1223/oj)

## Sauvegardes et données personnelles

Utiliser l’export CSV du CRM pour les usages opérationnels. Pour une sauvegarde complète, Cloudflare D1 Free inclut sept jours de Time Travel. Un export D1 autorisé doit être conservé hors dépôt, chiffré et accessible aux seules personnes responsables. Exclure les sessions, états OAuth et jetons de toute copie destinée à la collaboration. Ne pas rendre les exports publics. [D1 Time Travel](https://developers.cloudflare.com/d1/reference/time-travel/)

Documenter le traitement des données professionnelles, le droit d’opposition et la durée de conservation adaptée à l’organisation. Le mode automatique exige un motif et des règles locales vérifiées pour chaque contact. Enregistrer une opposition via **Paramètres → Exclusions** et préserver cette liste lors d’une restauration. L’application n’accepte aucun devis, n’envoie aucune commande et ne transmet aucun justificatif sensible automatiquement.
