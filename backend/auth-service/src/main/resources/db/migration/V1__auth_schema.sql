CREATE TABLE users (
    id            BIGSERIAL PRIMARY KEY,
    name          VARCHAR(120) NOT NULL,
    email         VARCHAR(200) NOT NULL UNIQUE,
    mobile        VARCHAR(20)  NOT NULL UNIQUE,
    password_hash VARCHAR(100),
    role          VARCHAR(30)  NOT NULL DEFAULT 'CUSTOMER',
    referral_code VARCHAR(20)  NOT NULL UNIQUE,
    referred_by   VARCHAR(20),
    verified      BOOLEAN      NOT NULL DEFAULT FALSE,
    created_at    TIMESTAMPTZ  NOT NULL DEFAULT now()
);

CREATE TABLE otp_challenges (
    id         BIGSERIAL PRIMARY KEY,
    mobile     VARCHAR(20) NOT NULL,
    code_hash  VARCHAR(100) NOT NULL,
    purpose    VARCHAR(30) NOT NULL,
    attempts   INT NOT NULL DEFAULT 0,
    expires_at TIMESTAMPTZ NOT NULL,
    consumed   BOOLEAN NOT NULL DEFAULT FALSE,
    created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX idx_otp_mobile ON otp_challenges (mobile, created_at DESC);

-- Local equivalent of the production Redis blacklist/session store:
-- refresh tokens are hashed at rest, rotated on every use, and a reuse
-- of an already-rotated token revokes the whole session family.
CREATE TABLE refresh_tokens (
    id           BIGSERIAL PRIMARY KEY,
    user_id      BIGINT NOT NULL REFERENCES users (id),
    family_id    VARCHAR(64) NOT NULL,
    token_hash   VARCHAR(100) NOT NULL UNIQUE,
    expires_at   TIMESTAMPTZ NOT NULL,
    revoked      BOOLEAN NOT NULL DEFAULT FALSE,
    replaced_by  VARCHAR(100),
    created_at   TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX idx_refresh_family ON refresh_tokens (family_id);
CREATE INDEX idx_refresh_user ON refresh_tokens (user_id);
