import BrandMark from "@/features/shared/components/BrandMark";
import { useState, useEffect } from "react";
import { Outlet, NavLink, useNavigate, useLocation } from "react-router-dom";
import { useTranslation } from "react-i18next";
import { X, SignOut, List } from "@phosphor-icons/react";
import { useAuth } from "@/features/auth/hooks/useAuth";
import { useProfile } from "@/features/admin/hooks/useUsers";
import { LanguageSwitcher } from "@/features/shared/components/LanguageSwitcher";
import { ThemeSwitcher } from "@/features/shared/components/ThemeSwitcher";
import { ToastContainer } from "@/features/shared/components/Toast";
import { ShortcutsHelp } from "@/features/shared/components/ShortcutsHelp";
import { SkeletonCard } from "@/features/shared/components/Skeleton";
import { canAccessRoute } from "@/lib/permissions";
import { PendingOperationsNotice } from '@/features/shared/components/PendingOperationsNotice';
import { Dialog } from '@/features/shared/components/Dialog';

const linkClass = ({ isActive }: { isActive: boolean }) =>
  `px-2.5 py-2 text-xs font-medium whitespace-nowrap rounded-lg transition-all duration-300 ease-out-expo ${
    isActive
      ? "bg-brand-accent text-brand-on-accent"
      : "text-brand-muted hover:text-brand-light hover:bg-brand-surface-hover"
  }`;

const mobileLinkClass = ({ isActive }: { isActive: boolean }) =>
  `flex items-center w-full px-4 py-2.5 text-sm font-medium rounded-lg transition-all duration-200 ${
    isActive
      ? "bg-brand-accent/10 text-brand-accent"
      : "text-brand-muted hover:text-brand-light hover:bg-brand-surface-hover"
  }`;

const CloseIcon = () => <X weight="bold" className="w-5 h-5" />;

const LogoutIcon = () => <SignOut weight="bold" className="w-4 h-4" />;

