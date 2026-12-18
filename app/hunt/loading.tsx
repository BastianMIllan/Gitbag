import { ListSkeleton } from "../skeletons";
import { IconTarget } from "../icons";

export default function Loading() {
  return (
    <ListSkeleton
      note={
        <div className="hunt-intro">
          <h1><IconTarget size={20} /> Hunt</h1>
          <p className="muted">Scanning every GitHub dev&apos;s pump.fun fee vault and scoring them. The first load can take about half a minute.</p>
        </div>
      }
    />
  );
}
