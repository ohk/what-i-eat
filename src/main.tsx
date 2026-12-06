import { WeekPrintPage } from "./pages/WeekPrint";
import { MenuAdvicePage } from "./pages/MenuAdvice";
import "@fontsource-variable/inter";
import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import { BrowserRouter, Navigate, Route, Routes } from "react-router-dom";
import { MainLayout } from "@/components/MainLayout";
import { UrlKeyBootstrap } from "@/components/UrlKeyBootstrap";
import { InBodyFormPage } from "@/pages/InBodyForm";
import { InBodyListPage } from "@/pages/InBodyList";
import { MealFormPage } from "@/pages/MealForm";
import { ProgressPage } from "@/pages/Progress";
import { SettingsPage } from "@/pages/Settings";
import { TimelinePage } from "@/pages/Timeline";
import { UnlockPage } from "@/pages/Unlock";
import { WeekViewPage } from "@/pages/WeekView";
import { WeekReviewPage } from "@/pages/WeekReview";
import { getAccessKey } from "@/lib/api";
import "./index.css";

function ProtectedRoute({ children }: { children: React.ReactNode }) {
  if (!getAccessKey()) {
    return <Navigate to="/" replace />;
  }
  return children;
}

function AppRoutes() {
  return (
    <UrlKeyBootstrap>
      <Routes>
        <Route path="/" element={<UnlockPage />} />
        <Route
          element={
            <ProtectedRoute>
              <MainLayout />
            </ProtectedRoute>
          }
        >
          <Route path="/meals" element={<TimelinePage />} />
          <Route path="/week" element={<WeekViewPage />} />
          <Route path="/meals/new" element={<MealFormPage />} />
          <Route path="/meals/:id/edit" element={<MealFormPage />} />
          <Route path="/inbody" element={<InBodyListPage />} />
          <Route path="/inbody/new" element={<InBodyFormPage />} />
          <Route path="/inbody/:id/edit" element={<InBodyFormPage />} />
          <Route path="/progress" element={<ProgressPage />} />
          <Route path="/review" element={<WeekReviewPage />} />
          <Route path="/report" element={<Navigate to="/review" replace />} />
          <Route path="/settings" element={<SettingsPage />} />
          <Route path="/menu" element={<MenuAdvicePage />} />
        </Route>
        <Route
          path="/review/print"
          element={
            <ProtectedRoute>
              <WeekPrintPage />
            </ProtectedRoute>
          }
        />
        <Route path="*" element={<Navigate to="/" replace />} />
      </Routes>
    </UrlKeyBootstrap>
  );
}

createRoot(document.getElementById("root")!).render(
  <StrictMode>
    <BrowserRouter>
      <AppRoutes />
    </BrowserRouter>
  </StrictMode>,
);
