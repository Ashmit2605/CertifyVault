# Backend Server

This backend folder contains the Express server for the CertifyVault project.
It uses TypeScript, Drizzle ORM, PostgreSQL, and a clean service/controller router architecture.

## Project Structure

```
server/
├── src/
│   ├── index.ts
│   ├── routes/
│   │   ├── auth.routes.ts
│   │   ├── certificate.routes.ts
│   │   └── verification.routes.ts
│   ├── controllers/
│   │   ├── certificate.controller.ts
│   │   └── verification.controller.ts
│   ├── services/
│   │   ├── certificate.service.ts
│   │   ├── blockchain.service.ts
│   │   └── verification.service.ts
│   ├── db/
│   │   ├── index.ts
│   │   ├── schema.ts
│   │   └── migrations/
│   └── middleware/
│       └── auth.middleware.ts
├── drizzle.config.ts
├── package.json
├── tsconfig.json
└── .env
```

## Features

- Express API server with JSON body parsing and CORS support
- PostgreSQL connection via Drizzle ORM
- Separate route, controller, service, and middleware layers
- Drizzle migration configuration and SQL schema support
- Issuer-scoped certificate issuance, listings, downloads, retries, and revocation
- Final-PDF SHA-256, Ed25519-signed issuance proofs, and private Google Cloud Storage or local file storage
- Holder claims, recipient records, invitation outbox delivery, privacy controls, and revocable share links
- W3C Verifiable Credential Data Model 2.0 credentials with EdDSA RDFc 2022 Data Integrity proofs
- Durable, idempotent CSV import jobs processed by a background worker
- WebAuthn passkey registration, authentication, and authenticator revocation for holder step-up verification
- Polygon Amoy-compatible Solidity registry and transaction confirmation tracking
- Backend-generated certificate audit records

## Environment Variables

Copy `.env.example` to `.env` in this folder and provide your local PostgreSQL connection string and Clerk **secret** key. Set the website's `VITE_CLERK_PUBLISHABLE_KEY` in `Website/.env.local`. Both Clerk keys must belong to the same Clerk application/environment. Set `FRONTEND_URL` to the exact website origin (scheme + host + port, no path); add more origins in `CLERK_AUTHORIZED_PARTIES` as a comma-separated list. Never put Clerk secret keys in the frontend.

```env
PORT=5000
CLERK_SECRET_KEY=sk_test_your_secret_key_here
FRONTEND_URL=http://localhost:5173
CLERK_AUTHORIZED_PARTIES=http://localhost:5173
POSTGRES_USER=certifyvault_local
POSTGRES_PASSWORD=<generated-64-character-hex-value>
POSTGRES_DB=certifyvault_local
POSTGRES_PORT=5432
DATABASE_URL=postgresql://certifyvault_local:<same-generated-hex-value>@127.0.0.1:5432/certifyvault_local
```

> Do not commit `.env` to source control.
> For staging and production, inject secrets from the deployment platform's secret manager instead of copying a developer `.env` file. Use HTTPS frontend origins, a TLS-enabled database connection, dedicated signing keys, and a persistent private storage volume. Do not reuse test keys or registrar wallets in production.

The website also needs `VITE_CLERK_PUBLISHABLE_KEY`, `VITE_API_URL=http://localhost:5000/api`, and optionally `VITE_BLOCKCHAIN_EXPLORER_URL` for transaction links.

Certificate issuance requires the following additional backend configuration:

- `CERTIFICATE_STORAGE_PROVIDER`: `gcs` for Google Cloud Storage, or `local` for development (default).
- `GCS_BUCKET_NAME`: name of the private Cloud Storage bucket used when the provider is `gcs`. The backend uses Google Application Default Credentials (ADC); it does not expose object URLs.
- `GOOGLE_APPLICATION_CREDENTIALS`: optional local-development path to a service-account JSON key file. Prefer `gcloud auth application-default login` locally and Workload Identity Federation or an attached service account in hosted environments. Never commit service-account key files.
- `CERTIFICATE_STORAGE_PATH`: local storage directory and source for the one-time GCS migration. Existing certificate IDs, storage keys, database records, download routes, and SHA-256 validation remain unchanged.

