import { Outlet, useLocation } from "react-router-dom";
import { AppNav } from "@/components/AppNav";
import { WhatsNew } from "@/components/WhatsNew";

export function MainLayout() {
  const location = useLocation();
  const hideNav =
    location.pathname === "/week" || /\/(new|edit)$/.test(location.pathname);

  return (
    <>
      <div className="ambient" aria-hidden />
      <Outlet />
      <WhatsNew />
      {!hideNav && <AppNav />}
    </>
  );
}
