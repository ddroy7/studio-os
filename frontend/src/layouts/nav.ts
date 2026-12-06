import {
  Activity, Archive, BarChart3, Bell, Briefcase, Building2, CalendarDays, CheckSquare, Clock, Contact, FolderOpen, HardDrive,
  LayoutDashboard, MessageSquare, Plane, Send, Settings, ShieldCheck, Stamp, Timer, UserCog, Users,
} from "lucide-react";

/** Keys of /api/nav/counts that can be shown as a sidebar counter. */
export type CounterKey = "my_tasks" | "approvals" | "transfers" | "messenger";

export type NavItem = {
  to: string;
  label: string;
  icon: any;
  /** visible if the user has ANY of these permissions (empty = everyone) */
  anyPerm?: string[];
  roles?: string[];
  counter?: CounterKey;
  /** Short description used in the collapsed-sidebar tooltip of the counter. */
  counterLabel?: string;
};

export type NavSection = { section: string; items: NavItem[] };

export const NAV: NavSection[] = [
  {
    section: "Workspace",
    items: [
      { to: "/", label: "Dashboard", icon: LayoutDashboard },
      { to: "/my-tasks", label: "My Tasks", icon: CheckSquare, counter: "my_tasks", counterLabel: "open tasks" },
      { to: "/projects", label: "Projects", icon: Briefcase },
      { to: "/calendar", label: "Calendar", icon: CalendarDays },
    ],
  },
  {
    section: "Communication",
    items: [
      { to: "/files", label: "File Explorer", icon: FolderOpen },
      { to: "/transfers", label: "File Transfers", icon: Send, counter: "transfers", counterLabel: "to acknowledge" },
      { to: "/messenger", label: "Messenger", icon: MessageSquare, counter: "messenger", counterLabel: "unread" },
    ],
  },
  {
    section: "People",
    items: [
      { to: "/employees", label: "Employees", icon: Users },
      { to: "/attendance", label: "Attendance", icon: Clock },
      { to: "/timesheets", label: "Timesheets", icon: Timer },
      { to: "/leave", label: "Leave", icon: Plane },
      { to: "/clients", label: "Clients", icon: Contact, anyPerm: ["clients.view"] },
      { to: "/consultants", label: "Consultants and Contractors", icon: Building2 },
    ],
  },
  {
    section: "Management",
    items: [
      { to: "/reports", label: "Reports", icon: BarChart3 },
      { to: "/approvals", label: "Approvals", icon: Stamp, counter: "approvals", counterLabel: "waiting for you" },
      { to: "/activity", label: "Activity Log", icon: Activity, anyPerm: ["audit.view"] },
    ],
  },
  {
    section: "System",
    items: [
      { to: "/users", label: "User Management", icon: UserCog, anyPerm: ["users.manage", "employees.manage"] },
      { to: "/storage", label: "Storage Management", icon: HardDrive, anyPerm: ["storage.manage"] },
      { to: "/backup", label: "Backup and Restore", icon: Archive, anyPerm: ["backup.manage"] },
      { to: "/settings", label: "Settings", icon: Settings, anyPerm: ["settings.manage"] },
    ],
  },
];

export const NotificationIcon = Bell;
export const SecurityIcon = ShieldCheck;

export function visibleNav(has: (p: string) => boolean): NavSection[] {
  return NAV.map((s) => ({ ...s, items: s.items.filter((i) => !i.anyPerm || i.anyPerm.some(has)) })).filter((s) => s.items.length);
}
