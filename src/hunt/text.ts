// Bỏ dấu, hạ chữ thường, gom khoảng trắng. Mọi so khớp từ khoá đều đi qua đây, để
// "Dược Hậu Giang", "duoc hau giang" và "DƯỢC  HẬU GIANG" là một.
export function norm(s: string): string {
  return s
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '')
    .replace(/đ/g, 'd')
    .replace(/Đ/g, 'D')
    .toLowerCase()
    .replace(/[^a-z0-9&]+/g, ' ')
    .trim();
}

// Khớp nguyên từ, không khớp giữa chữ: "pg" không được ăn vào "upgrade".
export function hasWord(haystack: string, needle: string): boolean {
  const n = norm(needle);
  if (!n) return false;
  return ` ${haystack} `.includes(` ${n} `);
}

export function clip(s: string, max: number): string {
  const t = s.replace(/\s+/g, ' ').trim();
  return t.length > max ? `${t.slice(0, max - 1)}…` : t;
}
