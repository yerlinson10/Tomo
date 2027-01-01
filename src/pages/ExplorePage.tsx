import { ExploreView } from "../components/explore/ExploreView";
import type { DownloadProgressEvent, RemoteBook } from "../types/catalog";

interface ExplorePageProps {
  downloads: DownloadProgressEvent[];
  onDownload: (book: RemoteBook) => void;
  onDismissDownload: (id: string) => void;
  onOpenBook: (bookId: string) => void;
  onOpenMenu: () => void;
}

export function ExplorePage(props: ExplorePageProps) {
  return <ExploreView {...props} />;
}
