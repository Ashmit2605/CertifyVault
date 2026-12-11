# CertifyVault Architecture

## 1. System at a glance

CertifyVault is a modular, role-based certificate platform. The web application is the primary implemented client; the Express API, PostgreSQL database, local PDF store, Ed25519-backed W3C credential service, and Polygon-compatible smart contract form the issuance and verification core.

```mermaid
flowchart LR
    User["User\nIssuer / Holder / Verifier / Admin"]

    subgraph Clients["Client applications"]
        Web["React 19 + Vite 8 web app"]
        Mobile["Expo / React Native app"]
    end

    subgraph API["Express 5 API"]
        Auth["Clerk token validation\nand role middleware"]
        Routes["Certificate, issuer,\nverification and public routes"]
        IssuerFlow["Issuance and lifecycle services"]
        VC["W3C VC 2.0 + EdDSA\nRDFC-2022 signing"]
        PDF["PDF rendering\n+ QR + SHA-256"]
        Workers["Invitation outbox\n+ bulk import workers"]
    end

    subgraph Data["Private data"]
        Postgres[("PostgreSQL\nDrizzle ORM")]
        Files[("Local private\nPDF storage")]
    end

    subgraph Chain["Blockchain"]
        Polygon["Polygon Amoy / EVM RPC"]
        Contract["CertificateRegistry.sol"]
    end

    Clerk["Clerk identity"]
    Email["Configured invitation\nemail provider"]

    User --> Web
    User --> Mobile
    Web -->|Bearer Clerk session| Auth
    Mobile -. UI prototype only .-> Web
    Auth --> Clerk
    Auth --> Routes
    Routes --> IssuerFlow
    IssuerFlow --> PDF
    IssuerFlow --> VC
    IssuerFlow --> Postgres
    IssuerFlow --> Files
    IssuerFlow --> Workers
    Workers --> Email
    IssuerFlow --> Polygon
    Polygon --> Contract
```

### Repository layout

| Area | Main technology | Responsibility |
|---|---|---|
| `Website/` | React, Vite, Clerk, React Router | Public pages, role dashboards, verification UI, account UI |
| `Backend/server/` | Node.js, Express, TypeScript, PostgreSQL/Drizzle | Authentication, issuance, claims, sharing, passkeys, verification, jobs |
| `Backend/server/contracts/` | Solidity 0.8.24 | On-chain certificate identifier and PDF-digest registry |
| `Mobile Apps/` | Expo, React Native, Expo Router | Mobile UI prototypes and role navigation shells |

## 2. Main runtime components

### Web client

The web client has public marketing and credential pages plus authenticated dashboards:

- Issuer: overview, certificates, issue, templates, verification, revocations, fraud alerts, analytics, audit logs, recipients, claims, and settings.
- Holder: credentials, claims, verification, sharing, activity, profile, and security.
- Verifier: dashboard, verify, history, saved items, reports, and profile.
- Admin: overview, issuers, verifiers, verification, fraud, blockchain, health, audit, and settings.

Routing is lazy-loaded in `Website/src/App.tsx`. `RequireAuth` checks the Clerk session and CertifyVault profile role before opening a dashboard.

### API boundary

`Backend/server/src/index.ts` installs Helmet, CORS validation, JSON limits, and a `/api` rate limiter. It mounts:

- `/api/auth` - profile registration, lookup, and account profile operations
- `/api/certificates` - issuer certificate issue, list, download, retry, and revoke operations
- `/api/issuer` - issuer dashboard, recipients, claims, invitations, and bulk imports
- `/api/blockchain` - administrator blockchain health
- `/api/public/credentials` - public credential and permitted PDF routes
- `/api/verification` - signed QR verification

Clerk bearer tokens are verified in `auth.middleware.ts`; role authorization is enforced by `requireRole.middleware.ts`.

### Data boundary

PostgreSQL/Drizzle owns accounts and lifecycle state. PDF bytes are stored outside the database under `CERTIFICATE_STORAGE_PATH`. Only the certificate ID and SHA-256 PDF digest are sent to the registry contract.

The key database areas are:

