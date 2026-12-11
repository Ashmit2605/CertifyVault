CREATE TABLE public.holder_email_otps (
  id serial PRIMARY KEY,
  user_id integer NOT NULL REFERENCES public.users(id),
  otp_hash varchar(64) NOT NULL,
  proof_hash varchar(64),
  claim_id integer REFERENCES public.credential_claims(id),
  expires_at timestamp with time zone NOT NULL,
  proof_expires_at timestamp with time zone,
  attempts integer NOT NULL DEFAULT 0,
  verified_at timestamp with time zone,
  consumed_at timestamp with time zone,
  created_at timestamp with time zone NOT NULL DEFAULT now()
);

CREATE INDEX holder_email_otps_user_idx
  ON public.holder_email_otps (user_id, created_at);

CREATE INDEX holder_email_otps_expiry_idx
  ON public.holder_email_otps (expires_at);

CREATE INDEX holder_email_otps_claim_idx
  ON public.holder_email_otps (claim_id);