To configure GCS, create a bucket with uniform bucket-level access and Public Access Prevention enforced. Create a dedicated runtime service account and grant it `Storage Object Admin` scoped to this bucket; avoid project-wide permissions. For local development, authenticate using `gcloud auth application-default login` or set `GOOGLE_APPLICATION_CREDENTIALS` to a service-account JSON file stored outside the repository. Set `CERTIFICATE_STORAGE_PROVIDER=gcs` and `GCS_BUCKET_NAME` in the backend environment.

To migrate existing local PDFs, stop the backend, keep `CERTIFICATE_STORAGE_PATH` pointed at the existing `private-certificates` directory, configure ADC and `GCS_BUCKET_NAME`, and run `npm run migrate:certificates:gcs` from `Backend/server`. It uploads and verifies every object using SHA-256, safely skips matching objects if rerun, and does not delete local files. Keep those files until the migration is verified and a suitable backup/retention policy is in place. Start the backend with `CERTIFICATE_STORAGE_PROVIDER=gcs` after migration; new single and bulk certificate issuance then stores PDFs in GCS.

- `ISSUE_ATTACHMENT_STORAGE_PROVIDER`: `local` or `gcs`; defaults to `CERTIFICATE_STORAGE_PROVIDER` and then `local`.
- `ISSUE_ATTACHMENT_STORAGE_PATH`: private local directory for issue files; defaults to `Backend/server/private-issue-attachments`. GCS uses the existing `GCS_BUCKET_NAME` and ADC configuration.

- `PUBLIC_CREDENTIAL_URL`: public HTTPS website origin used to generate permanent `/credentials/:certificateId` links (HTTP is accepted only for localhost). It defaults to the first origin in `FRONTEND_URL`.
- `PUBLIC_VERIFICATION_URL`: public HTTPS base for backend-stored signed verification proofs and legacy direct-verification QR links. New PDFs use `PUBLIC_CREDENTIAL_URL` for their QR page.
- `CERTIFICATE_QR_KEY_ID`, `CERTIFICATE_QR_PRIVATE_KEY_BASE64`, and `CERTIFICATE_QR_PUBLIC_KEYS`: Ed25519 signing and verification keys. Keep the private key only on the backend; the JSON public-key map can retain older IDs during key rotation.
- `VC_ISSUER_KEYS_JSON`: issuer-ID keyed JSON objects containing `publicKeyMultibase` and `secretKeyMultibase`. Each new credential is issued as a VC Data Model 2.0 JSON-LD credential with an `eddsa-rdfc-2022` proof and a self-resolving `did:key` issuer. Keep private multibase keys only in a secret manager; never reuse the QR signing key. Every active issuer that issues credentials must have its own entry.
- `BLOCKCHAIN_NETWORK`, `BLOCKCHAIN_CHAIN_ID`, `BLOCKCHAIN_RPC_URL`, `BLOCKCHAIN_CONTRACT_ADDRESS`, `BLOCKCHAIN_PRIVATE_KEY`, and `BLOCKCHAIN_CONFIRMATIONS`: registrar integration configuration. For Polygon Amoy, use chain ID `80002`. The registrar key must have testnet gas.
- `PASSKEY_RP_ID`: WebAuthn relying-party domain (use `localhost` for local development and the exact registrable website domain in production). `FRONTEND_URL` supplies the exact allowed origins.
- `EMAIL_API_URL`, `EMAIL_API_KEY`, and `EMAIL_FROM`: email REST-provider settings used by the durable claim-invitation outbox. The worker remains disabled until all three are configured.

New PDF QR codes open the stable public credential page using only the credential ID. The signed issuer-bound verification proof remains in backend-managed certificate metadata and is checked by the public API; no verification or claim token appears in the public URL. Existing PDFs keep their previously generated QR URLs. The public page validates the proof, lifecycle state, and chain proof when applicable; it returns only the credential title, issuer institution, issue date, and verification state. It does not expose recipient details or grant access to the private PDF.

Generate a signing key pair locally and configure the resulting Base64 DER strings in the backend environment (do not commit them):