export const RootLayout = () => {
  const { t, i18n } = useTranslation();
  const { user, loading, signOut } = useAuth();
  const { profile } = useProfile();
  const navigate = useNavigate();
  const location = useLocation();
  const [mobileOpen, setMobileOpen] = useState(false);
  const [prevPath, setPrevPath] = useState(location.pathname);

  if (location.pathname !== prevPath) {
    setPrevPath(location.pathname);
    setMobileOpen(false);
  }

  useEffect(() => {
    if (!loading && !user) {
      navigate("/login");
    }
  }, [user, loading, navigate]);

  useEffect(() => {
    if (mobileOpen) {
      document.body.style.overflow = "hidden";
    } else {
      document.body.style.overflow = "";
    }
    return () => {
      document.body.style.overflow = "";
    };
  }, [mobileOpen]);

  const handleLogout = async () => {
    await signOut();
    navigate("/login");
  };

  if (loading) {
    return (
      <div className="min-h-screen bg-brand-black flex items-center justify-center p-4">
        <SkeletonCard />
      </div>
    );
  }

  if (!user) {
    return null;
  }

  const initials = (profile?.display_name || user.email || "?")
    .charAt(0)
    .toUpperCase();

  const navItems = [
    { to: "/", label: t("nav.home"), end: true },
    { to: "/inventory", label: t("nav.inventory") },
    { to: "/pos", label: t("nav.pos") },
    { to: "/purchases", label: t("nav.purchases") },
    { to: "/purchases/suppliers", label: t("nav.suppliers") },
    { to: "/reports", label: t("nav.reports") },
    { to: "/sales", label: t("nav.sales") },
    { to: "/consignment", label: t("nav.consignment") },
    { to: "/returns", label: t("nav.returns") },
    { to: "/admin/users", label: t("nav.users") },
    { to: "/settings", label: t("nav.settings") },
  ].filter(({ to }) => profile ? canAccessRoute(profile.role, to) : to === "/pos");

  const navLinks = (
    <>
      {navItems.map(({ to, label, end }) => (
        <NavLink key={to} to={to} className={linkClass} end={end}>
          {label}
        </NavLink>
      ))}
    </>
  );

  const mobileLinks = (
    <>
      {navItems.map(({ to, label, end }) => (
        <NavLink key={to} to={to} className={mobileLinkClass} end={end}>
          {label}
        </NavLink>
      ))}
    </>
  );

  return (
    <div
      className="min-h-screen bg-brand-black text-brand-light flex flex-col"
      dir={i18n.dir()}
    >
      <a
        href="#main-content"
        className="sr-only focus:not-sr-only focus:absolute focus:top-2 focus:left-2 focus:z-[9999] focus:px-4 focus:py-2 focus:bg-brand-accent focus:text-brand-on-accent focus:rounded-lg focus:shadow-[var(--shadow-floating)]"
      >
        {t("common.skipToContent") || "Skip to content"}
      </a>
      <ToastContainer />
      {profile?.is_active && <PendingOperationsNotice key={user.id} actorId={user.id} />}

      {/* Desktop navbar - full links only on xl+ */}
      <nav className="app-navigation bg-brand-dark border-b-2 border-brand-champagne hidden xl:block">
        <div className="px-5 md:px-8 lg:px-12 max-w-[1600px] mx-auto">
          <div className="flex items-center justify-between h-16">
            <NavLink
              to="/"
              className="flex items-center gap-2 shrink-0 hover:opacity-80 transition-opacity"
            >
              <BrandMark compact label={t("nav.title")} />
            </NavLink>

            <div className="flex items-center gap-0.5 flex-1 min-w-0 overflow-x-auto mx-3">{navLinks}</div>

            <div className="flex items-center gap-3 shrink-0 ms-3 ps-3 border-s border-brand-border">
              <NavLink
                to="/profile"
                className="w-8 h-8 rounded-full bg-brand-surface-hover flex items-center justify-center text-xs font-medium text-brand-muted hover:bg-brand-accent hover:text-brand-on-accent transition-all duration-300 ease-out-expo shrink-0"
                aria-label={t("profile.profile")}
                title={t("profile.profile")}
              >
                {initials}
              </NavLink>
              <ThemeSwitcher />
              <LanguageSwitcher />
            </div>
          </div>
        </div>
      </nav>

      {/* Mobile & Tablet navbar - visible below xl */}
      <nav className="app-navigation bg-brand-dark border-b-2 border-brand-champagne xl:hidden">
        <div className="px-5 md:px-8 lg:px-12">
          <div className="flex items-center justify-between h-14">
            <NavLink
              to="/"
              className="flex items-center gap-2 shrink-0 hover:opacity-80 transition-opacity"
            >
              <BrandMark compact label={t("nav.title")} />
            </NavLink>

            <div className="flex items-center gap-1">
              <ThemeSwitcher />
              <LanguageSwitcher />
              <button
                onClick={() => setMobileOpen(true)}
                className="w-10 h-10 flex items-center justify-center rounded-lg hover:bg-brand-surface-hover transition-colors duration-200 ml-1"
                aria-label={t('common.openNavigation', 'Open navigation menu')}
                aria-expanded={mobileOpen}
                aria-controls="mobile-navigation"
              >
                <List size={20} weight="bold" className="text-brand-muted" />
              </button>
            </div>
          </div>
        </div>
      </nav>

      {/* Drawer - visible below xl */}
      <Dialog open={mobileOpen} label={t('nav.title')} onClose={() => setMobileOpen(false)} placement="drawer">
        <div
          id="mobile-navigation"
          className="h-full w-[320px] max-w-[85vw] bg-brand-dark border-s border-brand-border shadow-[var(--shadow-floating)]"
        >
          <div className="flex flex-col h-full p-5">
            <div className="flex items-center justify-between mb-6">
              <span className="text-xs font-semibold text-brand-muted uppercase tracking-widest">
                {t("nav.title")}
              </span>
              <button
                onClick={() => setMobileOpen(false)}
                className="w-10 h-10 flex items-center justify-center rounded-lg hover:bg-brand-surface-hover transition-colors duration-200 text-brand-muted"
                aria-label={t('common.closeNavigation', 'Close navigation menu')}
              >
                <CloseIcon />
              </button>
            </div>

            <NavLink
              to="/profile"
              onClick={() => setMobileOpen(false)}
              className="flex items-center gap-3 p-3 rounded-lg bg-brand-surface-hover/50 hover:bg-brand-surface-hover transition-colors duration-200 mb-6"
            >
              <div className="w-10 h-10 shrink-0 rounded-full bg-brand-surface-hover flex items-center justify-center text-sm font-medium text-brand-muted">
                {initials}
              </div>
              <div className="flex flex-col min-w-0">
                <span dir="auto" title={profile?.display_name || user.email} className="text-sm font-medium text-brand-light line-clamp-2 [overflow-wrap:anywhere]">
                  {profile?.display_name || user.email}
                </span>
                <span dir="ltr" title={user.email} className="text-xs text-brand-muted line-clamp-2 [overflow-wrap:anywhere]">
                  {user.email}
                </span>
              </div>
            </NavLink>

            <div className="flex flex-col gap-0.5 flex-1 overflow-y-auto">
              {mobileLinks}
            </div>

            <div className="pt-4 mt-4 border-t border-brand-border">
              <button
                onClick={handleLogout}
                className="flex items-center gap-2.5 w-full px-4 py-2.5 text-sm font-medium text-brand-muted hover:text-status-danger rounded-lg hover:bg-red-500/5 transition-all duration-200"
              >
                <LogoutIcon />
                {t("auth.logout")}
              </button>
            </div>
          </div>
        </div>
      </Dialog>

      <main id="main-content" tabIndex={-1} className="flex-1 p-4 md:p-6">
        <Outlet key={user.id} />
      </main>
      <ShortcutsHelp />
    </div>
  );
};
