import { lazy, Suspense, useState } from "react";
import { Routes, Route, Navigate } from "react-router-dom";
import PageLoader from "./Components/layout/PageLoader";
import RequireAuth from "./Components/auth/RequireAuth";
import {
  getPublicCredential,
  type PublicCredentialPageData,
} from "./utils/certificateApi";
import {
  MOCK_CHART_DATA,
  MOCK_HISTORY,
  MOCK_STATS,
} from "./data/verifierMockData";

const Layout = lazy(() => import("./Components/layout/Layout"));
const Home = lazy(() => import("./Pages/Home"));
const HowItWorks = lazy(() => import("./Pages/HowItWorks"));
const Issuers = lazy(() => import("./Pages/Issuers"));
const Holders = lazy(() => import("./Pages/Holders"));
const Verifiers = lazy(() => import("./Pages/Verifiers"));
const Security = lazy(() => import("./Pages/Security"));
const Verify = lazy(() => import("./Pages/Verify"));
const PublicCredential = lazy(() => import("./Pages/PublicCredential"));
const ClaimInvitation = lazy(() => import("./Pages/ClaimInvitation"));
const About = lazy(() => import("./Pages/About"));
const Contact = lazy(() => import("./Pages/Contact"));
const LoginPage = lazy(() => import("./Pages/Login"));
const SignupPage = lazy(() => import("./Pages/Signup"));
const ForgotPasswordPage = lazy(() => import("./Pages/ForgotPassword"));
const AuthCallbackPage = lazy(() => import("./Pages/AuthCallback"));
const FraudDetection = lazy(() => import("./Pages/FraudDetection"));
const PrivacyPolicyPage = lazy(() => import("./Pages/PrivacyPolicyPage"));
const BlockchainPage = lazy(() => import("./Pages/Blockchain"));
const Documentation = lazy(() => import("./Pages/Documentation"));
const Privacy = lazy(() => import("./Pages/Privacy"));

// Verifier dashboard
const VerifierDashLayout = lazy(() => import("./Pages/VerifierDashLayout/VerifierDashLayout"));
const VerifierStatsBar = lazy(() => import("./Components/VerifierDashComponents/StatsBar"));
const VerifierActivityChart = lazy(() => import("./Components/VerifierDashComponents/ActivityChart"));
const VerifierRecentVerifications = lazy(() => import("./Components/VerifierDashComponents/RecentVerifications"));
const VerifierInput = lazy(() => import("./Components/VerifierDashComponents/VerificationInput"));
const VerifierResult = lazy(() => import("./Components/VerifierDashComponents/VerificationResult"));
const VerifierBulkPage = lazy(() => import("./Components/VerifierDashComponents/BulkVerificationPage"));
const VerifierReportsPage = lazy(() => import("./Components/VerifierDashComponents/VerifierReportsPage"));
const VerifierSavedPage = lazy(() => import("./Components/VerifierDashComponents/VerifierSavedPage"));
const VerifierProfilePage = lazy(() => import("./Components/VerifierDashComponents/VerifierProfilePage"));

