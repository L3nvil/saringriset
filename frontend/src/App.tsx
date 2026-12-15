import { Suspense, lazy } from "react";
import { Navigate, Route, Routes } from "react-router-dom";
import Home from "./pages/Home";

const Admin = lazy(() => import("./pages/Admin"));

function RouteFallback() {
  return (
    <div className="flex min-h-dvh items-center justify-center bg-paper px-4">
      <div className="w-full max-w-sm space-y-3 rounded-2xl border border-pine-900/10 bg-white p-6 shadow-card">
        <div className="skeleton h-4 w-24" />
        <div className="skeleton h-7 w-48" />
        <div className="skeleton h-10 w-full" />
      </div>
    </div>
  );
}

export default function App() {
  return (
    <Suspense fallback={<RouteFallback />}>
      <Routes>
        <Route path="/" element={<Home />} />
        <Route path="/admin" element={<Admin />} />
        <Route path="*" element={<Navigate to="/" replace />} />
      </Routes>
    </Suspense>
  );
}
