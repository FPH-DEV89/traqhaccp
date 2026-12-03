# Sauvegarde et restauration de la base (Supabase)

- **Quoi** : export JSON gzip de toutes les tables du schéma `public` (≈ 8 Ko pour 125 lignes).
- **Quand** : chaque jour à 05h30 (Europe/Paris), cron Hermes « TraqHACCP backup Supabase » (`scripts/traqhaccp_backup.py`).
- **Où** : Google Drive de florian.philibert@gmail.com, dossier `TraqHACCP-backups`, rotation 30 jours.
- **Alerte** : message Telegram seulement en cas d'échec (silence si tout va bien).
- **Pourquoi** : l'offre Supabase du projet n'a ni sauvegardes quotidiennes ni PITR.

## Restaurer
1. Télécharger le dernier `traqhaccp-AAAA-MM-JJ_HHMM.json.gz` et le décompresser : `{ "exported_at", "tables": { "<table>": [ {ligne}, … ] } }`.
2. Rétablir le schéma si besoin : `supabase/migrations/0001_init.sql`.
3. Réinsérer table par table (clé service_role, qui contourne la RLS), parents d'abord (`establishments`, puis `memberships`, puis le reste) :
   `POST {SUPABASE_URL}/rest/v1/<table>` avec `Prefer: resolution=merge-duplicates` et le tableau JSON de la table en corps.
