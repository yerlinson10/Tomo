import { ExploreView } from "../components/explore/ExploreView";
import type { BookSummary } from "../types/book";
import type { DownloadProgressEvent, RemoteBook } from "../types/catalog";

interface ExplorePageProps {
  libraryBooks?: BookSummary[];
  downloads: DownloadProgressEvent[];
  externalSearch?: { query: string; nonce: number } | null;
  reselectNonce?: number;
  onDownload: (book: RemoteBook) => void;
  onDismissDownload: (id: string) => void;
  onOpenBook: (bookId: string) => void;
  onOpenMenu: () => void;
}

export function ExplorePage(props: ExplorePageProps) {
  return <ExploreView {...props} />;
}
