-- Nullable for existing OTP-only users; they can set a password through password recovery.
ALTER TABLE users ADD COLUMN IF NOT EXISTS password_hash TEXT;

-- OTP challenges already hold hashed signup, login, email-change, and reset codes.
-- Keep reset challenges in this table to retain its expiry/attempt/reuse protections.
CREATE INDEX IF NOT EXISTS otp_challenges_type_expiry_idx
  ON otp_challenges (challenge_type, expires_at DESC);
