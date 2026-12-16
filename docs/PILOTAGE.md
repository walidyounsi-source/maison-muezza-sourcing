# Maison Muezza Sourcing — où reprendre et où valider

## Les trois services

| Service | Rôle | Référence vérifiée |
| --- | --- | --- |
| GitHub | Source de référence du code, des migrations et de l’historique de revue. | `walidyounsi-source/maison-muezza-sourcing` est public. `main` est au commit d’initialisation. La [PR brouillon #1](https://github.com/walidyounsi-source/maison-muezza-sourcing/pull/1) vise encore l’ancienne branche d’optimisation. |
| Codex Cloud | Espace de travail pour modifier, bâtir et tester le code. | L’intégration est dans la branche locale `integration/cloudflare-production`. Voir [PROJECT_STATUS.md](../PROJECT_STATUS.md). |
| Cloudflare | Héberge le Worker `muezza-sourcing`. Sa liaison `DB` permet au Worker d’utiliser la base D1 `muezza`. | Version active `00f7eea8-b73e-46f3-8f69-c27b0a1e7dc4`. Le journal D1 contient les migrations 0001 à 0009. |

D1 est la base SQLite hébergée par Cloudflare. Elle contient notamment les fournisseurs, les paramètres, les historiques et le suivi de la messagerie. Les fichiers SQL versionnés dans Git décrivent l’évolution de sa structure.

## Ordre des validations

1. **Conserver le dépôt canonique public choisi par le propriétaire.** Le code anonymisé, les migrations et la documentation sont partageables. Les secrets, données de production, archives privées et sauvegardes D1 restent hors du dépôt. Dans **Cloudflare → Workers & Pages → muezza-sourcing → Settings → Builds**, vérifier la connexion Git et les branches surveillées. L’accès API aux déclencheurs de build et à la facturation a répondu HTTP 403. Conserver la mise à jour de la PR en local tant que la branche de revue n’a pas été vérifiée.
2. **Relier l’environnement Codex au dépôt choisi.** Dans **Paramètres → Codex Cloud → Environnements**, ouvrir ou créer `maison-muezza-sourcing`, choisir le dépôt canonique et le rattacher au prochain fil. Les branches de revue peuvent être sélectionnées explicitement. Les nouveaux fils doivent lire `AGENTS.md` et `PROJECT_STATUS.md`, puis vérifier la branche et le SHA.
3. **Valider le code dans une PR GitHub à jour.** Pousser la branche d’intégration vers une branche de revue autorisée quand les déclencheurs sont connus. Ouvrir ou actualiser la PR avec le SHA exact. Tester les migrations 0010 et 0011 sur une copie privée et isolée de D1, sans accès à Gmail ni au push. Vérifier le forfait **Workers Free** et les factures dans le compte Cloudflare. L’export D1 reste dans un stockage privé et chiffré.
4. **Autoriser séparément la mise en production.** Une validation de PR concerne le code. Avant une mise en production, le propriétaire valide explicitement le SHA, la sauvegarde et le scénario de retour arrière. Déployer uniquement ce commit balisé, puis comparer le SHA Git, la version du Worker et le journal D1 dans **Informations système**. [Plan de reprise et de retour arrière](REPRISE_PRODUCTION.md)

La vérification du 16 décembre 2026 a comparé en lecture seule les 214 colonnes déclarées dans D1 avec le schéma reconstruit par les migrations 0001 à 0009. Les noms, types, nullabilités, clés primaires et positions correspondent. Ce contrôle portait sur la structure. Les migrations suivantes ont été testées avec des données fictives.
