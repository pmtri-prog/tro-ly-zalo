// Một tín hiệu = một bằng chứng rằng công ty nào đó có thể đang cần TryOh:
// một tin tuyển dụng, hoặc một bài trong group Facebook.
export type SourceId = 'linkedin' | 'vietnamworks' | 'topcv' | 'careerviet' | 'facebook';

export interface Signal {
  id: string; // ổn định theo nguồn + url, dùng để chống trùng
  source: SourceId;
  kind: 'job' | 'post';
  company: string; // bài Facebook: tên group
  title: string; // chức danh tuyển, hoặc dòng đầu bài viết
  url: string;
  location?: string;
  snippet?: string;
  author?: string;
  postedAt?: string; // ISO, nếu trang có
  foundAt: string; // ISO, lần đầu app thấy
}

export interface SourceStatus {
  ok: boolean;
  lastRun?: string;
  count?: number; // số tín hiệu lấy được lần chạy gần nhất
  message?: string;
}

export interface Source {
  id: SourceId;
  label: string;
  run(): Promise<Omit<Signal, 'id' | 'foundAt'>[]>;
}