```powershell
node -e "const {generateKeyPairSync}=require('node:crypto'); const k=generateKeyPairSync('ed25519',{privateKeyEncoding:{type:'pkcs8',format:'der'},publicKeyEncoding:{type:'spki',format:'der'}}); console.log(JSON.stringify({privateKey:k.privateKey.toString('base64'),publicKey:k.publicKey.toString('base64')}))"
```

Set `CERTIFICATE_QR_PUBLIC_KEYS` to a JSON object such as `{"v1":"<public-key-base64>"}`. Use the same key ID in `CERTIFICATE_QR_KEY_ID`.

Generate a new VC key pair with the installed Multikey library and assign it to the matching database issuer ID. Run this only in a trusted terminal; protect the printed secret and place it in a secret manager rather than source control:

```powershell
node --input-type=module -e "import * as E from '@digitalbazaar/ed25519-multikey'; const key=await E.generate(); console.log(JSON.stringify(await key.export({publicKey:true,secretKey:true})))"
```

`VC_ISSUER_KEYS_JSON` example shape (replace the database ID and both key values):

```json
{"42":{"publicKeyMultibase":"z6Mk...","secretKeyMultibase":"z..."}}
```

Passkey options and verification are bound to `PASSKEY_RP_ID`, allowed `FRONTEND_URL` origins, five-minute single-use challenges, user verification, and monotonic authenticator counters. Passkeys provide an additional verification ceremony for a currently signed-in holder; they do not replace Clerk sign-in or account recovery. Losing all passkeys is recovered through the account provider, after which lost authenticators can be revoked in the holder security settings.

Bulk CSV import is stored as an idempotent job and per-row documents before processing. The worker retries stale `issuing` rows safely using a unique document-to-certificate idempotency key and reports row-specific validation/issuance errors. It handles CSV metadata only; PDF splitting and OCR are not supported.

## Installation

```bash
cd Backend/server
npm install
```

## Local PostgreSQL with Docker Compose

Docker Compose is for local development and disposable integration testing only. It binds PostgreSQL to `127.0.0.1` and uses a named volume; it is not a production database deployment.

1. If `.env` does not already exist, copy `.env.example` to `.env`. Never overwrite an existing `.env`.
2. Generate a password containing only hexadecimal characters, for example:

   ```powershell
   node -e "console.log(require('node:crypto').randomBytes(32).toString('hex'))"
   ```

3. Set `POSTGRES_PASSWORD` and the password part of `DATABASE_URL` to that same generated value in the ignored `.env` file.
4. Start the database and wait for its health check:

   ```bash
   docker compose --env-file .env up -d db
   docker compose --env-file .env ps
   ```

5. Do not run any migration command. The fresh migration scripts are disabled and no database migration is currently approved. The API readiness endpoint reports HTTP 503 until the database responds.

Do not run `docker compose down -v` unless you intend to permanently delete the local database volume. Do not copy local signing keys or test credentials to a production environment.

## Local Development

```bash
npm run dev
```

The server will start and listen on the port defined in `.env` or `5000` by default.

## Build and Run

```bash
npm run build
npm start
```

## Database / Drizzle

### Migration execution disabled; no migration approved

The legacy migration history at `src/db/migrations` is inconsistent. Do not replay its migrations against the current database, and do not run `db:check`, `db:generate`, `db:migrate`, or `db:push` against an existing database.

A fresh baseline was generated and is retained at `src/db/fresh-migrations` for future review only. It has not been applied or validated against a real database. The fresh migration runner and configuration are **NOT SAFE for execution** and do not guarantee database isolation. Existing databases must never use this baseline. No database migration is currently approved.

The `db:fresh:generate` and `db:fresh:migrate` package scripts are disabled and fail immediately without invoking Drizzle Kit. The fresh configuration and preflight code remain in the repository for inspection only; do not invoke them directly. Do not apply the manual OTP SQL or alter the legacy journal based on assumptions. Any future migration workflow requires a separately designed and reviewed plan.

The certificate issue flow adds an additive schema in `src/db/manual-migrations/0001_issues.sql`. It is not in the legacy migration journal and has not been applied. The endpoints require this schema. Do not apply it to a shared or existing database without a separately reviewed migration plan; for a full-flow test, use a disposable database and have its owner review and apply the SQL using the approved process. This change did not run any migration command.

