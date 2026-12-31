import type { Employee } from '../../shared/types.js';

/**
 * Resolves deduplicated admin email recipients for a shift swap involving one or more teams.
 * For each teamId that has active team admins, adds those admins; otherwise falls back to
 * all active admins. If no teamIds are provided, returns all active admins.
 */
export function resolveSwapAdminEmails(
  allEmployees: ReadonlyArray<Pick<Employee, 'isActive' | 'role' | 'teamId' | 'email'>>,
  teamIds: ReadonlyArray<string | undefined>,
): string[] {
  const activeAdmins = allEmployees.filter(
    (e) => e.isActive && e.role === 'admin' && Boolean(e.email?.trim()),
  );
  if (activeAdmins.length === 0) return [];

  const uniqueTeamIds = [...new Set(teamIds.filter((id): id is string => Boolean(id?.trim())))];
  if (uniqueTeamIds.length === 0) {
    return [...new Set(activeAdmins.map((a) => a.email.trim()))];
  }

  const recipients = new Set<string>();
  for (const teamId of uniqueTeamIds) {
    const teamAdmins = activeAdmins.filter((a) => a.teamId === teamId);
    const chosen = teamAdmins.length > 0 ? teamAdmins : activeAdmins;
    for (const admin of chosen) {
      recipients.add(admin.email.trim());
    }
  }

  return [...recipients];
}
