// App-level team profile. Kept free of server imports so both the browser and
// server functions can read it.
export function staffProfile(user) {
  const role = user?.staff_role ?? user?.data?.staff_role ?? (user?.role === "admin" ? "owner" : "staff");
  const status = user?.account_status ?? user?.data?.account_status ?? "active";
  return {
    role,
    isOwner: role === "owner",
    status,
    active: status !== "deactivated",
    hasAccess: user?.role === "admin",
    canViewFinancials:
      role === "owner" || Boolean(user?.can_view_financials ?? user?.data?.can_view_financials),
    canManageTeam: role === "owner" || Boolean(user?.can_manage_team ?? user?.data?.can_manage_team),
  };
}

export const ROLE_LABELS = { owner: "Owner", partner: "Partner", staff: "Staff" };