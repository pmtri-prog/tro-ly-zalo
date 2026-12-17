import { pool, q1 } from './db.ts';
import { remember } from './memory.ts';

/**
 * Trí 08/10: mỗi người / nhóm Zalo ghi rõ là agency, brand hay nhà cung cấp (kèm tên công ty),
 * để sau lọc và phân loại. Lưu trên hội thoại (threads.party / party_org) và chép sang Bộ nhớ chung.
 */
export const PARTIES = ['agency', 'brand', 'ncc', 'khac'] as const;
export type Party = (typeof PARTIES)[number];
const ORG_KIND: Record<Party, string | undefined> = { agency: 'agency', brand: 'brand', ncc: 'ncc', khac: undefined };

export async function setParty(accountId: number, threadId: string, party: string, org: string, opts: { onlyIfEmpty?: boolean } = {}): Promise<boolean> {
  const p = (PARTIES as readonly string[]).includes(party) ? (party as Party) : '';
  const o = org.trim().slice(0, 120);
  const r = await pool.query(
    `UPDATE threads SET party = $3, party_org = $4
     WHERE account_id = $1 AND thread_id = $2 ${opts.onlyIfEmpty ? `AND party = ''` : ''}`,
    [accountId, threadId, p, o],
  );
  if (!r.rowCount) return false;
  const t = await q1<{ thread_type: string; name: string; cname: string | null; phone: string | null }>(
    `SELECT t.thread_type, t.name, c.name AS cname, c.phone FROM threads t
     LEFT JOIN contacts c ON c.account_id = t.account_id AND c.uid = t.thread_id WHERE t.account_id = $1 AND t.thread_id = $2`,
    [accountId, threadId],
  );
  if (t && (p || o)) {
    await remember({
      orgs: o ? [{ name: o, kind: p ? ORG_KIND[p] : undefined, tags: p ? [p] : [] }] : [],
      people: t.thread_type === 'user'
        ? [{ name: t.cname || t.name || threadId, zalo: threadId, phone: t.phone || undefined, org: o || undefined, tags: p ? [p] : [] }]
        : [],
    }).catch((e) => console.error(`[party] không ghi được bộ nhớ: ${(e as Error).message}`));
  }
  return true;
}
