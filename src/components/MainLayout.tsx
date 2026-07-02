import { Outlet, useLocation } from "react-router-dom";
import { AppNav } from "@/components/AppNav";

export function MainLayout() {
  const location = useLocation();
  const hideNav = /\/(new|edit)$/.test(location.pathname);

  return (
    <>
      <Outlet />
      {!hideNav && <AppNav />}
    </>
  );
}