// Issuer dashboard
const IssuerDashLayout = lazy(() => import("./Pages/IssuerDashLayout/IssuerDashLayout"));
const Overview = lazy(() => import("./Components/IssuerDashComponents/Dashboard/Overview"));
const Certificates = lazy(() => import("./Components/IssuerDashComponents/Certificates/Certificates"));
const IssueCertificate = lazy(() => import("./Components/IssuerDashComponents/Certificates/IssueCertificate/IssueCertificate"));
const TemplatesProvider = lazy(async () => {
  const module = await import("./Components/IssuerDashComponents/Certificates/Templates/Templates");
  return { default: module.TemplatesProvider };
});
const Templates = lazy(() => import("./Components/IssuerDashComponents/Certificates/Templates/Templates"));
const TemplateEditor = lazy(async () => {
  const module = await import("./Components/IssuerDashComponents/Certificates/Templates/Templates");
  return { default: module.TemplateEditor };
});
const Revocations = lazy(() => import("./Components/IssuerDashComponents/Verifications/revocations"));
const RevokeCertificate = lazy(async () => {
  const module = await import("./Components/IssuerDashComponents/Verifications/revocations");
  return { default: module.RevokeCertificate };
});
const FraudAlerts = lazy(() => import("./Components/IssuerDashComponents/Verifications/fraud&alerts"));
const Analytics = lazy(() => import("./Components/IssuerDashComponents/Analytics/analytics"));
const AuditLogs = lazy(() => import("./Components/IssuerDashComponents/AuditLogs/auditlogs"));
const Students = lazy(() => import("./Components/IssuerDashComponents/Students/students"));
const IssuerRecipients = lazy(() => import("./Components/IssuerDashComponents/Students/IssuerRecipients"));
const IssuerClaims = lazy(() => import("./Components/IssuerDashComponents/Students/IssuerClaims"));
const IssuerIssues = lazy(() => import("./Components/IssuerDashComponents/Students/IssuerIssues"));
const StudentCertificateHistory = lazy(async () => {
  const module = await import("./Components/IssuerDashComponents/Students/students");
  return { default: module.StudentCertificateHistory };
});
const SettingsPage = lazy(() => import("./Components/IssuerDashComponents/Settings/settings"));

// Holder dashboard
const HolderDashboardLayout = lazy(async () => {
  const module = await import("./Pages/HolderDashLayout/HolderDashLayout");
  return { default: module.HolderDashboardLayout };
});
const HolderHome = lazy(() => import("./Components/HolderDashComponents/home"));
const MyCertificates = lazy(() => import("./Components/HolderDashComponents/Mycertificates"));
const ClaimCredentials = lazy(() => import("./Components/HolderDashComponents/ClaimCredentials"));
const CertificateDiscovery = lazy(() => import("./Pages/CertificateDiscovery"));
const HolderVerification = lazy(() => import("./Components/HolderDashComponents/Verification"));
const Share = lazy(() => import("./Components/HolderDashComponents/share"));
const RaiseIssue = lazy(() => import("./Components/HolderDashComponents/RaiseIssue"));
const HolderSettings = lazy(() => import("./Components/HolderDashComponents/Settings"));

// Administrator dashboard
const AdminDashLayout = lazy(() => import("./Pages/AdminDashLayout/AdminDashLayout"));
const AdminOverview = lazy(() => import("./Components/AdminDashComponents/Overview"));
const AdminIssuers = lazy(() => import("./Components/AdminDashComponents/Issuers"));
const AdminVerifiers = lazy(() => import("./Components/AdminDashComponents/Verifiers"));
const AdminFraud = lazy(() => import("./Components/AdminDashComponents/Fraud"));
const AdminBlockchain = lazy(() => import("./Components/AdminDashComponents/Blockchain"));
const AdminHealth = lazy(() => import("./Components/AdminDashComponents/Health"));
const AdminAudit = lazy(() => import("./Components/AdminDashComponents/Audit"));
const AdminSettings = lazy(() => import("./Components/AdminDashComponents/Settings"));


function ComingSoon({ label }: { label: string }) {
  return (
    <div
      className="min-h-screen flex items-center justify-center"
      style={{ background: "var(--bg-2)" }}
    >
      <div className="text-center">
        <p
          className="text-xs font-semibold tracking-widest mb-3"
          style={{ color: "var(--blue)" }}
        >
          COMING SOON
        </p>
        <h1
          className="font-extrabold text-4xl"
          style={{ color: "var(--navy)" }}
        >
          {label}
        </h1>
        <p
          className="mt-3 text-base"
          style={{ color: "var(--navy)", opacity: 0.5 }}
        >
          This section is under development.
        </p>
      </div>
    </div>
  );
}

