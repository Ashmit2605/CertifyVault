ALTER TABLE public.credential_claim_tokens
  ADD COLUMN claim_code_hash varchar(64);

CREATE UNIQUE INDEX credential_claim_tokens_code_unique
  ON public.credential_claim_tokens (claim_code_hash)
  WHERE claim_code_hash IS NOT NULL;
