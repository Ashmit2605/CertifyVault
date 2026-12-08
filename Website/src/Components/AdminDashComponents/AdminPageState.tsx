import { AlertCircle, LoaderCircle } from "lucide-react";

interface AdminPageStateProps {
  loading: boolean;
  error: string;
  onRetry: () => void;
}

export default function AdminPageState({
  loading,
  error,
  onRetry,
}: AdminPageStateProps) {
  if (loading) {
    return (
      <div className="flex items-center gap-3 rounded-2xl border border-slate-200 bg-white p-6 text-sm text-slate-600" role="status">
        <LoaderCircle className="h-5 w-5 animate-spin text-sky-600" />
        Loading live administrator data...
      </div>
    );
  }

  if (error) {
    return (
      <div className="flex flex-col items-start gap-3 rounded-2xl border border-rose-200 bg-white p-6" role="alert">
        <div className="flex items-center gap-2 font-semibold text-rose-700">
          <AlertCircle className="h-5 w-5" />
          Administrator data could not be loaded
        </div>
        <p className="text-sm text-slate-600">{error}</p>
        <button
          type="button"
          onClick={onRetry}
          className="rounded-lg border border-slate-200 px-3 py-2 text-sm font-medium text-slate-700 hover:bg-slate-50"
        >
          Retry
        </button>
      </div>
    );
  }

  return null;
}
