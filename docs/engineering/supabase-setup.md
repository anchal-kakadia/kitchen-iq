# Supabase setup

KitchenIQ uses Supabase for authentication, household-owned pantry data, private grocery images, and later scheduled expiry jobs. The mobile app only receives the project URL and publishable key; never add a database password, service-role key, or secret key to an Expo environment variable.

## Initial connection

1. Sign in to an Expo account and a Supabase account.
2. Link the project to EAS and create or link the Supabase project:

   ```bash
   npx eas-cli@latest init
   npx eas-cli@latest integrations:supabase:connect
   ```

   Choose the data region deliberately. It cannot be changed after project creation.

3. The command writes `.env.local` with the public project URL and publishable key. If you set them manually instead, copy `.env.example` to `.env.local` and add only those two values.
4. Run all SQL migrations in `supabase/migrations/` in filename order through the Supabase SQL Editor, or use the Supabase CLI once it is configured.
5. Restart Expo after environment variables change:

   ```bash
   npx expo start --tunnel --clear
   ```

## Security model

The migration creates one profile and one household for each new authenticated user. Every pantry row belongs to a household, and Row Level Security checks that the authenticated user is a member of that household before it can be read or changed. The public URL and publishable key are safe to embed only because those policies are enabled.

The app requires authentication before household screens are available. Signup creates the profile and household through the database trigger. Email confirmation may be required by the Supabase project's Auth configuration; after confirming in email, return to the app and sign in with the password.

The second migration adds a household preference document and validates member fields. Account membership and the people a user cooks for are distinct: the bounded preference document contains per-person allergies/diets, while `household_members` defines access rights. Saving the survey is atomic. Future member-level collaboration can normalize the preference document without granting family profiles login access.

The UI waits for successful database writes before navigating or changing inventory. Session-specific providers are remounted when the account changes. The SQL policies remain the authorization boundary; client filtering is defense in depth.

## Required cloud verification

These steps are release gates, not claims of completed verification:

1. Apply all migrations to staging and enable email/password authentication with email confirmation.
2. Create two test accounts and confirm each receives a distinct household.
3. Finish onboarding, add/edit/consume/delete an item, restart the app, and verify the persisted state.
4. Using each authenticated test account, attempt reads and writes against the other household; verify denial by RLS.
5. Verify updates cannot change a pantry item's household or original author.
6. Switch accounts and confirm no previous household data remains visible.
7. Disconnect the network and verify failed writes preserve form input and do not show success.

No cloud verification has been performed in this checkout yet. Embedded PostgreSQL tests now exercise the migration SQL, household RLS, scan claims, and atomic confirmation against stand-in Auth/Storage schemas. Also verify the real private grocery-images bucket, upload permissions, image deletion, and the hourly cleanup job before release.
