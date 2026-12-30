import { ExternalLink, FileSpreadsheet, Hammer, LayoutDashboard, LogOut, Moon, Package, Sun, Tag, Truck, UserRound, X } from "lucide-react";
import type { SheetId, Summary } from "@/lib/workbook-types";

export type AppNavId = "tablero" | "ayuda" | SheetId;
export type UiTheme = "light" | "dark";

type SheetNavId = "envios" | "armados" | "precios";

const NAV_ITEMS: { id: SheetNavId; name: string; icon: typeof Truck }[] = [
  { id: "envios", name: "Envíos", icon: Truck },
  { id: "armados", name: "Muebles armados", icon: Hammer },
  { id: "precios", name: "Lista de precios", icon: Tag },
];

type SidebarProps = {
  current: AppNavId;
  counts: Summary["counts"];
  fileUrl: string;
  userName: string;
  userEmail: string;
  theme: UiTheme;
  onThemeChange: (theme: UiTheme) => void;
  onOpen: (id: AppNavId) => void;
  onSignOut: () => void;
};

function SidebarPanel({
  current,
  counts,
  fileUrl,
  userName,
  userEmail,
  theme,
  onThemeChange,
  onOpen,
  onSignOut,
  collapsed,
  mobile = false,
  onClose,
}: SidebarProps & { collapsed: boolean; mobile?: boolean; onClose?: () => void }) {
  const open = (id: AppNavId) => {
    onOpen(id);
    onClose?.();
  };
  const activeClass = (active: boolean) => `sidebar-link${active ? " sidebar-link-active" : ""}`;

  return (
    <div className="app-sidebar-content">
      <div className="flex min-h-12 items-center justify-between gap-2">
        <div className="app-brand" aria-label="LMPM, Lo mismo, pero mejor">
          <span className="app-brand-icon" aria-hidden="true"><Package className="size-5" /></span>
          <span className="app-brand-copy min-w-0">
            <span className="block text-lg font-bold leading-tight tracking-tight">LMPM</span>
            <span className="block truncate text-xs text-muted">Lo mismo, pero mejor</span>
          </span>
        </div>
        {mobile ? <button type="button" className="sidebar-close" onClick={onClose} aria-label="Cerrar menú">
          <X className="size-5" aria-hidden="true" />
        </button> : null}
      </div>

      <nav className="flex flex-col gap-1" aria-label="Navegación principal">
        <button type="button" onClick={() => open("tablero")} className={activeClass(current === "tablero")} aria-label={collapsed ? "Tablero" : undefined} aria-current={current === "tablero" ? "page" : undefined} title={collapsed ? "Tablero" : undefined}>
          <LayoutDashboard className="size-5 shrink-0" aria-hidden="true" />
          <span className="sidebar-label min-w-0 flex-1">Tablero</span>
        </button>
        {NAV_ITEMS.slice(0, 2).map((item) => {
          const Icon = item.icon;
          const badge = item.id === "envios" ? counts.enviosUltimoDia : counts.armadosPendientes;
          return <button key={item.id} type="button" onClick={() => open(item.id)} className={activeClass(current === item.id)} aria-label={collapsed ? item.name : undefined} aria-current={current === item.id ? "page" : undefined} title={collapsed ? item.name : undefined}>
            <Icon className="size-5 shrink-0" aria-hidden="true" />
            <span className="sidebar-label min-w-0 flex-1">{item.name}</span>
            <span className="sidebar-link-badge tabular-nums" aria-label={`${badge}`}>{badge}</span>
          </button>;
        })}
        <a href={fileUrl} target="_blank" rel="noreferrer" onClick={onClose} className="sidebar-link" aria-label={collapsed ? "Ver hoja" : undefined} title={collapsed ? "Ver hoja" : undefined}>
          <FileSpreadsheet className="size-5 shrink-0" aria-hidden="true" />
          <span className="sidebar-label min-w-0 flex-1">Ver hoja</span>
          <ExternalLink className="sidebar-label size-3.5 shrink-0 opacity-60" aria-hidden="true" />
        </a>
        <button type="button" onClick={() => open("precios")} className={activeClass(current === "precios")} aria-label={collapsed ? "Lista de precios" : undefined} aria-current={current === "precios" ? "page" : undefined} title={collapsed ? "Lista de precios" : undefined}>
          <Tag className="size-5 shrink-0" aria-hidden="true" />
          <span className="sidebar-label min-w-0 flex-1">{NAV_ITEMS[2].name}</span>
          <span className="sidebar-link-badge tabular-nums" aria-label={`${counts.precios} precios`}>{counts.precios}</span>
        </button>
      </nav>

      <div className="mt-auto flex flex-col gap-3 border-t border-line pt-3">
        <button type="button" className="theme-control" onClick={() => onThemeChange(theme === "dark" ? "light" : "dark")} aria-pressed={theme === "dark"} aria-label={theme === "dark" ? "Modo oscuro activo; cambiar a modo claro" : "Modo claro activo; cambiar a modo oscuro"} title={collapsed ? (theme === "dark" ? "Modo oscuro" : "Modo claro") : undefined}>
          <span className="theme-control-icon" aria-hidden="true">{theme === "dark" ? <Moon className="size-4" /> : <Sun className="size-4" />}</span>
          <span className="sidebar-label min-w-0 flex-1 text-left">{theme === "dark" ? "Modo oscuro" : "Modo claro"}</span>
          <span className={`theme-switch-track ${theme === "dark" ? "theme-switch-active" : ""}`} aria-hidden="true"><span className="theme-switch-thumb" /></span>
        </button>

        <div className="sidebar-user" title={collapsed ? `${userName} · ${userEmail}` : undefined}>
          <span className="sidebar-user-avatar" aria-hidden="true"><UserRound className="size-4" /></span>
          <span className="sidebar-user-copy min-w-0 flex-1">
            <span className="block truncate text-sm font-semibold">{userName || userEmail}</span>
            <span className="block truncate text-xs text-muted">{userEmail}</span>
          </span>
        </div>

        <button type="button" onClick={onSignOut} className="sidebar-signout" title={collapsed ? "Cerrar sesión" : undefined} aria-label="Cerrar sesión">
          <LogOut className="size-4 shrink-0" aria-hidden="true" />
          <span className="sidebar-label">Cerrar sesión</span>
        </button>
      </div>
    </div>
  );
}

export function AppSidebar(props: SidebarProps & { collapsed: boolean }) {
  return <aside id="desktop-navigation" className={`app-sidebar sticky top-3 my-3 ml-3 hidden h-[calc(100vh-1.5rem)] shrink-0 p-3 transition-[width] duration-200 md:flex ${props.collapsed ? "is-collapsed w-20" : "w-64"}`} aria-label="Barra lateral">
    <SidebarPanel {...props} collapsed={props.collapsed} />
  </aside>;
}

export function AppSidebarDrawer(props: SidebarProps & { open: boolean; onClose: () => void }) {
  if (!props.open) return null;
  return <div className="sidebar-backdrop" onClick={props.onClose}>
    <aside id="mobile-navigation" className="app-sidebar app-sidebar-mobile" onClick={(event) => event.stopPropagation()} aria-label="Menú principal">
      <SidebarPanel {...props} collapsed={false} mobile onClose={props.onClose} />
    </aside>
  </div>;
}