## API Endpoints

- `GET /api/health` — API and PostgreSQL readiness check (503 if PostgreSQL is unavailable)
- `POST /api/auth/register` — create a profile for an authenticated Clerk account; accepts `role` (`issuer`, `holder`, or `verifier`) and requires `institutionName` for issuer accounts
- `GET /api/auth/me` — return the authenticated user's active profile
- `GET /api/auth/admin/accounts?role=issuer|verifier` — list issuer or verifier accounts for administrator review (admin only)
- `PATCH /api/auth/users/:clerkId/activation` — activate/deactivate an account (admin only); accepts `{ "isActive": boolean }`
- `POST /api/certificates/issue` — create and register a certificate (active issuer only); returns the actual lifecycle state
- `GET /api/certificates` — issuer-scoped search, status filter, and pagination
- `GET /api/certificates/mine` — holder's claimed certificates available for raising an issue
- `GET /api/certificates/:certificateId` — issuer-scoped details
- `GET /api/certificates/:certificateId/download` — authorized download with SHA-256 integrity verification
- `POST /api/certificates/:certificateId/registration/retry` — submit or reconcile a pending/failed registration; newly submitted transactions return immediately and are confirmed by the background worker
- `POST /api/certificates/:certificateId/revoke` — issuer-scoped revocation with a required reason
- `GET /api/issuer/dashboard/stats` and `GET /api/issuer/audit-logs` — actual issuer data
- `GET /api/issues/types`, `POST /api/issues`, `GET /api/issues/mine` — shared issue types, holder submission, and holder issue history
- `GET /api/issuer/issues` — issuer-scoped server filtering, pagination, and status counts; `GET /api/issuer/issues/:id` returns activity and attachments
- `PATCH /api/issuer/issues/:id/status` — validates status transitions and saves an optional holder note
- `GET /api/issues/:id/attachments/:fileId` — authorized private attachment download for the issue's holder or issuer
- `GET|POST /api/issuer/recipients`, `POST /api/issuer/recipients/:id/verify-contact` — issuer-scoped recipient records and explicit contact attestations
- `GET /api/issuer/claim-requests`, `POST /api/issuer/claim-requests/:id/decision` — review institution-discovery requests
- `POST|GET|DELETE /api/issuer/credentials/:id/invitations` — queue, inspect, and revoke claim invitations
- `POST /api/issuer/import-jobs`, `GET /api/issuer/import-jobs/:id` — create and inspect durable bulk jobs
- `GET /api/holder/credentials`, `GET /api/holder/credentials/:certificateId`, `GET /api/holder/credentials/:certificateId/pdf`, and `GET /api/holder/credentials/:certificateId/export` — claimed-holder wallet and owner-only document/export access
- `PATCH /api/holder/credentials/:certificateId/sharing`, `POST|GET /api/holder/credentials/:certificateId/share-links`, `DELETE /api/holder/credentials/:certificateId/share-links/:linkId` — holder privacy and link controls
- `POST /api/claims/discover`, `POST /api/credential-claims/verify-token`, `POST /api/credential-claims/complete` — claim discovery and explicit invitation claim completion
- `GET /api/holder/passkeys`, registration/authentication options and verification routes, and `DELETE /api/holder/passkeys/:authenticatorId` — passkey lifecycle for holders
- `GET /api/public/credentials/:publicId` — minimized public credential details after signed proof, lifecycle, and applicable chain-proof verification
- `GET /api/public/credentials/:publicId/download?share=...` — policy-checked PDF download, only when public policy or a permitted share link allows it
- `GET /api/verification/:certificateId?token=...` and `POST /api/verification` with `{ "certificateId": "...", "token": "..." }` — signed-token, lifecycle, and on-chain verification
- `GET /api/blockchain/health` — restricted to administrators

The issued PDF is finalized with its QR before SHA-256 is calculated. Files remain private in Cloud Storage or on local disk when using the local provider, and downloads are authorized by issuer ownership and checked against the stored hash. A certificate becomes `issued` only after a successful configured-chain confirmation. Missing RPC/key/contract settings result in a visible failed or pending registration state; no success-shaped placeholder transaction is returned.

