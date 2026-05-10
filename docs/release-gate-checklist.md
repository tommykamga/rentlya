# RENTLYA — Release Gate Checklist

**Objectif :** valider en une passe (équipe produit / dev) qu’une release majeure est prête prod.  
**Durée cible :** 30–45 minutes si l’environnement et les accès sont prêts.

**Légende :** cocher chaque case quand c’est fait ou explicitement N/A (justifier en commentaire / ticket).

---

## 1. Build & qualité code

- [ ] `npm run build` — succès sans erreur
- [ ] `npm test` — tous les tests verts
- [ ] Lint **ciblé** sur les fichiers modifiés localement (pas de lint global)
- [ ] Migrations SQL **déployées** sur l’instance cible (staging puis prod) et version notée
- [ ] Aucun `TODO` / `FIXME` **critique** laissé dans les fichiers touchés par la release

**Astuce :** noter le hash git et la liste des migrations appliquées dans le ticket de release.

---

## 2. Sécurité RLS

- [ ] **DELETE direct** refusé sur les tables métier critiques (soft delete / RPC à la place)
- [ ] **Cross-entity** impossible (lecture / écriture limitée à l’entité autorisée)
- [ ] **Viewer** ne lit pas les journaux / données sensibles hors périmètre
- [ ] **Invitations** : création / lecture / acceptation alignées sur les politiques durcies
- [ ] **Dernier owner** protégé (voir §3 — RPC membres)

### Vérifications SQL rapides (SQL Editor / `psql`, rôle `authenticated` ou session utilisateur test)

**1) DELETE bloqué (exemple : documents — doit échouer si policy DELETE absente / refusée)**

```sql
-- En tant qu’utilisateur test authentifié sur une ligne existante :
-- DELETE FROM public.documents WHERE id = '<uuid_document_test>';
-- Attendu : 0 ligne supprimée / erreur RLS selon policy.
```

**2) Cross-entity (exemple : membre d’entité A ne voit pas les baux de l’entité B)**

```sql
-- SELECT id FROM public.leases WHERE entity_id = '<uuid_entité_B>';
-- Attendu : vide ou erreur si l’utilisateur n’est membre que de A.
```

**3) Invitation hors scope**

```sql
-- SELECT * FROM public.invitations WHERE entity_id = '<uuid_entité_non_membre>';
-- Attendu : pas de lignes exposées ou refus RLS.
```

**4) DELETE sur table lockdown (ex. `payments`, `leases`, `tenants` — à adapter au périmètre)**

```sql
-- DELETE FROM public.payments WHERE id = '<uuid_test>';  -- attendu : refus / 0 impact
```

---

## 3. Invitations & rôles

- [ ] **Invitation créée** (owner / manager selon règles produit) — OK UI + ligne `invitations`
- [ ] **Invitation expirée** refusée à l’acceptation (`accept_invitation` / flux UI)
- [ ] **Acceptation** invitation valide — membre ajouté, invitation mise à jour
- [ ] **Mauvais utilisateur** (token / compte) — refus propre
- [ ] **`remove_entity_member`** — impossible de retirer le **dernier** owner → erreur `LAST_OWNER_PROTECTED`
- [ ] **`update_entity_member_role`** — impossible de rétrograder le **dernier** owner → idem

### RPC rapides (depuis l’app ou SQL avec JWT test)

```sql
SELECT public.accept_invitation('<token_uuid_expiré>'::uuid);
-- Attendu : ok=false, error adapté (invitation invalide / expirée).

SELECT public.remove_entity_member('<entity>'::uuid, '<user_owner_seul>'::uuid);
-- Attendu : ok=false, error='LAST_OWNER_PROTECTED' si seul owner.

SELECT public.update_entity_member_role(
  '<entity>'::uuid,
  '<user>'::uuid,
  'manager'::public.app_role
);
-- Attendu : LAST_OWNER_PROTECTED si tentative de rétrograder le dernier owner.
```

---

## 4. Documents & Storage

- [ ] **Upload document** OK (bucket / RLS / taille)
- [ ] **Soft delete** document OK (`deleted_at` / flux UI, pas de hard delete client requis)
- [ ] **Cleanup orphan** (job / Edge / script prévu) exécuté ou planifié post-release si applicable
- [ ] **Signed URL** : durée de vie courte, expiration observée
- [ ] **Aucun path objet** contenant de PII brute (email, nom complet, téléphone en clair dans la clé)

