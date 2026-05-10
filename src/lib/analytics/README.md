# Analytics RENTLYA (Sprints 9.2.0 → 9.2.4)

Couche **privacy-first**, **désactivable**, **validée au runtime**, sans SDK analytics dans les composants React.

## Philosophie

- Aucune émission par défaut : `VITE_ANALYTICS_ENABLED` absent ou `false` ⇒ **NO-OP total** (pas de validation lourde, **aucun appel réseau**).
- Chaque événement autorisé est **whitelisté** dans `registry.ts` avec schéma de propriétés minimal (scalaires JSON uniquement).
- **9.2.1** : événements P0 **activation** uniquement (`onboarding.*`, `entity.created`, `property.created`, `tenant.created`, `lease.created`) — jamais de PII, jamais de montants, jamais de `page_view` global. Les appels métier passent par `track()` après **succès** des mutations Supabase concernées (ou lecture serveur pour `onboarding.started`).

## API

Toute émission d’événement passe par :

```ts
import { track } from "@/lib/analytics/track";
import { ANALYTICS_SOURCES } from "@/lib/analytics/mappings";

await track("onboarding.started", { source: ANALYTICS_SOURCES.ONBOARDING_WIZARD });
```

Ne jamais importer PostHog, Plausible, etc. dans des fichiers `*.tsx` : le SDK est limité à `posthogProvider.ts`, branché au démarrage via `initAnalyticsProviderFromEnv()` (`main.tsx` → `bootstrap.ts` → `setAnalyticsProvider()`).

## Variables d’environnement (`import.meta.env`)

| Flag | Variable Vite | Défaut |
|------|----------------|--------|
| `analytics.enabled` | `VITE_ANALYTICS_ENABLED` | `false` |
| `analytics.allow_p1_events` | `VITE_ANALYTICS_ALLOW_P1_EVENTS` | `false` (autorise les priorités **non p0** : p1/p2) |
| `analytics.sample_rate` | `VITE_ANALYTICS_SAMPLE_RATE` | `1` (0–1) |
| `analytics.environment` | `VITE_ANALYTICS_ENVIRONMENT` | sinon `import.meta.env.MODE` (en staging, fixer explicitement `staging`) |
| (PostHog) | `VITE_ANALYTICS_KEY` | clé projet PostHog ; vide ⇒ **noop**, aucun `posthog.init` |
| (PostHog) | `VITE_ANALYTICS_HOST` | optionnel ; défaut `https://eu.i.posthog.com` (sans slash final) |

Pas de `localStorage` pour ces flags.

### 9.2.4 — PostHog (staging smoke)

1. `.env.staging` (ou équivalent) : `VITE_ANALYTICS_ENABLED=true`, `VITE_ANALYTICS_ENVIRONMENT=staging`, `VITE_ANALYTICS_KEY=<clé>`, `VITE_ANALYTICS_HOST` si instance self-host / autre région.
2. Lancer l’app en staging, déclencher dans l’UI : démarrage onboarding → `onboarding.started` ; création entité → `entity.created` ; ouverture paywall → `billing.paywall_opened`.
3. Dans PostHog (Live events), vérifier les propriétés : pas d’email, nom, token, montants bruts, ni IDs sensibles — uniquement champs whitelist du registre + meta `analytics_*` / `context_*`.
4. Avec `VITE_ANALYTICS_ENABLED=false` (ou clé absente) : aucun événement réseau PostHog, provider reste `noop`.

## Ajouter un événement

1. Ajouter le nom dans `types.ts` (`ANALYTICS_EVENT_NAMES` + typage).
2. Ajouter l’entrée dans `ANALYTICS_REGISTRY` (`registry.ts`) : `category`, `priority`, `allowedProps`, `sampleEligible`, `schemaVersion`.
3. Définir les propriétés dans `allowedProps` (types `string` \| `number` \| `boolean`, optionnel explicite).
4. **Ne pas** brancher l’appel dans les pages tant que le produit / la privacy review ne l’ont pas validé.

## Règles interdites

- Importer un SDK analytics dans un composant React.
- Émettre un événement non présent dans le registre.
- Ajouter des props non déclarées ou des objets imbriqués arbitraires.
- Coupler cette couche à Supabase ou à un backend analytics.
- Activer le tracking réel P0 sans revue produit / juridique.

## Workflow de revue

1. **Produit** : nom d’événement stable, catégorie, priorité, échantillonnage.
2. **Privacy** : liste blanche de propriétés, absence de données personnelles inutiles.
3. **Engineering** : PR dédiée, tests sur `track` / schéma / garde-fous.
4. **Release** : variables d’environnement documentées pour chaque environnement.

## Fichiers

| Fichier | Rôle |
|---------|------|
| `track.ts` | `track()` + sélection du provider |
| `registry.ts` | Événements autorisés |
| `schema.ts` | Validation des payloads |
| `guards.ts` | Priorité non-p0, échantillonnage |
| `buckets.ts` | Taux effectif par priorité |
| `context.ts` | `locale`, `platform`, `app_version`, `taxonomy_version`, `sent_at` |
| `flags.ts` | Lecture `import.meta.env` |
| `provider.ts` | Réexport `AnalyticsProvider`, factory PostHog, bootstrap |
| `bootstrap.ts` | `initAnalyticsProviderFromEnv()` — noop si désactivé ou sans clé ; sinon import dynamique PostHog |
| `posthogProvider.ts` | **Seul** import `posthog-js` ; autocapture / pageview / replay / heatmaps désactivés |
| `noopProvider.ts` | Implémentation sans effet par défaut |
| `types.ts` | Contrats TypeScript |
| `mappings.ts` | Sources autorisées + helpers (`entity_type`, `country_code`, `property_type`, `lease_frequency`, `has_*`) |
