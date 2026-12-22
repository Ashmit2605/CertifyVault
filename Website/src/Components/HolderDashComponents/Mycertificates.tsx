import { useCallback, useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { useAuth } from "@clerk/clerk-react";
import { Link } from "react-router-dom";
import {
  ChevronLeft,
  ChevronRight,
  Download,
  Eye,
  Loader2,
  Maximize,
  Minimize,
  Search,
  Share2,
  ShieldCheck,
  ShieldOff,
  X,
  ZoomIn,
  ZoomOut,
} from "lucide-react";
import { Document, Page, pdfjs } from "react-pdf";
import "react-pdf/dist/Page/AnnotationLayer.css";
import "react-pdf/dist/Page/TextLayer.css";
import {
  downloadHolderCredentialPdf,
  getHolderCredentials,
  type HolderCredential,
} from "../../utils/holderApi";
import PageContainer from "./PageContainer";

pdfjs.GlobalWorkerOptions.workerSrc = new URL(
  "pdfjs-dist/build/pdf.worker.min.mjs",
  import.meta.url,
).toString();

const FILTERS = ["All", "Degree", "Course", "Internship", "Training", "Other"];

function formatDate(value: string | null) {
  if (!value) return "Not provided";
  const parsed = new Date(value);
  return Number.isNaN(parsed.getTime()) ? value : parsed.toLocaleDateString();
}

function isRevoked(status: string) {
  return status.toLowerCase().includes("revok");
}

export default function MyCertificates() {
  const { getToken } = useAuth();
  const [credentials, setCredentials] = useState<HolderCredential[]>([]);
  const [filter, setFilter] = useState("All");
  const [query, setQuery] = useState("");
  const [selected, setSelected] = useState<HolderCredential | null>(null);
  const [previewSource, setPreviewSource] = useState<{ blob: Blob; url: string } | null>(null);
  const [previewLoading, setPreviewLoading] = useState(false);
  const [previewError, setPreviewError] = useState("");
  const [previewClosing, setPreviewClosing] = useState(false);
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const previewRequestId = useRef(0);
  const pendingUrlRevocations = useRef(new Map<string, number>());
  const previewClosingRef = useRef(false);
  const previewCloseTimer = useRef<number | null>(null);

  const loadCredentials = useCallback(async () => {
    try {
      const token = await getToken();
      if (!token) throw new Error("Your secure session is unavailable.");
      const items = await getHolderCredentials(token);
      setError("");
      setCredentials(items);
    } catch (loadError) {
      setError(loadError instanceof Error ? loadError.message : "The wallet could not be loaded.");
    } finally {
      setLoading(false);
    }
  }, [getToken]);

  useEffect(() => {
    const timer = window.setTimeout(() => void loadCredentials(), 0);
    return () => window.clearTimeout(timer);
  }, [loadCredentials]);

  useEffect(() => {
    if (!previewSource) return;
    const urlRevocations = pendingUrlRevocations.current;
    const pendingTimer = urlRevocations.get(previewSource.url);
    if (pendingTimer !== undefined) {
      window.clearTimeout(pendingTimer);
      urlRevocations.delete(previewSource.url);
    }
    const url = previewSource.url;
    return () => {
      const timer = window.setTimeout(() => {
        URL.revokeObjectURL(url);
        urlRevocations.delete(url);
      }, 1000);
      urlRevocations.set(url, timer);
    };
  }, [previewSource]);

  useEffect(() => () => {
    if (previewCloseTimer.current !== null) {
      window.clearTimeout(previewCloseTimer.current);
    }
  }, []);

  const filtered = useMemo(() => credentials.filter((credential) => {
    const type = credential.certificateType.toLowerCase();
    const matchesFilter =
      filter === "All" ||
      type === filter.toLowerCase() ||
      (filter === "Other" && !["degree", "course", "internship", "training"].includes(type));
    const needle = query.trim().toLowerCase();
    return matchesFilter &&
      (!needle ||
        credential.title.toLowerCase().includes(needle) ||
        (credential.institutionName ?? "").toLowerCase().includes(needle) ||
        credential.certificateId.toLowerCase().includes(needle));
  }), [credentials, filter, query]);

  const openPreview = async (credential: HolderCredential) => {
    const requestId = ++previewRequestId.current;
    setSelected(credential);
    setPreviewSource(null);
    setPreviewError("");
    setPreviewLoading(true);
    try {
      const token = await getToken();
      if (!token) throw new Error("Your secure session is unavailable.");
      const originalPdf = await downloadHolderCredentialPdf(token, credential.certificateId);
      if (requestId === previewRequestId.current) {
        setPreviewSource({
          blob: originalPdf,
          url: URL.createObjectURL(originalPdf),
        });
      }
    } catch (loadError) {
      if (requestId === previewRequestId.current) {
        setPreviewError(
          loadError instanceof Error
            ? loadError.message
            : "The original certificate PDF could not be loaded.",
        );
      }
    } finally {
      if (requestId === previewRequestId.current) setPreviewLoading(false);
    }
  };

  const closePreview = useCallback(() => {
    if (previewClosingRef.current) return;
    previewClosingRef.current = true;
    previewRequestId.current += 1;
    setPreviewClosing(true);
    previewCloseTimer.current = window.setTimeout(() => {
      setSelected(null);
      setPreviewSource(null);
      setPreviewError("");
      setPreviewLoading(false);
      setPreviewClosing(false);
      previewClosingRef.current = false;
      previewCloseTimer.current = null;
    }, 180);
  }, []);

  const downloadPdf = async (certificateId: string, cachedBlob?: Blob) => {
    setBusy(true);
    setError("");
    try {
      let blob = cachedBlob;
      if (!blob) {
        const token = await getToken();
        if (!token) throw new Error("Your secure session is unavailable.");
        blob = await downloadHolderCredentialPdf(token, certificateId);
      }
      const url = URL.createObjectURL(blob);
      const link = document.createElement("a");
      link.href = url;
      link.download = `${certificateId}.pdf`;
      link.click();
      window.setTimeout(() => URL.revokeObjectURL(url), 1000);
    } catch (downloadError) {
      setError(downloadError instanceof Error ? downloadError.message : "The PDF could not be downloaded.");
    } finally {
      setBusy(false);
    }
  };

  return (
    <>
      <PageContainer>
        <div className="mb-6 flex flex-col gap-4 sm:flex-row sm:items-center sm:justify-between">
          <div>
            <h1 className="text-[24px] font-semibold tracking-tight text-[#000F3E]">My Certificates</h1>
            <p className="mt-1 text-[14px] text-[#6B7494]">
              Your credential wallet — {credentials.length} {credentials.length === 1 ? "credential" : "credentials"}
            </p>
          </div>
          <div className="flex items-center gap-2 rounded-xl border border-[#E4EAFB] bg-white px-3.5 py-2.5 text-[#8993B4] sm:w-72">
            <Search className="h-4 w-4 shrink-0" />
            <input
              value={query}
              onChange={(event) => setQuery(event.target.value)}
              placeholder="Search certificates..."
              aria-label="Search certificates"
              className="w-full bg-transparent text-[13.5px] text-[#000F3E] placeholder:text-[#9AA3C2] focus:outline-none"
            />
          </div>
        </div>

        {error && <p role="alert" className="mb-5 rounded-xl bg-rose-50 px-4 py-3 text-sm text-rose-700">{error}</p>}
        <div className="mb-6 flex flex-wrap gap-2">
          {FILTERS.map((item) => (
            <button
              key={item}
              type="button"
              onClick={() => setFilter(item)}
              className={`rounded-full px-4 py-2 text-[13px] font-medium transition-colors ${
                filter === item ? "bg-[#0050F5] text-white" : "border border-[#E4EAFB] bg-white text-[#4A5578] hover:bg-[#F5F8FF]"
              }`}
            >
              {item}
            </button>
          ))}
        </div>

        {loading ? (
          <div className="flex justify-center rounded-2xl border border-[#EAF1FF] bg-white py-16">
            <Loader2 className="h-6 w-6 animate-spin text-[#0050F5]" aria-label="Loading credentials" />
          </div>
        ) : filtered.length === 0 ? (
          <div className="rounded-2xl border border-dashed border-[#DCE6FB] bg-white py-16 text-center">
            <p className="text-[14.5px] text-[#8993B4]">
              {credentials.length ? "No certificates match your search." : "No credentials have been claimed into this wallet yet."}
            </p>
          </div>
        ) : (
          <div className="grid grid-cols-1 gap-5 sm:grid-cols-2 xl:grid-cols-3">
            {filtered.map((credential) => (
              <article key={credential.claimId} className="flex flex-col rounded-2xl border border-[#EAF1FF] bg-white p-6 shadow-[0_1px_2px_rgba(0,15,62,0.04)]">
                <div className="mb-4 flex items-start justify-between">
                  <span className="flex h-12 w-12 items-center justify-center rounded-xl bg-[#EAF1FF] text-[22px]">🎓</span>
                  {isRevoked(credential.status) ? (
                    <span className="inline-flex items-center gap-1 rounded-full bg-[#FDEDEE] px-2.5 py-1 text-[11.5px] font-medium text-[#E5484D]"><ShieldOff className="h-3.5 w-3.5" />Revoked</span>
                  ) : (
                    <span className="inline-flex items-center gap-1 rounded-full bg-[#E8F9EF] px-2.5 py-1 text-[11.5px] font-medium text-[#1AAE5F]"><ShieldCheck className="h-3.5 w-3.5" />{credential.status}</span>
                  )}
                </div>
                <h2 className="text-[15.5px] font-semibold leading-snug text-[#000F3E]">{credential.title}</h2>
                <p className="mt-0.5 text-[13.5px] text-[#6B7494]">{credential.institutionName ?? "Issuing institution"}</p>
                <p className="mt-2 text-[12px] text-[#9AA3C2]">Issued: {formatDate(credential.issueDate)}</p>
                <p className="text-[11.5px] text-[#B3BAD4]">{credential.certificateId}</p>
                <div className="mt-5 flex gap-2.5 border-t border-[#F0F3FC] pt-4">
                  <button type="button" disabled={busy || previewLoading} onClick={() => void openPreview(credential)} className="flex flex-1 items-center justify-center gap-1.5 rounded-xl border border-[#DCE6FB] py-2.5 text-[13px] font-medium text-[#000F3E] hover:bg-[#F5F8FF] disabled:opacity-50">
                    <Eye className="h-4 w-4" />View
                  </button>
                  <Link to={`/holderdashboard/share?certificate=${encodeURIComponent(credential.certificateId)}`} className="flex flex-1 items-center justify-center gap-1.5 rounded-xl bg-[#0050F5] py-2.5 text-[13px] font-medium text-white no-underline hover:bg-[#0041CC]">
                    <Share2 className="h-4 w-4" />Share
                  </Link>
                </div>
                <button type="button" disabled={busy || isRevoked(credential.status)} onClick={() => void downloadPdf(credential.certificateId)} className="mt-2 flex w-full items-center justify-center gap-2 rounded-xl py-2 text-[13px] font-medium text-[#4A5578] hover:bg-[#F5F8FF] disabled:opacity-50">
                  <Download className="h-4 w-4" />Download PDF
                </button>
              </article>
            ))}
          </div>
        )}
      </PageContainer>
      {selected && (
        <CertificatePreview
          title={selected.title}
          certificateId={selected.certificateId}
          sourceUrl={previewSource?.url ?? null}
          loading={previewLoading}
          error={previewError}
          closing={previewClosing}
          downloading={busy}
          downloadable={!isRevoked(selected.status)}
          onClose={closePreview}
          onDownload={() => void downloadPdf(selected.certificateId, previewSource?.blob)}
        />
      )}
    </>
  );
}

function CertificatePreview({
  title,
  certificateId,
  sourceUrl,
  loading,
  error,
  closing,
  downloading,
  downloadable,
  onClose,
  onDownload,
}: {
  title: string;
  certificateId: string;
  sourceUrl: string | null;
  loading: boolean;
  error: string;
  closing: boolean;
  downloading: boolean;
  downloadable: boolean;
  onClose: () => void;
  onDownload: () => void;
}) {
  const modalRef = useRef<HTMLElement>(null);
  const scrollRef = useRef<HTMLDivElement>(null);
  const pageRefs = useRef(new Map<number, HTMLDivElement>());
  const [pdfError, setPdfError] = useState("");
  const [pageCount, setPageCount] = useState(0);
  const [pageNumber, setPageNumber] = useState(1);
  const [zoom, setZoom] = useState(1);
  const [fitToScreen, setFitToScreen] = useState(true);
  const [pageRatio, setPageRatio] = useState(0.707);
  const [viewport, setViewport] = useState({ width: 0, height: 0 });
  const [isFullscreen, setIsFullscreen] = useState(false);
  const [visible, setVisible] = useState(false);

  useEffect(() => {
    const frame = window.requestAnimationFrame(() => setVisible(true));
    return () => window.cancelAnimationFrame(frame);
  }, []);

  useEffect(() => {
    const previousOverflow = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") onClose();
    };
    window.addEventListener("keydown", onKeyDown);
    return () => {
      document.body.style.overflow = previousOverflow;
      window.removeEventListener("keydown", onKeyDown);
    };
  }, [onClose]);

  useEffect(() => {
    const container = scrollRef.current;
    if (!container) return;
    const updateSize = () => setViewport({
      width: container.clientWidth,
      height: container.clientHeight,
    });
    updateSize();
    const observer = new ResizeObserver(updateSize);
    observer.observe(container);
    return () => observer.disconnect();
  }, []);

  useEffect(() => {
    const container = scrollRef.current;
    if (!container || pageCount < 2) return;
    const observer = new IntersectionObserver(
      (entries) => {
        const visible = entries
          .filter((entry) => entry.isIntersecting)
          .sort((left, right) => right.intersectionRatio - left.intersectionRatio)[0];
        const page = visible?.target.getAttribute("data-page-number");
        if (page) setPageNumber(Number(page));
      },
      { root: container, threshold: [0.2, 0.5, 0.8] },
    );
    pageRefs.current.forEach((element) => observer.observe(element));
    return () => observer.disconnect();
  }, [pageCount, sourceUrl, viewport.width]);

  useEffect(() => {
    const onFullscreenChange = () => setIsFullscreen(document.fullscreenElement === modalRef.current);
    document.addEventListener("fullscreenchange", onFullscreenChange);
    return () => document.removeEventListener("fullscreenchange", onFullscreenChange);
  }, []);

  const renderWidth = useMemo(() => {
    if (!viewport.width || !viewport.height) return 640;
    const availableWidth = Math.max(160, viewport.width - 48);
    const availableHeight = Math.max(160, viewport.height - 48);
    const fitWidth = Math.min(availableWidth, availableHeight * pageRatio);
    return Math.max(120, Math.floor(fitWidth * (fitToScreen ? 1 : zoom)));
  }, [fitToScreen, pageRatio, viewport.height, viewport.width, zoom]);

  const goToPage = (page: number) => {
    const nextPage = Math.min(Math.max(1, page), pageCount);
    setPageNumber(nextPage);
    pageRefs.current.get(nextPage)?.scrollIntoView({ behavior: "smooth", block: "start" });
  };

  const toggleFullscreen = async () => {
    try {
      if (document.fullscreenElement) {
        await document.exitFullscreen();
      } else {
        await modalRef.current?.requestFullscreen();
      }
    } catch (fullscreenError) {
      setPdfError(
        fullscreenError instanceof Error
          ? `Fullscreen is unavailable: ${fullscreenError.message}`
          : "Fullscreen is unavailable in this browser.",
      );
    }
  };

  const close = () => {
    if (document.fullscreenElement === modalRef.current) {
      void document.exitFullscreen().catch(() => undefined);
    }
    onClose();
  };

  return (
    <div
      className={`fixed inset-0 z-[100] bg-slate-950/70 p-0 transition-opacity duration-180 sm:p-3 ${
        visible && !closing ? "opacity-100" : "opacity-0"
      }`}
      onMouseDown={(event) => {
        if (event.target === event.currentTarget) close();
      }}
    >
      <section
        ref={modalRef}
        role="dialog"
        aria-modal="true"
        aria-labelledby="certificate-preview-title"
        className={`flex h-full w-full flex-col overflow-hidden bg-[#202124] text-white shadow-2xl transition-transform duration-180 sm:rounded-xl ${
          visible && !closing ? "scale-100" : "scale-[0.985]"
        }`}
      >
        <header className="flex min-h-14 shrink-0 items-center gap-3 border-b border-white/10 bg-[#292a2d] px-3 sm:px-5">
          <div className="min-w-0 flex-1">
            <h2 id="certificate-preview-title" className="truncate text-sm font-medium sm:text-base">{title}</h2>
            <p className="truncate text-[11px] text-white/50">{certificateId}.pdf</p>
          </div>
          {pageCount > 1 && (
            <div className="flex items-center gap-0 rounded-lg bg-white/5 px-0 sm:gap-1 sm:px-1">
              <button
                type="button"
                disabled={pageNumber <= 1}
                onClick={() => goToPage(pageNumber - 1)}
                aria-label="Previous page"
                className="rounded-md p-2 text-white/80 hover:bg-white/10 disabled:opacity-30"
              >
                <ChevronLeft size={17} />
              </button>
              <span className="min-w-12 text-center text-[11px] tabular-nums sm:min-w-16 sm:text-xs">{pageNumber}/{pageCount}</span>
              <button
                type="button"
                disabled={pageNumber >= pageCount}
                onClick={() => goToPage(pageNumber + 1)}
                aria-label="Next page"
                className="rounded-md p-2 text-white/80 hover:bg-white/10 disabled:opacity-30"
              >
                <ChevronRight size={17} />
              </button>
            </div>
          )}
          <div className="flex shrink-0 items-center gap-0.5">
            <ToolbarButton label="Zoom out" disabled={zoom <= 0.5} onClick={() => { setFitToScreen(false); setZoom((value) => Math.max(0.5, value - 0.2)); }}>
              <ZoomOut size={18} />
            </ToolbarButton>
            <span className="hidden min-w-12 text-center text-xs tabular-nums text-white/70 sm:inline">{Math.round(zoom * 100)}%</span>
            <ToolbarButton label="Zoom in" disabled={zoom >= 2.5} onClick={() => { setFitToScreen(false); setZoom((value) => Math.min(2.5, value + 0.2)); }}>
              <ZoomIn size={18} />
            </ToolbarButton>
            <ToolbarButton label="Fit to screen" onClick={() => { setFitToScreen(true); setZoom(1); }}>
              <span className="text-xs font-medium">Fit</span>
            </ToolbarButton>
            <ToolbarButton label={isFullscreen ? "Exit fullscreen" : "Fullscreen"} onClick={() => void toggleFullscreen()}>
              {isFullscreen ? <Minimize size={17} /> : <Maximize size={17} />}
            </ToolbarButton>
            <ToolbarButton label="Download original PDF" disabled={!sourceUrl || downloading || !downloadable} onClick={onDownload}>
              {downloading ? <Loader2 className="animate-spin" size={17} /> : <Download size={17} />}
            </ToolbarButton>
            <ToolbarButton label="Close preview" onClick={close}>
              <X size={19} />
            </ToolbarButton>
          </div>
        </header>

        <main ref={scrollRef} className="relative min-h-0 flex-1 overflow-auto bg-[#3c3d40] px-3 py-5 sm:px-8 sm:py-7">
          {(loading || (sourceUrl && pageCount === 0 && !pdfError)) && (
            <div className="absolute inset-0 z-10 flex flex-col items-center justify-center gap-3 bg-[#3c3d40] text-sm text-white/75">
              <Loader2 className="h-7 w-7 animate-spin text-white" />
              Loading original certificate…
            </div>
          )}
          {error && (
            <div role="alert" className="mx-auto mt-16 max-w-lg rounded-xl border border-rose-300/20 bg-rose-950/40 p-5 text-center text-sm text-rose-100">
              {error}
            </div>
          )}
          {pdfError && (
            <div role="alert" className="mx-auto mt-16 max-w-lg rounded-xl border border-rose-300/20 bg-rose-950/40 p-5 text-center text-sm text-rose-100">
              {pdfError}
            </div>
          )}
          {sourceUrl && !pdfError && (
            <Document
              file={sourceUrl}
              loading={(
                <div className="flex min-h-48 items-center justify-center gap-3 text-sm text-white/75">
                  <Loader2 className="h-6 w-6 animate-spin" /> Rendering original PDF…
                </div>
              )}
              error={(
                <div role="alert" className="mx-auto mt-16 max-w-lg rounded-xl border border-rose-300/20 bg-rose-950/40 p-5 text-center text-sm text-rose-100">
                  This certificate PDF could not be rendered. You can still try downloading the original file.
                </div>
              )}
              onLoadSuccess={(pdf) => {
                setPageCount(pdf.numPages);
                setPageNumber(1);
                setPdfError("");
                void pdf.getPage(1).then((page) => {
                  const size = page.getViewport({ scale: 1 });
                  setPageRatio(size.width / size.height);
                }).catch((loadError: unknown) => {
                  setPdfError(
                    loadError instanceof Error
                      ? `The PDF page size could not be read: ${loadError.message}`
                      : "The PDF page size could not be read.",
                  );
                });
              }}
              onLoadError={(loadError) => {
                setPdfError(
                  loadError instanceof Error
                    ? `The original PDF could not be rendered: ${loadError.message}`
                    : "The original PDF could not be rendered.",
                );
              }}
              onSourceError={(loadError) => {
                setPdfError(
                  loadError instanceof Error
                    ? `The original PDF could not be opened: ${loadError.message}`
                    : "The original PDF could not be opened.",
                );
              }}
              className="flex flex-col items-center gap-5"
            >
              {Array.from({ length: pageCount }, (_, index) => {
                const page = index + 1;
                return (
                  <div
                    key={page}
                    ref={(element) => {
                      if (element) pageRefs.current.set(page, element);
                      else pageRefs.current.delete(page);
                    }}
                    data-page-number={page}
                    className="max-w-full overflow-hidden bg-white shadow-[0_8px_32px_rgba(0,0,0,0.35)]"
                  >
                    <Page
                      pageNumber={page}
                      width={renderWidth}
                      renderTextLayer
                      renderAnnotationLayer
                      loading={<div className="h-48 w-64 animate-pulse bg-slate-100" />}
                    />
                  </div>
                );
              })}
            </Document>
          )}
        </main>
      </section>
    </div>
  );
}

function ToolbarButton({
  label,
  disabled = false,
  onClick,
  children,
}: {
  label: string;
  disabled?: boolean;
  onClick: () => void;
  children: ReactNode;
}) {
  return (
    <button
      type="button"
      aria-label={label}
      title={label}
      disabled={disabled}
      onClick={onClick}
      className="rounded-lg p-2 text-white/80 transition-colors hover:bg-white/10 hover:text-white disabled:cursor-not-allowed disabled:opacity-30"
    >
      {children}
    </button>
  );
}
