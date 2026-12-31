import { assignmentFor } from './organization-drive.mjs';
import { isDriveId } from '../src/platform/organization-history.js';
import { organizationArchivePolicy } from './organization-drive-archive.mjs';

const maxAccounts = 500;
const invalid = () => Error('Invalid organization Drive roster');
const object = value => value !== null && typeof value === 'object' && !Array.isArray(value);
const only = (value, keys) => object(value) && Object.keys(value).every(key => keys.includes(key));

export function createOrganizationDriveRoster(roster) {
  if (!only(roster, ['organization', 'workspace', 'name', 'profile', 'members', 'archive']) ||
      !isDriveId(roster.organization) || !isDriveId(roster.workspace) ||
      !only(roster.profile, ['driveId', 'ownerId', 'folderId', 'fileId']) ||
      !Array.isArray(roster.members) || !roster.members.length || roster.members.length > maxAccounts) throw invalid();

  const {organization, workspace, name, profile} = roster;
  const storage = profile.ownerId ? {ownerId: profile.ownerId} : {driveId: profile.driveId};
  const approved = new Map();
  const byAccount = new Map();
  const workerFiles = new Set();
  const workerFolders = new Set();
  for (const member of roster.members) {
    if (!only(member, ['account', 'worker', 'manages']) || !isDriveId(member.account) ||
        byAccount.has(member.account) || (member.worker === undefined && member.manages === undefined)) throw invalid();
    byAccount.set(member.account, member);
    if (member.worker !== undefined) {
      const target = member.worker;
      if (!only(target, ['folderId', 'fileId', 'label', 'format']) || workerFiles.has(target.fileId) ||
          (profile.ownerId && workerFolders.has(target.folderId))) throw invalid();
      workerFiles.add(target.fileId);
      workerFolders.add(target.folderId);
      approved.set(member.account, {...target, ...storage, account: member.account});
    }
  }

  const assignments = new Map();
  for (const [account, member] of byAccount) {
    const {manages} = member;
    if (manages !== undefined && (!Array.isArray(manages) || !manages.every(value =>
      isDriveId(value) && approved.has(value)))) throw invalid();
    const streams = manages?.map(id => approved.get(id)) ?? null;
    const worker = approved.get(account) ?? null;
    try {
      assignments.set(account, assignmentFor({organization, workspace, name, profile, worker, streams}, account));
    } catch {
      throw invalid();
    }
  }

  const archive = roster.archive === undefined ? null : organizationArchivePolicy(roster.archive, assignments);
  return {organization, archive, resolveAssignment(locator, account, {signal} = {}) {
    signal?.throwIfAborted();
    const assignment = locator === organization ? assignments.get(account) : null;
    return assignment ? structuredClone(assignment) : null;
  }};
}
