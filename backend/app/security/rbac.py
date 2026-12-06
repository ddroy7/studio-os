"""Role and permission catalogue (seeded into roles / permissions / role_permissions)."""
from __future__ import annotations

PERMISSIONS: dict[str, str] = {
    "users.manage": "Create, deactivate and reset user accounts; manage roles",
    "permissions.manage": "Grant special permissions (HR, salary) to users",
    "employees.manage": "Create and edit employee profiles",
    "employees.view_all": "View the employee directory (non-private fields)",
    "hr.view_private": "View restricted HR fields (personal contact, emergency, documents, HR notes)",
    "salary.view": "View compensation and salary history",
    "salary.manage": "Edit compensation and salary history",
    "projects.create": "Create projects",
    "projects.view_all": "View all projects (not only assigned)",
    "projects.manage_all": "Edit any project, assign managers and teams",
    "finance.view": "View project fees, contract values and financial notes",
    "clients.view": "View client directory incl. private contact details",
    "clients.manage": "Create and edit clients",
    "consultants.manage": "Create and edit consultants and contractors",
    "tasks.manage_all": "Create, assign and reassign tasks in any project",
    "tasks.approve_all": "Approve deliverables in any project",
    "files.admin": "Full access to all indexed files and their permissions",
    "storage.manage": "Register storage roots, approve folder mappings, run scans",
    "transmittals.approve": "Approve external transmittals / formal issues",
    "leave.approve": "Approve leave requests and attendance corrections",
    "timesheets.approve": "Approve timesheets (all employees)",
    "attendance.view_all": "View everyone's attendance",
    "reports.view": "View office-wide reports",
    "audit.view": "View the activity / audit log",
    "backup.manage": "Create, verify and restore backups",
    "settings.manage": "Change application settings, branding, network mode",
    "announcements.post": "Post office announcements",
    "demo.manage": "Load or remove demonstration data",
}

ROLES: dict[str, dict] = {
    "super_admin": {"name": "Super Administrator", "rank": 100, "perms": list(PERMISSIONS)},
    "admin": {
        "name": "Administrator",
        "rank": 80,
        "perms": [
            "employees.manage", "employees.view_all", "projects.create", "projects.view_all", "projects.manage_all",
            "clients.view", "clients.manage", "consultants.manage", "tasks.manage_all", "tasks.approve_all",
            "transmittals.approve", "leave.approve", "timesheets.approve", "attendance.view_all", "reports.view",
            "audit.view", "announcements.post", "finance.view",
        ],
    },
    "project_manager": {
        "name": "Project Manager / Project Architect",
        "rank": 50,
        "perms": ["employees.view_all", "consultants.manage", "reports.view"],
    },
    "employee": {"name": "Employee", "rank": 10, "perms": []},
}

DEFAULT_DESIGNATIONS = [
    "Principal Architect", "Associate Architect", "Project Architect", "Architect", "Junior Architect",
    "Architectural Intern", "Interior Designer", "CAD Technician", "3D Visualizer", "Site Architect",
    "Quantity Surveyor", "Office Administrator", "Accountant",
]

FILE_ACTIONS = ["view", "preview", "download", "upload", "revise", "share", "approve", "manage"]
PROJECT_ROLES = ["manager", "architect", "designer", "member", "site", "viewer"]
