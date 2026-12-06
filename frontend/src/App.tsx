import type React from "react";
import { Navigate, Route, Routes, useLocation } from "react-router-dom";
import { useAuth } from "./hooks/useAuth";
import { LiveProvider } from "./hooks/useLive";
import AppLayout from "./layouts/AppLayout";
import Login from "./pages/Login";
import Setup from "./pages/Setup";
import Dashboard from "./pages/Dashboard";
import MyTasks from "./pages/MyTasks";
import TaskDetail from "./pages/TaskDetail";
import Projects from "./pages/Projects";
import ProjectWorkspace from "./pages/ProjectWorkspace";
import Calendar from "./pages/Calendar";
import FileExplorer from "./pages/FileExplorer";
import Transfers from "./pages/Transfers";
import TransferDetail from "./pages/TransferDetail";
import TransmittalDetail from "./pages/TransmittalDetail";
import Messenger from "./pages/Messenger";
import Employees from "./pages/Employees";
import EmployeeDetail from "./pages/EmployeeDetail";
import Attendance from "./pages/Attendance";
import Timesheets from "./pages/Timesheets";
import Leave from "./pages/Leave";
import Clients from "./pages/Clients";
import ClientDetail from "./pages/ClientDetail";
import Consultants from "./pages/Consultants";
import ConsultantDetail from "./pages/ConsultantDetail";
import Reports from "./pages/Reports";
import Approvals from "./pages/Approvals";
import ActivityLog from "./pages/ActivityLog";
import Users from "./pages/Users";
import Storage from "./pages/Storage";
import Backup from "./pages/Backup";
import Settings from "./pages/Settings";
import Account from "./pages/Account";
import { Page, PageHeader } from "./components/ui";

function Guard({ perm, children }: { perm?: string[]; children: React.ReactElement }) {
  const { has } = useAuth();
  if (perm && !perm.some(has)) {
    return (<><PageHeader title="Not available" /><Page>Your account does not have access to this module.</Page></>);
  }
  return children;
}

export default function App() {
  const { me, loading, needsSetup } = useAuth();
  const loc = useLocation();
  if (loading) return <div className="p-8 text-muted">Loading Dialogue Studio OS…</div>;
  if (needsSetup) return <Setup />;
  if (!me) {
    if (loc.pathname !== "/login") return <Navigate to="/login" replace state={{ from: loc.pathname + loc.search }} />;
    return <Login />;
  }
  if (me.user.must_change_password && loc.pathname !== "/account") return <Navigate to="/account?force=1" replace />;
  return (
    <LiveProvider enabled={!!me}>
      <Routes>
        <Route path="/login" element={<Navigate to="/" replace />} />
        <Route element={<AppLayout />}>
          <Route index element={<Dashboard />} />
          <Route path="my-tasks" element={<MyTasks />} />
          <Route path="tasks/:id" element={<TaskDetail />} />
          <Route path="projects" element={<Projects />} />
          <Route path="projects/:id" element={<ProjectWorkspace />} />
          <Route path="calendar" element={<Calendar />} />
          <Route path="files" element={<FileExplorer />} />
          <Route path="transfers" element={<Transfers />} />
          <Route path="transfers/:id" element={<TransferDetail />} />
          <Route path="transmittals/:id" element={<TransmittalDetail />} />
          <Route path="messenger" element={<Messenger />} />
          <Route path="employees" element={<Employees />} />
          <Route path="employees/:id" element={<EmployeeDetail />} />
          <Route path="attendance" element={<Attendance />} />
          <Route path="timesheets" element={<Timesheets />} />
          <Route path="leave" element={<Leave />} />
          <Route path="clients" element={<Guard perm={["clients.view"]}><Clients /></Guard>} />
          <Route path="clients/:id" element={<Guard perm={["clients.view"]}><ClientDetail /></Guard>} />
          <Route path="consultants" element={<Consultants />} />
          <Route path="consultants/:id" element={<ConsultantDetail />} />
          <Route path="reports" element={<Reports />} />
          <Route path="approvals" element={<Approvals />} />
          <Route path="activity" element={<Guard perm={["audit.view"]}><ActivityLog /></Guard>} />
          <Route path="users" element={<Guard perm={["users.manage", "employees.manage"]}><Users /></Guard>} />
          <Route path="storage" element={<Guard perm={["storage.manage"]}><Storage /></Guard>} />
          <Route path="backup" element={<Guard perm={["backup.manage"]}><Backup /></Guard>} />
          <Route path="settings" element={<Guard perm={["settings.manage"]}><Settings /></Guard>} />
          <Route path="account" element={<Account />} />
          <Route path="*" element={<><PageHeader title="Page not found" /><Page>Check the address.</Page></>} />
        </Route>
      </Routes>
    </LiveProvider>
  );
}
