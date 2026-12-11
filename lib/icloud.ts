/**
 * Reads an iCloud shared album ("shared collection") the way the public web page does.
 * Apple documents none of this, so every step checks the shape it expects and throws
 * a clear error when it changes. If it breaks, upload photos on /admin instead.
 */

const CONTAINER = "database/1/com.apple.photos.cloud/production";
const HEADERS = { "Content-Type": "text/plain", Origin: "https://photos.icloud.com" };

export type AlbumAsset = { assetId: string; kind: "photo" | "video"; url: string | null; addedAt: number };

async function post(url: string, body: unknown, step: string): Promise<any> {
  let r: Response;
  try {
    r = await fetch(url, { method: "POST", headers: HEADERS, body: JSON.stringify(body), signal: AbortSignal.timeout(30000) });
  } catch (e) {
    throw new Error(`iCloud album: ${step} request failed (${(e as Error).message}).`);
  }
  if (!r.ok) throw new Error(`iCloud album: ${step} returned HTTP ${r.status}. Apple may have changed the shared-album web API.`);
  return r.json();
}

export async function listAlbumAssets(token: string): Promise<AlbumAsset[]> {
  const resolved = await post(
    `https://ckdatabasews.icloud.com/${CONTAINER}/public/records/resolve?remapEnums=true&getCurrentSyncToken=true`,
    { shortGUIDs: [{ value: token }] },
    "resolve",
  );
  const res = resolved?.results?.[0];
  const access = res?.anonymousPublicAccess;
  if (!res?.zoneID || !access?.token || !access?.databasePartition) {
    const why = res?.serverErrorCode ?? res?.reason ?? "no anonymous access token in the reply";
    throw new Error(`iCloud album: cannot open album ${token} without sign-in (${why}). Check the album is still shared publicly.`);
  }
  const base = String(access.databasePartition).replace(/:443$/, "");
  const qs = new URLSearchParams({ remapEnums: "true", getCurrentSyncToken: "true", sharing_url_key: token, publicAccessAuthToken: access.token });

  const records: any[] = [];
  let syncToken: string | undefined;
  for (let page = 0; page < 50; page++) {
    const out = await post(`${base}/${CONTAINER}/shared/changes/zone?${qs}`, { zones: [{ zoneID: res.zoneID, resultsLimit: 200, syncToken }] }, "list photos");
    const zone = out?.zones?.[0];
    if (!zone || !Array.isArray(zone.records)) throw new Error(`iCloud album: unexpected photo list reply (${zone?.serverErrorCode ?? "no records array"}).`);
    records.push(...zone.records);
    if (!zone.moreComing) break;
    syncToken = zone.syncToken;
  }

  const masters = new Map<string, any>(records.filter((r) => r.recordType === "CPLMaster" && !r.deleted).map((r) => [r.recordName, r]));
  const assets = records.filter((r) => r.recordType === "CPLAsset" && !r.deleted);
  if (records.length && !assets.length) throw new Error("iCloud album: the album returned records but no photos in the expected format (CPLAsset).");

  return assets
    .map((a): AlbumAsset => {
      const m = masters.get(a.fields?.masterRef?.value?.recordName)?.fields ?? {};
      const type = String(m.itemType?.value ?? "");
      // Live Photos carry a short clip too, so only the item type decides what is a video.
      const video = /movie|video|mpeg/.test(type);
      const dl = m.resJPEGMedRes?.value?.downloadURL ?? m.resJPEGThumbRes?.value?.downloadURL;
      return {
        assetId: a.recordName,
        kind: video ? "video" : "photo",
        url: dl ? String(dl).replace("${f}", "photo.jpg") : null,
        addedAt: a.fields?.addedDate?.value ?? 0,
      };
    })
    .sort((x, y) => x.addedAt - y.addedAt || x.assetId.localeCompare(y.assetId));
}

export async function downloadAsset(a: AlbumAsset): Promise<Buffer> {
  if (!a.url) throw new Error(`iCloud album: photo ${a.assetId} has no downloadable JPEG.`);
  const r = await fetch(a.url, { signal: AbortSignal.timeout(60000) });
  if (!r.ok) throw new Error(`iCloud album: downloading photo ${a.assetId} returned HTTP ${r.status}.`);
  return Buffer.from(await r.arrayBuffer());
}