- `users` - Clerk-linked account, role, activity state, and institution
- `recipientRecords` - issuer-owned recipient/contact and academic records
- `certificates` - certificate metadata, lifecycle, storage key, digest, QR proof, and chain fields
- `credentialClaims` - claim requests and holder ownership decisions
- `credentialClaimTokens` - hashed, expiring invitation tokens
- `credentialSharingSettings` / `credentialShareLinks` - holder privacy and PDF sharing policy
- `structuredCredentials` - stored W3C VC JSON, credential digest, and proof key
- `bulkImportJobs` / `bulkImportDocuments` - durable CSV import state
- `holderAuthenticators` / `holderAuthenticatorChallenges` - WebAuthn passkey state
- `certificateAuditLogs` - issuance, registration, revocation, claim, and recipient actions
- `invitationOutbox` - retryable claim-invitation email deliveries

## 3. Issuance flow

```mermaid
sequenceDiagram
    actor Issuer
    participant Web as Issuer Web
    participant API as Express API
    participant PDF as PDF Service
    participant VC as W3C/EdDSA Service
    participant DB as PostgreSQL
    participant Files as Private PDF Store
    participant Chain as Polygon Registry

    Issuer->>Web: Enter certificate + recipient
    Web->>API: POST /api/certificates/issue
    API->>API: Validate Clerk token and issuer role
    API->>API: Validate active issuer and institution
    API->>API: Validate recipient name, if attached
    API->>API: Generate CV-year-random ID
    API->>API: Create signed QR verification token
    API->>PDF: Render final certificate
    PDF-->>API: Final PDF bytes
    API->>API: SHA-256 final PDF bytes
    API->>VC: Sign W3C VC 2.0 data
    VC-->>API: VC JSON + credential digest + proof key ID
    API->>Files: Store PDF privately
    API->>DB: Insert certificate + structured VC + audit
    API->>Chain: Register hash(cert ID) and PDF digest

    alt Already registered and matching
        Chain-->>API: Already registered
        API->>DB: Set issued / confirmed
    else Transaction submitted
        Chain-->>API: Transaction hash
        API->>DB: Set submitted
        Chain-->>API: Confirmed receipt
        API->>DB: Set issued / confirmed
    else Registration unavailable or failed
        Chain-->>API: Error
        API->>DB: Set registration_failed
    end

    API-->>Web: Issued or pending/failed response
    Web-->>Issuer: Certificate status and public URL
```

The PDF is built with the stable public credential URL and contains no secret share token or private storage key. The exact PDF bytes are SHA-256 hashed; the QR token separately binds the certificate ID to a backend-issued Ed25519 proof.

The W3C credential:

- Uses VC 2.0 contexts.
- Uses an issuer-specific `did:key` created from configured Ed25519 Multikey material.
- Includes issuer name, certificate subject, dates, PDF hash, and certificate metadata.
- Uses the EdDSA-RDFC-2022 cryptosuite and is stored in PostgreSQL.
- Requires `VC_ISSUER_KEYS_JSON` and rejects mismatched public/private key material.

Issuance does not commit student PDF data to-chain. The smart contract stores the `keccak256` certificate ID, PDF digest, registrar address, registration time, and revocation state.

## 4. Registration and verification state

```mermaid
stateDiagram-v2
    [*] --> pending_registration: PDF + VC created
    pending_registration --> issued: chain registration confirmed
    pending_registration --> registration_failed: submission or confirmation failed
    registration_failed --> pending_registration: issuer retries
    pending_registration --> revocation_pending: issuer revokes after issuance
    issued --> revocation_pending: revocation requested
    revocation_pending --> revoked: chain revocation confirmed
    revocation_pending --> issued: revocation retry/temporary failure
    issued --> expired: issue or expiry check detects expiry
```

Verification uses two independent checks:

1. **Signed proof:** the QR/API token signature and certificate-ID binding are checked.
2. **Blockchain integrity:** the PDF stored privately is rehashed and compared with the on-chain digest while the chain record is checked for registration and revocation state.

A public verification page returns only title, institution, issue date, certificate ID, status, and holder-controlled display/export/sharing indicators. It must not expose student names unless sharing policy allows it.

## 5. Claim and holder flow

