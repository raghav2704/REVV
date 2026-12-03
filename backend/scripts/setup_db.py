"""Create or update REVV's database schema. Safe to run on every deploy.

    python scripts/setup_db.py              # apply what's missing
    python scripts/setup_db.py --baseline   # existing DB: record current migrations as applied, run nothing
    python scripts/setup_db.py --status     # list applied / pending migrations

Connects with DATABASE_URL as the database *owner* (the app itself connects as
the restricted role from REVV_DB_APP_ROLE). Steps:
  1. Model-defined tables (users, sessions, vehicles, images, makes, models).
  2. SQL files in migrations/ in name order, each once, recorded in schema_migrations
     with a checksum; a changed, already-applied file stops the run.
  3. When REVV_DB_APP_ROLE and REVV_DB_APP_PASSWORD are set: create or update that
     role as LOGIN with no SUPERUSER/CREATEDB/CREATEROLE, and grant only data access.
Never prints connection strings or passwords.
"""

import argparse
import hashlib
import os
import sys
from pathlib import Path

import psycopg
from psycopg import sql

ROOT = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(ROOT))
MIGRATIONS = ROOT / "migrations"


def owner_url() -> str:
    url = os.environ.get("DATABASE_URL", "postgresql://localhost/revv_db")
    for prefix in ("postgresql+psycopg://", "postgres://"):
        if url.startswith(prefix):
            url = "postgresql://" + url[len(prefix):]
    if os.environ.get("REVV_DB_PRIVATE_NETWORK") == "1" and "sslmode=" not in url:
        url += ("&" if "?" in url else "?") + "sslmode=require"
    return url


def checksum(path: Path) -> str:
    return hashlib.sha256(path.read_bytes()).hexdigest()


def create_model_tables():
    os.environ.setdefault("REVV_ENV", "development")
    from sqlalchemy import create_engine

    from app.database import Base
    import app.models  # noqa: F401  (registers vehicles, images, makes, models)
    import app.models.user  # noqa: F401
    import app.models.user_session  # noqa: F401

    engine = create_engine("postgresql+psycopg://" + owner_url()[len("postgresql://"):])
    Base.metadata.create_all(engine, checkfirst=True)
    engine.dispose()


def ensure_ledger(cursor):
    cursor.execute(
        """CREATE TABLE IF NOT EXISTS schema_migrations (
               filename TEXT PRIMARY KEY,
               checksum TEXT NOT NULL,
               applied_at TIMESTAMPTZ NOT NULL DEFAULT NOW())"""
    )


def applied(cursor) -> dict[str, str]:
    cursor.execute("SELECT filename, checksum FROM schema_migrations")
    return dict(cursor.fetchall())


def ensure_app_role(cursor, database: str):
    role, password = os.environ.get("REVV_DB_APP_ROLE"), os.environ.get("REVV_DB_APP_PASSWORD")
    if not (role and password):
        print("app role: not configured (REVV_DB_APP_ROLE / REVV_DB_APP_PASSWORD unset)")
        return
    if len(password) < 24:
        sys.exit("REVV_DB_APP_PASSWORD must be at least 24 characters")
    cursor.execute("SELECT 1 FROM pg_roles WHERE rolname = %s", (role,))
    verb = "ALTER" if cursor.fetchone() else "CREATE"
    cursor.execute(
        sql.SQL("{} ROLE {} LOGIN NOSUPERUSER NOCREATEDB NOCREATEROLE NOREPLICATION PASSWORD {}").format(
            sql.SQL(verb), sql.Identifier(role), sql.Literal(password)
        )
    )
    ident = sql.Identifier(role)
    for statement in (
        "GRANT CONNECT ON DATABASE {db} TO {role}",
        "GRANT USAGE ON SCHEMA public TO {role}",
        "GRANT SELECT, INSERT, UPDATE, DELETE ON ALL TABLES IN SCHEMA public TO {role}",
        "GRANT USAGE, SELECT, UPDATE ON ALL SEQUENCES IN SCHEMA public TO {role}",
        "ALTER DEFAULT PRIVILEGES IN SCHEMA public GRANT SELECT, INSERT, UPDATE, DELETE ON TABLES TO {role}",
        "ALTER DEFAULT PRIVILEGES IN SCHEMA public GRANT USAGE, SELECT, UPDATE ON SEQUENCES TO {role}",
    ):
        cursor.execute(sql.SQL(statement).format(db=sql.Identifier(database), role=ident))
    # The app must never alter the migration ledger.
    cursor.execute(sql.SQL("REVOKE ALL ON schema_migrations FROM {}").format(ident))
    print(f"app role: {'created' if verb == 'CREATE' else 'updated'} {role} with data-only privileges")


def main():
    parser = argparse.ArgumentParser()
    parser.add_argument("--baseline", action="store_true")
    parser.add_argument("--status", action="store_true")
    args = parser.parse_args()
    files = sorted(MIGRATIONS.glob("[0-9][0-9][0-9]_*.sql"))

    if not args.status and not args.baseline:
        create_model_tables()
    with psycopg.connect(owner_url()) as connection:
        with connection.cursor() as cursor:
            ensure_ledger(cursor)
            done = applied(cursor)
            if args.status:
                for path in files:
                    print(("applied " if path.name in done else "pending ") + path.name)
                return
            for path in files:
                digest = checksum(path)
                if path.name in done:
                    if done[path.name] != digest:
                        sys.exit(f"{path.name} changed after it was applied; add a new migration instead")
                    continue
                if not args.baseline:
                    body = path.read_text().replace("BEGIN;", "").replace("COMMIT;", "")
                    cursor.execute(body)
                cursor.execute(
                    "INSERT INTO schema_migrations (filename, checksum) VALUES (%s, %s)", (path.name, digest)
                )
                print(("recorded " if args.baseline else "applied ") + path.name)
            if not args.baseline:
                ensure_app_role(cursor, connection.info.dbname)
        connection.commit()
    print("database ready")


if __name__ == "__main__":
    main()
