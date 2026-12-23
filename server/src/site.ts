// Public site settings (token CA, X and GitHub links), editable from /admin by the admin wallet.
import { getAddress, isAddress } from 'viem';
import { z } from 'zod';
import { kvGet, kvSet, audit } from './db.ts';

export const ADMIN = (process.env.ADMIN_ADDRESS ?? '').split(',').map((s) => s.trim()).filter((a) => isAddress(a)).map((a) => getAddress(a));
export const isAdmin = (a: string | null) => !!a && ADMIN.includes(getAddress(a));

export const siteSchema = z.object({
  tokenCa: z.union([z.literal(''), z.string().refine(isAddress, 'Token CA must be an address')]),
  xUrl: z.union([z.literal(''), z.string().regex(/^https:\/\/(x|twitter)\.com\/[A-Za-z0-9_]{1,30}\/?$/, 'X link must look like https://x.com/name')]),
  githubUrl: z.union([z.literal(''), z.string().regex(/^https:\/\/github\.com\/[A-Za-z0-9_.-]{1,60}(\/[A-Za-z0-9_.-]{1,100})?\/?$/, 'GitHub link must look like https://github.com/name')]),
});
export type Site = z.infer<typeof siteSchema>;

export function getSite(): Site & { buyUrl: string } {
  const s = { tokenCa: kvGet('site.tokenCa') ?? '', xUrl: kvGet('site.xUrl') ?? '', githubUrl: kvGet('site.githubUrl') ?? '' };
  return { ...s, buyUrl: s.tokenCa ? `https://ponsfamily.com/launchpad/${s.tokenCa}` : '' };
}
export function setSite(by: string, s: Site) {
  kvSet('site.tokenCa', s.tokenCa ? getAddress(s.tokenCa) : '');
  kvSet('site.xUrl', s.xUrl);
  kvSet('site.githubUrl', s.githubUrl);
  audit(by, null, 'site.update', s);
}
