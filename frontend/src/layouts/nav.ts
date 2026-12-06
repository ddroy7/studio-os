import {
  Activity, Archive, BarChart3, Bell, Briefcase, Building2, CalendarDays, CheckSquare, Clock, FolderOpen, HardDrive,
  LayoutDashboard, MessageSquare, Send, Settings, ShieldCheck, Stamp, Timer, UserCog, Users, Plane, Contact,
} from "lucide-react";

export type NavItem = {
  to: string;
  label: string;
  icon: any;
  /** visible if the user has ANY of these permissions (empty = everyone) */
  anyPerm?: string[];
  roles?: string[];
};

export const NAV: { section: string; items: NavItem[] }[] = [
  {
    section: "Workspace",
    items: [
      { to: "/", label: "Dashboard", icon: LayoutDashboard },
      { to: "/my-tasks", label: "My Tasks", icon: CheckSquare },
      { to: "/projects", label: "Projects", icon: Briefcase },
      { to: "/calendar", label: "Calendar", icon: CalendarDays },
      { to: "/files", label: "File Explorer", icon: FolderOpen },
      { to: "/transfers", label: "File Transfers", icon: Send },
      { to: "/messenger", label: "Messenger", icon: MessageSquare },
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
      { to: "/consultants", label: "Consultants & Contractors", icon: Building2 },
    ],
  },
  {
    section: "Management",
    items: [
      { to: "/reports", label: "Reports", icon: BarChart3 },
      { to: "/approvals", label: "Approvals", icon: Stamp },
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

export function visibleNav(has: (p: string) => boolean) {
  return NAV.map((s) => ({ ...s, items: s.items.filter((i) => !i.anyPerm || i.anyPerm.some(has)) })).filter((s) => s.items.length);
}