**Storage :** vérifier un objet récent dans le dashboard Storage (préfixe anonymisé / IDs uniquement).

---

## 5. Quotas & Freemium

- [ ] **`start_trial`** — démarrage essai OK (RPC `start_trial`, `_days` borné côté client)
- [ ] **Essai déjà consommé** — second appel refusé côté serveur
- [ ] **Quota propriétés** — plafond respecté (refus explicite)
- [ ] **Quota entités** — idem
- [ ] **Quota documents** — idem
- [ ] **Quota invitations** — pending + créations 24h (trigger `enforce_invitation_quota` si actif)

**Sanity check :** compte FREE de test + compte PRO de test — comportements distincts confirmés.

---

## 6. Edge Functions

Fonctions concernées : `generate-monthly-notices`, `send-rent-reminders` (ajuster si d’autres en prod).

- [ ] **`CRON_SECRET`** défini en prod ; appels cron avec header `x-cron-secret` correct
- [ ] **Verrou advisory** — `try_edge_function_lock` : second run cron concurrent → réponse `skipped` / `409` / `already_running` (pas de double traitement métier)
- [ ] **Quotas journaliers** par entité — dépasser artificiellement le plafond → refus / skip contrôlé
- [ ] **`skippedQuota`** présent dans la réponse JSON et cohérent après scénario quota
- [ ] **Logs** : pas d’email / téléphone complets en clair (masquage / hash)
- [ ] **Double exécution parallèle** testée (deux invocations quasi simultanées) — une seule « gagne » le lock

**Manuel (JWT utilisateur) :** `entityId` obligatoire + rôle owner/manager/accountant — sinon `400` / `403`.

---

## 7. UX critique

Parcours **desktop puis mobile** (viewport ~390px).

- [ ] **Onboarding** — création compte / première entité sans impasse
- [ ] **Création entité** — OK + redirection / état cohérent
- [ ] **Création bail** — sauvegarde + affichage liste
- [ ] **Génération quittance** — PDF / document attendu
- [ ] **Upload document** — feedback succès / erreur
- [ ] **Dashboard mobile** — cartes lisibles, pas de débordement horizontal bloquant
- [ ] **Erreurs** — messages compréhensibles utilisateur (pas de stack brute)

---

## 8. Smoke tests mobile

Sur appareil réel ou simulateur iOS / Android.

- [ ] Login / logout
- [ ] Upload image / document
- [ ] Navigation onglets / bottom bar
- [ ] Changement d’**entité** active
- [ ] Notifications / toasts (pas de spam, texte correct)
- [ ] **Responsive** — écrans courts, clavier ouvert (champs formulaires)

---

## 9. Rollback & Ops

- [ ] **Backup DB** récent (snapshot / PITR) daté avant la fenêtre de release
- [ ] **Migrations** identifiées : ordre d’application et éventuel script down / correctif documenté
- [ ] **Plan de rollback** connu (restaure backup vs migration inverse — décision préalable)
- [ ] **Variables d’environnement** front + Supabase : URL, clés anon, redirect URLs, feature flags
- [ ] **Secrets cron** (`CRON_SECRET`) et clés tierces (email, SMS) vérifiés sur l’environnement prod

---

## 10. Risques résiduels connus

À lire avant go / no-go ; ne pas traiter dans cette checklist comme des régressions.

| Risque | Détail |
|--------|--------|
| **Messages `error.message`** | Certaines surfaces peuvent encore exposer `error.message` hors périmètre Sprint 7 — rester vigilant sur les nouveaux écrans. |
| **Storage DELETE** | La suppression d’objets storage peut rester possible pour des **rôles privilégiés** — acceptable si documenté ; vérifier les comptes de service. |
| **Observabilité avancée** | Traces / métriques / alerting fins non finalisés — monitoring basique (logs Supabase, Edge) seulement. |
| **Purge différée** | Pas de purge automatique agressive des données soft-deleted — plan manuel ou release ultérieure. |

---

## Synthèse release

| Champ | Valeur |
|--------|--------|
| Version / tag | |
| Commit | |
| Migrations | |
| Exécuteur checklist | |
| Date / heure | |
| Go / No-Go | |
