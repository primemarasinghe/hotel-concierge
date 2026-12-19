from pydantic_settings import BaseSettings, SettingsConfigDict


class Settings(BaseSettings):
    model_config = SettingsConfigDict(env_file=(".env", "../.env"), extra="ignore")

    database_url: str = "postgresql+psycopg://hotel:hotel@localhost:5432/hotel"
    openai_api_key: str = ""
    openai_model: str = "gpt-4o-mini"
    embedding_model: str = "text-embedding-3-small"
    embedding_dim: int = 1536
    admin_token: str = "change-me"          # simple shared token for the staff dashboard
    jwt_secret: str = "change-me-jwt-secret"  # sign per-property JWT tokens
    cors_origins: str = "*"                 # comma-separated list; use * for dev only
    history_turns: int = 20                 # past messages fed back to the agent
    max_tool_rounds: int = 8

    # ── Google OAuth (optional — admin panel) ───────────────────────────────
    # Set GOOGLE_CLIENT_ID to enable "Sign in with Google" on the admin panel.
    # ALLOWED_ADMIN_EMAILS is a comma-separated list of authorized Google emails.
    google_client_id: str = ""
    allowed_admin_emails: str = ""

    # ── Email (optional) ─────────────────────────────────────────────────────
    # Leave smtp_host empty to disable all email (safe default for dev/demo).
    smtp_host: str = ""
    smtp_port: int = 587           # 587 = STARTTLS, 465 = SSL
    smtp_user: str = ""
    smtp_pass: str = ""
    smtp_tls: bool = True          # STARTTLS on port 587; set False for plain SMTP
    email_from: str = ""           # sender address; falls back to smtp_user if empty
    email_from_name: str = "Hotel Concierge"
    staff_email: str = ""          # where new-booking alerts are sent
    email_enabled: bool = True

    # ── Public website URL ────────────────────────────────────────────────────
    # Required in production. Used to build PayHere return/cancel URLs.
    # e.g. APP_URL=https://villa.example.com
    app_url: str = ""

    # ── PayHere (optional — sandbox) ─────────────────────────────────────────
    # Get credentials from sandbox.payhere.lk → Sign In → Settings
    # payhere_notify_url must be publicly reachable for PayHere to POST to it.
    # Use ngrok for local dev: ngrok http 8000  → set https://xxxx.ngrok.io/api/payhere/notify
    # PAYHERE_RETURN_URL / PAYHERE_CANCEL_URL override the APP_URL-derived defaults.
    payhere_merchant_id: str = ""
    payhere_merchant_secret: str = ""
    payhere_sandbox: bool = True
    payhere_notify_url: str = ""
    payhere_return_url: str = ""
    payhere_cancel_url: str = ""

    # ── WhatsApp Gateway (optional — ADA SLTMobitel) ─────────────────────────
    # Credentials are assigned by the gateway admin when your project is created.
    # Portal: https://wa-gateway.raccoon-ai.io/ui/#/portal
    # WA_GATEWAY_SECRET  — the gateway sends this in X-Gateway-Secret; we reject mismatches
    # WA_PROJECT_CODE    — identifies our project (sent back in X-Gateway-Project)
    # WA_SLUG            — which property this WhatsApp number serves
    # WA_PROJECT_KEY     — project key for outbound messages via ADA Gateway Send API
    # WA_SEND_URL        — full URL to the ADA Gateway send endpoint (provided by supervisor)
    wa_gateway_secret: str = ""
    wa_project_code: str = ""
    wa_slug: str = "leisureville-sigiriya"
    wa_project_key: str = ""
    wa_send_url: str = ""


settings = Settings()
