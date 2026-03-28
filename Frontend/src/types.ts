export interface TaskStatusResponse {
  message: string;
  status: string;
  resultSummary?: {
    itemsExtracted: number;
    itemsSaved: number;
  };
  errorMessage?: string;
}

export interface ScrapedResult {
  id: number;
  site_id: number;
  source_item_id: string | null;
  source_url: string | null;
  title_original: string | null;
  price_cny: number | null;
  main_image_url: string | null;
  shop_name: string | null;
  last_scraped_at: string | null;
  updated_at: string | null;
}

export interface ForumInfo {
  name: string;
  url: string;
  requiresAuthForScript: boolean;
}