export default function App() {
  const [verifierLoading, setVerifierLoading] = useState(false);
  const [verifierResult, setVerifierResult] = useState<PublicCredentialPageData | null>(null);
  const [verifierError, setVerifierError] = useState("");

  const handleVerifierCheck = async (certificateId: string, shareToken?: string) => {
    setVerifierLoading(true);
    setVerifierError("");
    setVerifierResult(null);
    try {
      setVerifierResult(await getPublicCredential(certificateId, shareToken));
    } catch (error) {
      setVerifierError(
        error instanceof Error ? error.message : "The credential could not be verified.",
      );
    } finally {
      setVerifierLoading(false);
    }
  };

  return (
    <Suspense fallback={<PageLoader />}>
    <Routes>
      {/* ── Auth pages (no navbar/footer) ── */}
      <Route path="/app/login" element={<LoginPage />} />
      <Route path="/app/register" element={<SignupPage />} />
      <Route path="/app/forgot-password" element={<ForgotPasswordPage />} />
      <Route path="/app/auth-callback" element={<AuthCallbackPage />} />
      <Route path="/credentials/:certificateId" element={<PublicCredential />} />
      <Route path="/claim-invitation" element={<ClaimInvitation />} />

      {/* ── Public marketing pages ── */}
      <Route element={<Layout />}>
        <Route path="/" element={<Home />} />
        <Route path="/how-it-works" element={<HowItWorks />} />
        <Route path="/for-issuers" element={<Issuers />} />
        <Route path="/for-holders" element={<Holders />} />
        <Route path="/for-verifiers" element={<Verifiers />} />
        <Route path="/security" element={<Security />} />
        <Route path="/verify" element={<Verify />} />
        <Route path="/about" element={<About />} />
        <Route path="/contact" element={<Contact />} />
        <Route path="/fraud-detection" element={<FraudDetection />} />
        <Route path="/privacy" element={<PrivacyPolicyPage />} />
        <Route path="/blockchain" element={<BlockchainPage />} />
        <Route path="/docs" element={<Documentation />} />
        <Route path="/product-privacy" element={<Privacy />} />
      </Route>

      {/* ──────────────── DASHBOARDS ──────────────── */}

      {/* ── Verifier Dashboard ── */}
      <Route path="/verifierdashboard" element={<RequireAuth role="verifier"><VerifierDashLayout /></RequireAuth>}>
        <Route index element={
          <div className="space-y-6">
            <div>
              <h1 className="text-2xl font-extrabold text-navy">Verifier Dashboard</h1>
              <p className="mt-1 text-sm text-[#6B7BA6]">Review your certificate verification activity.</p>
            </div>
            <VerifierStatsBar stats={MOCK_STATS} />
            <div className="grid gap-6 xl:grid-cols-2">
              <VerifierActivityChart data={MOCK_CHART_DATA} />
              <VerifierRecentVerifications items={MOCK_HISTORY} limit={4} />
            </div>
          </div>
        } />
        <Route path="verify" element={
          verifierResult
            ? <VerifierResult result={verifierResult} onReset={() => {
                setVerifierResult(null);
                setVerifierError("");
              }} />
            : <div className="mx-auto max-w-3xl">
                <div className="mb-6">
                  <p className="text-xs font-bold uppercase tracking-[0.16em] text-brand">Credential integrity</p>
                  <h1 className="mt-2 text-2xl font-extrabold text-navy">Verify a certificate</h1>
                  <p className="mt-1 text-sm text-[#6B7BA6]">
                    Check the issuer-signed proof, current credential status, and blockchain integrity.
                  </p>
                </div>
                <div className="rounded-3xl border border-[#E2E6F0] bg-white p-5 shadow-sm sm:p-7">
                  <VerifierInput onVerify={handleVerifierCheck} loading={verifierLoading} />
                  {verifierError && (
                    <p role="alert" className="mt-4 rounded-xl bg-rose-50 px-4 py-3 text-sm text-rose-700">
                      {verifierError}
                    </p>
                  )}
                  <p className="mt-5 border-t border-[#E2E6F0] pt-4 text-xs leading-relaxed text-[#6B7BA6]">
                    Results use the credential issuer proof and configured registry check. OCR, document-image
                    analysis, AI-generation detection, and risk scoring are not part of this check.
                  </p>
                </div>
              </div>
        } />
        <Route path="bulk" element={<VerifierBulkPage />} />
        <Route path="history" element={
          <div>
            <h1 className="mb-6 text-2xl font-extrabold text-navy">Verification history</h1>
            <VerifierRecentVerifications items={MOCK_HISTORY} />
          </div>
        } />
        <Route path="saved" element={<VerifierSavedPage />} />
        <Route path="reports" element={<VerifierReportsPage />} />
        <Route path="settings" element={<VerifierProfilePage />} />
      </Route>

      {/* ── Holder Dashboard ── */}
      <Route path="/holderdashboard" element={<RequireAuth role="holder"><HolderDashboardLayout /></RequireAuth>}>
        <Route index element={<HolderHome />} />
        <Route path="certificates" element={<MyCertificates />} />
        <Route path="claims" element={<ClaimCredentials />} />
        <Route path="certificate-discovery" element={<CertificateDiscovery />} />
        <Route path="verification" element={<HolderVerification />} />
        <Route path="share" element={<Share />} />
        <Route path="raise-issue" element={<RaiseIssue />} />
        <Route path="settings" element={<HolderSettings />} />
        <Route path="profile" element={<Navigate to="/holderdashboard/settings" replace />} />
        <Route path="security" element={<Navigate to="/holderdashboard/settings" replace />} />
      </Route>

      {/* ── Issuer Dashboard ── */}
      <Route
        path="/issuerdashboard"
        element={
          <RequireAuth role="issuer">
            <TemplatesProvider>
              <IssuerDashLayout />
            </TemplatesProvider>
          </RequireAuth>
        }
      >
        <Route index element={<Overview />} />

        {/* Certificates */}
        <Route path="certificates" element={<Certificates />} />
        <Route path="issue" element={<IssueCertificate />} />
        <Route path="templates" element={<Templates />} />
        <Route path="templates/:templateId" element={<TemplateEditor />} />

        {/* Removed issuer verification page */}
        <Route path="verification" element={<Navigate to="/issuerdashboard/revocations" replace />} />

        {/* Revocations */}
        <Route path="revocations" element={<Revocations />} />
        <Route path="revocations/:certId" element={<RevokeCertificate />} />

        {/* Fraud Alerts */}
        <Route path="fraud-alerts" element={<FraudAlerts />} />

        {/* Analytics */}
        <Route path="analytics" element={<Analytics />} />

        {/* Audit Logs */}
        <Route path="audit-logs" element={<AuditLogs />} />

        {/* Students */}
        <Route path="students" element={<Students />} />
        <Route path="students/:recipientId" element={<StudentCertificateHistory />} />
        <Route path="recipients" element={<IssuerRecipients />} />
        <Route path="claims" element={<IssuerClaims />} />
        <Route path="issues" element={<IssuerIssues />} />

        {/* Settings */}
        <Route path="settings" element={<SettingsPage />} />
        <Route path="settings/profile" element={<Navigate to="/issuerdashboard/settings" replace />} />
        <Route path="settings/institution" element={<Navigate to="/issuerdashboard/settings" replace />} />
        <Route path="settings/users-permissions" element={<Navigate to="/issuerdashboard/settings" replace />} />
        <Route path="settings/notifications" element={<Navigate to="/issuerdashboard/settings" replace />} />
        <Route path="settings/security" element={<Navigate to="/issuerdashboard/settings" replace />} />
        <Route path="settings/branding" element={<Navigate to="/issuerdashboard/settings" replace />} />
      </Route>

      {/* ── Admin Dashboard ── */}
      <Route path="/admindashboard" element={<RequireAuth role="admin"><AdminDashLayout /></RequireAuth>}>
        <Route index element={<AdminOverview />} />
        <Route path="issuers" element={<AdminIssuers />} />
        <Route path="verifiers" element={<AdminVerifiers />} />
        <Route path="fraud" element={<AdminFraud />} />
        <Route path="blockchain" element={<AdminBlockchain />} />
        <Route path="health" element={<AdminHealth />} />
        <Route path="audit" element={<AdminAudit />} />
        <Route path="settings" element={<AdminSettings />} />
      </Route>

      {/* ── 404 Fallback (Must be last) ── */}
      <Route path="*" element={<ComingSoon label="Page Not Found" />} />
    </Routes>
    </Suspense>
  );
}
