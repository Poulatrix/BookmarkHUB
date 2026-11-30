export const DRIVE_BACKUP_FOLDER_NAME = "Bookmark Manager IA — Sauvegardes";

export interface DriveBackupFile {
  id: string;
  name: string;
  size: number;
  createdTime?: string;
  modifiedTime?: string;
  webViewLink?: string;
  mimeType?: string;
}

export class DriveAuthError extends Error {
  status: number;
  constructor(message: string, status = 401) {
    super(message);
    this.name = "DriveAuthError";
    this.status = status;
  }
}

async function handleDriveResponse(res: Response, fallbackMessage: string): Promise<Response> {
  if (res.status === 401 || res.status === 403) {
    throw new DriveAuthError(
      "Votre session Google Drive a expiré ou les permissions sont insuffisantes. Veuillez reconnecter Google Drive.",
      res.status
    );
  }
  if (!res.ok) {
    let detail = "";
    try {
      const json = await res.json();
      detail = json?.error?.message || "";
    } catch {
      // ignore json parse error
    }
    throw new Error(detail ? `${fallbackMessage} (${detail})` : `${fallbackMessage} (HTTP ${res.status})`);
  }
  return res;
}

export async function ensureBackupFolder(
  accessToken: string,
  cachedFolderId?: string
): Promise<string> {
  if (cachedFolderId) {
    try {
      const checkRes = await fetch(
        `https://www.googleapis.com/drive/v3/files/${encodeURIComponent(
          cachedFolderId
        )}?fields=id,name,trashed`,
        {
          headers: { Authorization: `Bearer ${accessToken}` },
        }
      );
      if (checkRes.status === 401 || checkRes.status === 403) {
        throw new DriveAuthError(
          "Votre session Google Drive a expiré. Veuillez reconnecter Google Drive.",
          checkRes.status
        );
      }
      if (checkRes.ok) {
        const meta = await checkRes.json();
        if (meta?.id && !meta?.trashed) {
          return String(meta.id);
        }
      }
    } catch (err) {
      if (err instanceof DriveAuthError) throw err;
    }
  }

  const escapedName = DRIVE_BACKUP_FOLDER_NAME.replace(/'/g, "\\'");
  const query = `mimeType = 'application/vnd.google-apps.folder' and name = '${escapedName}' and trashed = false`;
  const searchRes = await fetch(
    `https://www.googleapis.com/drive/v3/files?q=${encodeURIComponent(
      query
    )}&fields=files(id,name)&pageSize=5`,
    {
      headers: { Authorization: `Bearer ${accessToken}` },
    }
  );
  await handleDriveResponse(searchRes, "Impossible de rechercher le dossier Google Drive");
  const searchData = await searchRes.json();
  if (Array.isArray(searchData?.files) && searchData.files.length > 0 && searchData.files[0]?.id) {
    return String(searchData.files[0].id);
  }

  const createRes = await fetch("https://www.googleapis.com/drive/v3/files?fields=id,name", {
    method: "POST",
    headers: {
      Authorization: `Bearer ${accessToken}`,
      "Content-Type": "application/json",
    },
    body: JSON.stringify({
      name: DRIVE_BACKUP_FOLDER_NAME,
      mimeType: "application/vnd.google-apps.folder",
    }),
  });
  await handleDriveResponse(createRes, "Impossible de créer le dossier de sauvegarde Google Drive");
  const created = await createRes.json();
  if (!created?.id) {
    throw new Error("Google Drive n'a pas renvoyé l'identifiant du dossier créé.");
  }
  return String(created.id);
}

export async function uploadBackupToDrive(
  accessToken: string,
  folderId: string,
  blob: Blob,
  fileName: string
): Promise<DriveBackupFile> {
  const metadata = {
    name: fileName,
    parents: [folderId],
    mimeType: blob.type || "application/zip",
  };

  const form = new FormData();
  form.append(
    "metadata",
    new Blob([JSON.stringify(metadata)], { type: "application/json; charset=UTF-8" })
  );
  form.append("file", blob, fileName);

  const res = await fetch(
    "https://www.googleapis.com/upload/drive/v3/files?uploadType=multipart&fields=id,name,size,createdTime,modifiedTime,webViewLink,mimeType",
    {
      method: "POST",
      headers: {
        Authorization: `Bearer ${accessToken}`,
      },
      body: form,
    }
  );
  await handleDriveResponse(res, "Échec de l'envoi de la sauvegarde vers Google Drive");
  const data = await res.json();
  return {
    id: String(data.id),
    name: String(data.name || fileName),
    size: Number(data.size || blob.size || 0),
    createdTime: data.createdTime,
    modifiedTime: data.modifiedTime,
    webViewLink: data.webViewLink,
    mimeType: data.mimeType,
  };
}

export async function listDriveBackups(
  accessToken: string,
  folderId: string
): Promise<DriveBackupFile[]> {
  const query = `'${folderId.replace(/'/g, "\\'")}' in parents and trashed = false`;
  const res = await fetch(
    `https://www.googleapis.com/drive/v3/files?q=${encodeURIComponent(
      query
    )}&orderBy=createdTime desc&pageSize=30&fields=files(id,name,size,createdTime,modifiedTime,webViewLink,mimeType)`,
    {
      headers: { Authorization: `Bearer ${accessToken}` },
    }
  );
  await handleDriveResponse(res, "Impossible de lister les sauvegardes Google Drive");
  const data = await res.json();
  const files: any[] = Array.isArray(data?.files) ? data.files : [];
  return files
    .filter((f) => {
      const name = String(f?.name || "").toLowerCase();
      return name.endsWith(".zip") || name.endsWith(".json");
    })
    .map((f) => ({
      id: String(f.id),
      name: String(f.name),
      size: Number(f.size || 0),
      createdTime: f.createdTime,
      modifiedTime: f.modifiedTime,
      webViewLink: f.webViewLink,
      mimeType: f.mimeType,
    }));
}

export async function downloadDriveBackup(accessToken: string, fileId: string): Promise<Blob> {
  const res = await fetch(
    `https://www.googleapis.com/drive/v3/files/${encodeURIComponent(fileId)}?alt=media`,
    {
      headers: { Authorization: `Bearer ${accessToken}` },
    }
  );
  await handleDriveResponse(res, "Impossible de télécharger l'archive depuis Google Drive");
  return await res.blob();
}

export async function deleteDriveBackup(accessToken: string, fileId: string): Promise<void> {
  const res = await fetch(
    `https://www.googleapis.com/drive/v3/files/${encodeURIComponent(fileId)}`,
    {
      method: "DELETE",
      headers: { Authorization: `Bearer ${accessToken}` },
    }
  );
  await handleDriveResponse(res, "Impossible de supprimer la sauvegarde sur Google Drive");
}
