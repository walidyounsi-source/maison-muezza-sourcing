# Maison Muezza Sourcing

## Fin de chaque tâche significative

- Actualiser brièvement `PROJECT_STATUS.md` avec les changements, les vérifications, les problèmes connus et la prochaine étape précise.
- Examiner l’état Git et les différences, exécuter les tests pertinents et vérifier les fichiers à enregistrer. Ne jamais enregistrer de secrets ni d’identifiants privés dans Git.
- Créer un commit explicite limité aux modifications de la tâche.
- Indiquer la branche, le dernier commit et l’état de synchronisation avec GitHub. Vérifier la référence distante avant d’annoncer qu’un commit est disponible sur GitHub.

## Autorisations

Ne jamais fusionner, pousser vers une branche déclenchant un déploiement ou déployer sans autorisation explicite pour l’action concernée. Si les déclencheurs sont incertains, conserver le commit local et expliquer comment ouvrir la pull request en sécurité.

## Validation locale

- Utiliser D1 local et des réponses de référence pour Gmail et Web Push. Garder les données, jetons et archives de production hors du dépôt et des journaux.
- Pour tout changement de messagerie, tester les exclusions, les quotas, la suspension, les versions de brouillon et les tentatives concurrentes. Vérifier séparément le navigateur simulé et la livraison sur appareil réel.
- Pour l’accès, utiliser une origine WebAuthn stable et tester la révocation des sessions. Avec le push et les passkeys, distinguer la simulation Chromium des essais Safari sur iPhone. Conserver les clés VAPID existantes lors d’une reprise.
