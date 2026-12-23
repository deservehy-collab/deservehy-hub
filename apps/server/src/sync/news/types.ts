export interface FetchedNewsCandidate {
  originalUrl: string;
  title: string;
  summary: string | null;
  extraUrl: string | null;
  score: number | null;
  publishedAt: number;
}

export interface NewsAdapterResult {
  items: FetchedNewsCandidate[];
  skippedReason?: string;
}
