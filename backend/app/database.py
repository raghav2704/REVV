
import os

from dotenv import load_dotenv
from sqlalchemy import create_engine, event
from sqlalchemy.engine import make_url
from app.security import PRODUCTION
from sqlalchemy.orm import DeclarativeBase, sessionmaker

# Tests set REVV_IGNORE_DOTENV=1 so a developer's private .env can never change them.
if os.getenv("REVV_IGNORE_DOTENV") != "1":
    load_dotenv()

def runtime_database_url() -> str:
    """The URL the app connects with.

    - Render's ``postgres://`` / ``postgresql://`` URLs are normalised for psycopg 3.
    - When REVV_DB_APP_ROLE and REVV_DB_APP_PASSWORD are set, the app connects as that
      restricted role (created by scripts/setup_db.py) instead of the database owner.
    """
    url = os.getenv("DATABASE_URL", "postgresql+psycopg://localhost/revv_db")
    for prefix in ("postgres://", "postgresql://"):
        if url.startswith(prefix):
            url = "postgresql+psycopg://" + url[len(prefix):]
    if os.getenv("REVV_DB_PRIVATE_NETWORK") == "1" and "sslmode=" not in url:
        url += ("&" if "?" in url else "?") + "sslmode=require"  # never fall back to plaintext
    role, password = os.getenv("REVV_DB_APP_ROLE"), os.getenv("REVV_DB_APP_PASSWORD")
    if role and password:
        url = make_url(url).set(username=role, password=password).render_as_string(hide_password=False)
    return url


DATABASE_URL = runtime_database_url()

if PRODUCTION:
    if not os.getenv("DATABASE_URL"):
        raise RuntimeError("Production requires an explicit DATABASE_URL")
    parsed = make_url(DATABASE_URL)
    sslmode = parsed.query.get("sslmode")
    # Render's internal network supports TLS but not certificate verification, so
    # sslmode=require is accepted only when that is declared explicitly.
    private_network = os.getenv("REVV_DB_PRIVATE_NETWORK") == "1" and sslmode == "require"
    if parsed.host not in {None, "localhost", "127.0.0.1", "::1"} and sslmode != "verify-full" and not private_network:
        raise RuntimeError(
            "Remote production PostgreSQL requires sslmode=verify-full "
            "(or sslmode=require with REVV_DB_PRIVATE_NETWORK=1 on a private network)"
        )

engine = create_engine(DATABASE_URL, pool_pre_ping=True, hide_parameters=True)

if PRODUCTION:
    @event.listens_for(engine, "connect")
    def reject_privileged_runtime_role(connection, record):
        with connection.cursor() as cursor:
            cursor.execute("SELECT rolsuper OR rolcreatedb OR rolcreaterole FROM pg_roles WHERE rolname=current_user")
            row = cursor.fetchone()
            if row is None or row[0]:
                raise RuntimeError("Production database runtime role must not be privileged")

SessionLocal = sessionmaker(
    bind=engine,
    autoflush=False,
    autocommit=False,
)


class Base(DeclarativeBase):
    pass