```mermaid
flowchart TD
    Issuer["Issuer creates/attaches recipient"] --> Recipient["Recipient record\nverified institution email"]
    Recipient --> ClaimChoice{"Claim method"}

    ClaimChoice -->|Invitation| Invite["Create hashed claim token"]
    Invite --> Outbox["Invitation outbox"]
    Outbox --> Email["Email delivery + retries"]
    Email --> HolderLink["Holder opens claim invitation"]
    HolderLink --> VerifyToken["Verify token + holder email"]

    ClaimChoice -->|Discovery| Discover["Holder submits institution identity"]
    Discover --> Review["Issuer reviews claim request"]
    Review --> Decision{"Issuer decision"}
    Decision -->|Approve| VerifyToken
    Decision -->|Reject| Rejected["Request rejected"]

    VerifyToken --> Claimed["Claim record links to holder"]
    Claimed --> Wallet["Holder credential wallet"]
    Wallet --> Sharing["Visibility + PDF policy"]
    Wallet --> Export["Structured VC export"]
    Wallet --> Passkey["Optional passkey verification"]

    Sharing --> Public["Public/unlisted/private page"]
    Sharing --> ShareLink["Expiring revocable share link"]
    ShareLink --> Public
```

The claim model keeps ownership, issuer proof, and account authentication separate:

- Clerk proves that a CertifyVault account belongs to the current browser session.
- Claim verification proves the holder relationship through a verified invitation or issuer-reviewed discovery.
- The issuer-signed W3C credential proves issuer issuance.
- The QR and chain checks prove credential integrity and registration.
- Issuer email attestation records the issuer's confirmation against institution-held records; it does not verify mailbox ownership or claim the credential.
- The issuer Recipients page toggles between the contact directory and certificate attestation. It separates individual issues from bulk imports, groups bulk certificates by import job, and shows successfully issued bulk certificates in a modal. Its evidence-backed group action attests eligible emails and queues invitations; previously queued or sent invitations are not queued again. Certificates without an email or not yet issued are skipped.
- An invitation must be delivered and accepted by a holder signed in with the invited email before the credential appears in that holder's wallet.

The public route `/credentials/:certificateId` is not a claim token. The share and PDF policies decide whether a public page or PDF is available:

- `private`: not accessible publicly without a valid share authorization.
- `link`: PDF only when a valid link with PDF permission is used.
- `public`: public PDF policy can permit direct PDF download.

## 6. Bulk import flow

```mermaid
sequenceDiagram
    participant Issuer
    participant API
    participant DB
    participant Worker
    participant Issuance

    Issuer->>API: POST metadata rows + issuer idempotency key
    API->>DB: Insert/find durable import job
    API->>DB: Insert row documents
    API-->>Issuer: Job status

    loop Each queued row
        Worker->>DB: Lock one queued document
        Worker->>Issuance: Issue by existing service
        alt Success
            Issuance-->>Worker: Certificate
            Worker->>DB: issued + certificate link
        else Failure
            Worker->>DB: failed + bounded error
            Worker->>DB: retry can reprocess document
        end
        Worker->>DB: Recalculate job counts/status
    end
```

The worker recovers stale `issuing` rows after 15 minutes and creates or updates certificates with `bulkImportDocumentId` uniqueness. It supports metadata rows only; PDF splitting and OCR are not implemented.

The issuer Recipients page keeps each import job as a separate review group. Its bulk action attests eligible recipient records and queues invitations for issued certificates; it does not directly add certificates to holder wallets.

## 7. Passkey flow

```mermaid
sequenceDiagram
    actor Holder
    participant Web
    participant API
    participant Passkey as Passkey Service
    participant DB

    Holder->>Web: Register passkey
    Web->>API: Start registration
    API->>Passkey: Generate RP-bound challenge
    Passkey->>DB: Store hashed challenge
    API-->>Web: PublicKeyCredential creation options
    Holder->>Web: Create authenticator credential
    Web->>API: Verify registration
    API->>Passkey: Verify attestation + origin
    Passkey->>DB: Store public key and counter

    Holder->>Web: Authenticate passkey
    Web->>API: Request challenge
    API-->>Web: Authentication options
    Holder->>Web: Sign challenge
    Web->>API: Verify assertion
    Passkey->>DB: Verify signature/counter and consume challenge
```

