import { deleteLocalRecord, listLocalRecords, readLocalRecord, writeLocalRecord } from './desktop/local-workspace-store';

export type LocalGisDraft = {
  key: string;
  userId: string;
  projectId: string;
  draftId: string;
  name: string;
  data: any;
  updatedAt: string;
  storageMode: 'local';
};

const keyFor = (userId: string, projectId: string, draftId: string) =>
  userId + ':gis-local-draft:' + projectId + ':' + draftId;

export async function saveLocalGisDraft(userId: string, projectId: string, draftId: string, name: string, data: any): Promise<LocalGisDraft> {
  if (!userId) throw new Error('A signed-in or previously validated offline account is required for local GIS storage.');
  const row: LocalGisDraft = {
    key: keyFor(userId, projectId, draftId),
    userId,
    projectId,
    draftId,
    name,
    data,
    updatedAt: new Date().toISOString(),
    storageMode: 'local',
  };
  await writeLocalRecord(row.key, row);
  return row;
}

export function getLocalGisDraft(userId: string, projectId: string, draftId: string): Promise<LocalGisDraft | null> {
  if (!userId) return Promise.reject(new Error('A signed-in or previously validated offline account is required for local GIS storage.'));
  return readLocalRecord<LocalGisDraft>(keyFor(userId, projectId, draftId));
}

export async function listLocalGisDrafts(userId: string, projectId: string): Promise<LocalGisDraft[]> {
  if (!userId) throw new Error('A signed-in or previously validated offline account is required for local GIS storage.');
  return (await listLocalRecords<LocalGisDraft>(userId + ':gis-local-draft:' + projectId + ':'))
    .sort((a, b) => b.updatedAt.localeCompare(a.updatedAt));
}

export function deleteLocalGisDraft(userId: string, projectId: string, draftId: string): Promise<void> {
  if (!userId) return Promise.reject(new Error('A signed-in or previously validated offline account is required for local GIS storage.'));
  return deleteLocalRecord(keyFor(userId, projectId, draftId));
}
