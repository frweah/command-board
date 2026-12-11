// The warrants rule: before any USOR payment follow-up, the warrants record shows no payment for each
// authorization named. Sources are the Zion CRM's paid-on dates and "Warrant Index.xlsx" in the OneDrive _Warrants folder.
// The pure check below is plain code; the two fetchers read the index through Microsoft Graph.
import type { CrmPayments } from './crm';
export type WarrantRow = { date: string; authorization: string; billing: string; invoice: string; warrant: string };
export type WarrantData = { rows: WarrantRow[]; indexModified: string; newestFile: { name: string; modified: string } | null };

export const WARRANTS_FOLDER = process.env.WARRANTS_FOLDER || 'Office/Zion Healing/_Warrants';
export const WARRANT_INDEX = 'Warrant Index.xlsx';
const AUTH = /\bV\d{6,7}\b/gi;

export const authNumbers = (draft: string) => Array.from(new Set((draft.match(AUTH) || []).map((x) => x.toUpperCase())));
const DAY = 86400000;

// Two sources, and either one showing a payment stops the follow-up: the warrant index in OneDrive and the
// paid-on dates the Zion CRM keeps on each authorization. Never puts a client name in the detail.
// crm is undefined when the CRM is not wired at all, null when it was asked and could not answer.
export function checkWarrants(draft: string, data: WarrantData | null, crm?: CrmPayments | null): { passed: boolean; detail: string } {
  if (!data) return { passed: false, detail: 'Cannot be confirmed by code yet: the warrants folder is not connected. Check it before this goes out.' };
  const named = authNumbers(draft);
  if (!named.length) return { passed: false, detail: 'The draft names no authorization number, so there is nothing to check against the warrants.' };
  const paid: string[] = [];
  for (const a of named) {
    const hits = data.rows.filter((r) => r.authorization.toUpperCase() === a);
    if (hits.length) paid.push(a + ': warrant index shows paid ' + hits.map((h) => h.date + (h.billing ? ' (billing ' + h.billing + ')' : '')).join(', '));
    const c = crm?.items[a];
    if (c && c.paidLines > 0) paid.push(a + ': the CRM shows ' + c.paidLines + ' of ' + c.lines + ' billing lines paid, the latest on ' + c.lastPaidOn);
  }
  if (paid.length) return { passed: false, detail: 'A payment is already recorded. ' + paid.join('; ') + '. Confirm what, if anything, is still owed.' };
  const stale = !!data.newestFile && new Date(data.newestFile.modified).getTime() > new Date(data.indexModified).getTime();
  if (crm === null) return { passed: false, detail: 'The CRM could not be asked about payments, so this cannot be cleared. Try again shortly.' };
  if (stale) {
    const behind = 'The warrant index is older than the newest file in the folder (' + data.newestFile!.name + ').';
    if (!crm) return { passed: false, detail: behind + ' Update the index, then check again.' };
    const unknown = named.filter((a) => !crm.items[a] || crm.items[a].lines === 0);
    if (unknown.length) return { passed: false, detail: behind + ' The CRM does not know ' + unknown.join(', ') + ', so nothing current vouches for it. Update the index, then check again.' };
    // The CRM may stand in for a stale index only if its own payment record reaches the newest warrant file, give or take a week.
    const reaches = !!crm.latestPaidOn && new Date(crm.latestPaidOn).getTime() >= new Date(data.newestFile!.modified).getTime() - 7 * DAY;
    if (!reaches) return { passed: false, detail: behind + ' The CRM payment record stops at ' + (crm.latestPaidOn || 'nothing') + ', which is also behind that file. Record the newest warrants, then check again.' };
    return { passed: true, detail: 'No payment recorded for ' + named.join(', ') + '. The warrant index is behind (' + data.newestFile!.name + ' is not in it), so this rests on the CRM, whose payment record runs to ' + crm.latestPaidOn + '.' };
  }
  return { passed: true, detail: 'No payment recorded for ' + named.join(', ') + ' in the index dated ' + data.indexModified.slice(0, 10) + (crm ? ' or in the CRM, whose payment record runs to ' + crm.latestPaidOn : '') + '.' };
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