The frontend waits until Clerk reports an active session before requesting its session JWT and calling the API. It sends tokens using `Authorization: Bearer <token>`. The API validates them with `CLERK_SECRET_KEY` and the configured allowed frontend origins, obtains the user's canonical email and name from Clerk, and stores the Clerk user ID in the PostgreSQL `users` table. Passwords, email verification, OAuth, and reset codes stay with Clerk and are never stored by this API. A user's role is assigned only when their profile is first created and cannot be changed by later registration requests. New issuer and verifier accounts remain inactive until an administrator activates them; only active accounts can access their dashboards and protected API routes, and only active issuers can issue certificates. Admin accounts must be provisioned by a trusted operator and cannot be self-registered.

## Certificate Issue Flow

Issue types are returned by `GET /api/issues/types`. Both dashboards use the same type values and the backend stores statuses as `NEW`, `UNDER_REVIEW`, `RESOLVED`, or `DECLINED`; each dashboard maps those to its own display labels. Holders can only submit issues for certificates they have claimed. Issuers can only list or update issues belonging to their issued certificates. Attachments are limited to one PDF or PNG/JPEG/GIF/WebP image up to 10 MiB and remain private behind the authorized download endpoint.

To test the end-to-end flow after the issue schema has been reviewed and applied to a disposable database:

1. Configure backend `DATABASE_URL`, `CLERK_SECRET_KEY`, `FRONTEND_URL`, and `ISSUE_ATTACHMENT_STORAGE_PROVIDER=local` (or use the existing private GCS configuration). Configure website `VITE_API_URL=http://localhost:5000/api` and `VITE_CLERK_PUBLISHABLE_KEY`.
2. Start the backend and website, then sign in as a holder who has at least one claimed certificate. Open the holder's Raise an issue page, submit an issue with a category, description, and optionally a supported file.
3. Sign in as the certificate's issuer and open `/issuerdashboard/issues`. Confirm the issue appears, open it, download its attachment if present, add a note, and choose Start review, Resolve, or Decline.
4. Return to the holder dashboard and confirm the status and latest issuer note appear in My raised issues. Reopen a resolved or declined issue as the issuer and confirm the holder sees the updated status.

The optional notification and duplicate-open-issue features are not enabled.

After changing the Drizzle schema, do not generate or apply migrations until a separately designed workflow is reviewed and approved.

## Notes

- This backend uses Node ESM and explicit `.js` file extensions for imports.
- The server is intentionally structured to keep blockchain logic in service layers rather than routes. Submitted certificate registrations are reconciled by a background worker; a retry response may remain `pending_registration` until configured chain confirmations complete.
- `GET /api/health` is a readiness check: it returns HTTP 503 when PostgreSQL is unavailable and does not expose database connection details.
- Compile and test the registry locally with `npm run compile:blockchain` and `npm run test:blockchain`; run service tests with `npm test`.
- Deploy to the configured test network with `npm run deploy:blockchain`, then set the printed address as `BLOCKCHAIN_CONTRACT_ADDRESS`. The deployment account is the contract owner and initial registrar. If using a separate backend registrar, authorize it from the owner account using `setRegistrar`.
- Hardhat loads `Backend/server/.env` for blockchain commands. Before deployment, set `BLOCKCHAIN_RPC_URL` to a Polygon Amoy RPC endpoint and `BLOCKCHAIN_PRIVATE_KEY` to a funded test wallet key; the deployment script checks the key format and confirms the RPC chain ID matches `BLOCKCHAIN_CHAIN_ID`. Never share or commit the private key. Use a supported Node.js LTS release for Hardhat.
- Local filesystem storage is for development. For GCS, enforce Public Access Prevention, use bucket-scoped service-account permissions, and keep key files out of the repository. Plan backups, retention, and data residency for the selected deployment. Configure HTTPS for public QR verification and retain old QR public keys during key rotation.
- Bulk CSV imports are persisted as jobs and processed by a background worker; each job reports row-level status and failures. PDF splitting and OCR are not supported.
