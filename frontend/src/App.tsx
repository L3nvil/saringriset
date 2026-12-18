import { Suspense, lazy } from "react";
import { Navigate, Route, Routes } from "react-router-dom";
import Home from "./pages/Home";

const Admin = lazy(() => import("./pages/Admin"));
const Manual = lazy(() => import("./pages/Manual"));
const Login = lazy(() => import("./pages/Login"));
const Account = lazy(() => import("./pages/Account"));

function RouteFallback() {
  return (
    <div className="flex min-h-dvh items-center justify-center bg-canvas px-4">
      <div className="surface-card w-full max-w-sm space-y-3 p-6">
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
        <Route path="/login" element={<Login />} />
        <Route path="/register" element={<Navigate to="/login?mode=register" replace />} />
        <Route path="/account" element={<Account />} />
        <Route path="/profile" element={<Navigate to="/account" replace />} />
        <Route path="/manual" element={<Manual />} />
        <Route path="/admin" element={<Admin />} />
        <Route path="*" element={<Navigate to="/" replace />} />
      </Routes>
    </Suspense>
  );
}
