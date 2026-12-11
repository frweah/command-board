// The warrants rule: before any USOR payment follow-up, the warrants record shows no payment for each
// authorization named. Source of truth today is "Warrant Index.xlsx" in the OneDrive _Warrants folder.
// The pure check below is plain code; the two fetchers read the index through Microsoft Graph.
export type WarrantRow = { date: string; authorization: string; billing: string; invoice: string; warrant: string };
export type WarrantData = { rows: WarrantRow[]; indexModified: string; newestFile: { name: string; modified: string } | null };

export const WARRANTS_FOLDER = process.env.WARRANTS_FOLDER || 'Office/Zion Healing/_Warrants';
export const WARRANT_INDEX = 'Warrant Index.xlsx';
const AUTH = /\bV\d{6,7}\b/gi;

// Never puts a client name in the detail: only authorization numbers, dates and billing letters.
export function checkWarrants(draft: string, data: WarrantData | null): { passed: boolean; detail: string } {
  if (!data) return { passed: false, detail: 'Cannot be confirmed by code yet: the warrants folder is not connected. Check it before this goes out.' };
  const named = Array.from(new Set((draft.match(AUTH) || []).map((s) => s.toUpperCase())));
  if (!named.length) return { passed: false, detail: 'The draft names no authorization number, so there is nothing to check against the warrants.' };
  if (data.newestFile && new Date(data.newestFile.modified).getTime() > new Date(data.indexModified).getTime()) {
    return { passed: false, detail: 'The warrant index is older than the newest file in the folder (' + data.newestFile.name + '). Update the index, then check again.' };
  }
  const paid: string[] = [];
  for (const a of named) {
    const hits = data.rows.filter((r) => r.authorization.toUpperCase() === a);
    if (hits.length) {
      paid.push(a + ': ' + hits.map((h) => 'paid ' + h.date + (h.billing ? ' (billing ' + h.billing + ')' : '')).join(', '));
    }
  }
  if (paid.length) return { passed: false, detail: 'A payment is already recorded. ' + paid.join('; ') + '. Confirm what, if anything, is still owed.' };
  return { passed: true, detail: 'No payment recorded for ' + named.join(', ') + ' in the index dated ' + data.indexModified.slice(0, 10) + '.' };
}

const enc = (p: string) => p.split('/').map(encodeURIComponent).join('/');
const serial = (v: any) => (typeof v === 'number' ? new Date(Math.round((v - 25569) * 86400000)).toISOString().slice(0, 10) : String(v || '').slice(0, 10));

// Reads the "Line items" sheet and the folder listing. Returns null when anything is missing, so the rule fails safe.
export async function fetchWarrants(token: string): Promise<WarrantData | null> {
  const base = 'https://graph.microsoft.com/v1.0/me/drive/root:/' + enc(WARRANTS_FOLDER);
  const h = { authorization: 'Bearer ' + token };
  try {
    const [meta, sheet, kids] = await Promise.all([
      fetch(base + '/' + enc(WARRANT_INDEX) + '?$select=lastModifiedDateTime', { headers: h }),
      fetch(base + '/' + enc(WARRANT_INDEX) + ":/workbook/worksheets('Line%20items')/usedRange?$select=values", { headers: h }),
      fetch(base + ':/children?$select=name,lastModifiedDateTime,file&$top=200', { headers: h }),
    ]);
    if (!meta.ok || !sheet.ok || !kids.ok) return null;
    const values: any[][] = (await sheet.json()).values || [];
    const head = (values[0] || []).map((x) => String(x).trim().toLowerCase());
    const col = (n: string) => head.indexOf(n);
    const ia = col('authorization no'), id = col('date'), ib = col('billing'), ii = col('zion invoice no'), iw = col('warrant no');
    if (ia < 0 || id < 0) return null;
    const rows = values.slice(1).filter((r) => r[ia]).map((r) => ({
      date: serial(r[id]), authorization: String(r[ia]).trim(), billing: String(r[ib] ?? '').trim(),
      invoice: String(r[ii] ?? '').trim(), warrant: String(r[iw] ?? '').trim(),
    }));
    const files = ((await kids.json()).value || []).filter((f: any) => f.file && f.name !== WARRANT_INDEX && /\.pdf$/i.test(f.name));
    files.sort((a: any, b: any) => (a.lastModifiedDateTime < b.lastModifiedDateTime ? 1 : -1));
    return {
      rows, indexModified: (await meta.json()).lastModifiedDateTime,
      newestFile: files[0] ? { name: files[0].name, modified: files[0].lastModifiedDateTime } : null,
    };
  } catch { return null; }
}