Passkeys are an additional holder-verification feature. They use `PASSKEY_RP_ID` and the configured frontend origins; they do not replace Clerk account login or account recovery.

## 8. Deployment view

```mermaid
flowchart TB
    subgraph WebTier["Web tier"]
        Vite["Vite dev server\nor static hosting"]
    end

    subgraph AppTier["Application tier"]
        Node["Node.js Express process"]
        ImportWorker["In-process bulk worker"]
        EmailWorker["In-process invitation worker"]
    end

    subgraph Services["Managed services"]
        Clerk["Clerk"]
        Postgres["PostgreSQL"]
        Email["HTTP email API"]
        RPC["Polygon RPC"]
    end

    subgraph Storage["Local application storage"]
        PDF["private-certificates/"]
    end

    Vite -->|HTTPS REST| Node
    Node --> Clerk
    Node --> Postgres
    Node --> PDF
    Node --> RPC
    ImportWorker --> Postgres
    EmailWorker --> Postgres
    EmailWorker --> Email
```

Important configuration sources:

- Clerk: `CLERK_SECRET_KEY`, `CLERK_AUTHORIZED_PARTIES`, and `VITE_CLERK_PUBLISHABLE_KEY`
- API: `DATABASE_URL`, `PORT`, `FRONTEND_URL`, `PUBLIC_CREDENTIAL_URL`
- QR proofs: `CERTIFICATE_QR_PRIVATE_KEY_BASE64`, `CERTIFICATE_QR_PUBLIC_KEYS`, `PUBLIC_VERIFICATION_URL`
- W3C proofs: `VC_ISSUER_KEYS_JSON`
- PDF storage: `CERTIFICATE_STORAGE_PATH`
- Passkeys: `PASSKEY_RP_ID`
- Invitations: `EMAIL_API_URL`, `EMAIL_API_KEY`, `EMAIL_FROM`
- Chain: RPC URL, chain ID, contract address, registrar private key, network, and confirmation count

## 9. Security and trust boundaries

- PDF and database data are private/off-chain.
- Public APIs expose no PDF storage key or private storage URL.
- Public credential responses expose only the allowed minimal credential fields.
- The public page is also filtered by holder visibility settings.
- Issuer downloads require issuer ownership.
- Holder PDF/export operations require a claimed holder account and sharing policy.
- `storageKey` is stripped from normal certificate responses.
- Claim invitation tokens are stored as SHA-256 hashes, not plaintext.
- Share-link bearer tokens are hashed in PostgreSQL and revoke/expiry checked at use.
- Database email, claim, passkey, and share records are separate from on-chain proof.
- Revocation preserves the certificate record and public URL so status can be reported.
- The smart contract is registrar-restricted, but the configured registrar wallet is the backend trust root.
- The backend currently runs background workers inside the Express process; dedicated queues are not implemented.

## 10. Implemented versus prototype

The following backend functionality is implemented in source:

- Clerk profile and role authentication
- Certificate creation, PDF rendering, W3C VC signing, public credential URLs
- Polygon-compatible registration, confirmation, and revocation adapters
- Issuer recipients and claim decisions
- Claim invitation/outbox and bulk-import workers
- Holder sharing, share links, and structured credential export
- Passkey registration and authentication
- Public and signed verification

Known integration gaps in the current repository:

- Holder, claim, issuer, and settings routers are mounted in `Backend/server/src/index.ts`. Invitation delivery still depends on the email API configuration listed above; repository code alone does not prove delivery in a deployed environment.
- Database migrations in `Backend/server/src/db/migrations/` must be reviewed and applied in each environment.
- External Clerk, PostgreSQL, email, passkey, PDF storage, VC-key, and blockchain configuration is deployment-time configuration.
- The mobile app is primarily a UI prototype: issuer verification/certificate screens contain mock data and some TODO registration/sign-in paths. It is not yet an equivalent API-backed client.
- A subset of web issuer UI can use mock data or incomplete admin panels. API-backed surfaces should be validated against the route mounts before release.
- No live database, chain, email, or browser-authenticator flow is proven by this repository alone.
- No dedicated permissioned/hybrid ledger, cross-ledger reconciliation adapter, selective-disclosure presentation, or external verifier exchange is implemented.
