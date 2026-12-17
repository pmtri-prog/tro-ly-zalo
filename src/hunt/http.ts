// Gọi trang như một trình duyệt Mac bình thường, có hẹn giờ và nghỉ giữa các lần gọi.
// Quét chậm là cố ý: mỗi ngày chỉ cần vài chục trang, không có lý do gì phải dồn dập.
export const UA =
  'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/129.0 Safari/537.36';

export async function get(url: string, init: RequestInit = {}): Promise<string> {
  const res = await fetch(url, {
    ...init,
    headers: {
      'User-Agent': UA,
      'Accept-Language': 'vi-VN,vi;q=0.9,en;q=0.8',
      Accept: 'text/html,application/json;q=0.9,*/*;q=0.8',
      ...init.headers,
    },
    signal: AbortSignal.timeout(30_000),
    redirect: 'follow',
  });
  if (res.status === 429) throw new Error(`${new URL(url).host} báo gọi quá nhiều (429), mai quét lại`);
  if (res.status === 403) throw new Error(`${new URL(url).host} chặn truy cập (403), có thể đang chặn bot`);
  if (!res.ok) throw new Error(`${new URL(url).host} trả lỗi ${res.status}`);
  return res.text();
}

export const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

// Nghỉ ngẫu nhiên trong khoảng [min, max] giây.
export const pause = (min: number, max: number) => sleep((min + Math.random() * (max - min)) * 1000);

export function absolute(href: string | undefined, base: string): string {
  if (!href) return '';
  try {
    const u = new URL(href, base);
    // Bỏ tham số theo dõi để cùng một tin không thành hai tín hiệu.
    u.search = '';
    u.hash = '';
    return u.toString();
  } catch {
    return '';
  }
}
