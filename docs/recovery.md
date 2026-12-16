# Conversation backup and recovery

## Schedule verified snapshots

The optional backup service reads the local data volume as read-only, with networking disabled. Enable it on the trusted host after the first conversation has been saved.

```powershell
docker compose --profile backups up -d travel-backup
docker compose logs --tail 10 travel-backup
```

The worker takes a snapshot on startup and every 24 hours after success. It retries after five minutes if either database is missing or fails verification. For an immediate additional snapshot use

```powershell
docker compose run --rm --no-deps travel-backup snapshot /data /backups
```

Each successful snapshot appears under `.runtime/backups/<UTC timestamp>` with two SQLite files and a SHA-256 manifest. The worker uses SQLite online backup for each file, checks the schema and database integrity, then rehearses restoration in a temporary directory before publishing the snapshot. Each file is consistent individually. An in-flight request can fall between the two snapshots. Quiesce writes first if the exact quota boundary matters.

**Treat snapshots as private conversation data.** They include messages, saved responses, account identifiers, deletion markers and quotas. They can retain data deleted since the snapshot. Restrict host permissions, use encrypted storage, keep an independent off-device copy and set a retention policy. The worker never prunes existing snapshots. Monitor available space, backup age and failure logs. Checksums detect accidental damage. Protect the manifest and snapshot together from tampering.

Account configuration, API credentials, browser history, and saved browser flights are outside these databases. Keep a separate protected record of configuration and ownership. Preserve account names when recovering. Restoring an older snapshot can resurrect deleted records and roll back quota counters.

## Recover into a fresh volume

Choose an unused volume name and replace the timestamp below with a verified snapshot directory. This operation refuses a nonempty destination. Keep the existing data volume until recovery has been validated.

```powershell
docker volume create travel-recovery-01
docker compose run --rm --no-deps -v travel-recovery-01:/restored travel-backup restore /backups/<UTC-timestamp> /restored
```

For cutover, stop the supervisor and backup worker. Put this override in `.runtime/recovered.yaml` and use both Compose files consistently.

```yaml
volumes:
  travel-conversations:
    external: true
    name: travel-recovery-01
```

```powershell
docker compose stop travel-supervisor travel-backup
docker compose -f docker-compose.yaml -f .runtime/recovered.yaml up -d --force-recreate travel-supervisor
```

Verify sign-in, a known conversation, account separation, and deletion history before allowing new writes. Reconcile deletions and quotas since the snapshot. Restart the worker with the same override once verified. For rollback before new writes, recreate the supervisor with the original Compose file alone. Avoid removing volumes during either procedure.
