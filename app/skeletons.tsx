import { RailSkeleton, WithRail } from "./side-rail";

// Placeholder layouts shown the instant a tab is opened, while the server gathers the real data.

function SkelCard({ tall = false }: { tall?: boolean }) {
  return (
    <li className="card claim skel-claim" aria-hidden>
      <div className="claim-head">
        <span className="skel-dot" />
        <span className="skel-lines"><i style={{ width: "45%" }} /><i style={{ width: "70%" }} /></span>
        <span className="skel-lines right"><i style={{ width: 56 }} /><i style={{ width: 36 }} /></span>
      </div>
      <div className={tall ? "skel" : "skel short"} />
    </li>
  );
}

export function FeedSkeleton() {
  return (
    <WithRail railFirst rail={<RailSkeleton />}>
      <ul className="list feed-list" aria-busy="true" aria-label="Loading the live feed">
        <SkelCard tall />
        <SkelCard tall />
        <SkelCard />
        <SkelCard />
      </ul>
    </WithRail>
  );
}

export function ListSkeleton({ note }: { note?: React.ReactNode } = {}) {
  return (
    <WithRail rail={<RailSkeleton />}>
      <div aria-busy="true" aria-label="Loading">
      {note ?? <div className="skel-lines"><i style={{ width: 260 }} /></div>}
      <ul className="card rank">
        {Array.from({ length: 8 }, (_, i) => (
          <li key={i} className="rank-row" aria-hidden>
            <span className="skel-lines"><i style={{ width: 14 }} /></span>
            <span className="skel-dot" />
            <span className="skel-lines"><i style={{ width: "50%" }} /><i style={{ width: "30%" }} /></span>
            <span className="skel-lines right"><i style={{ width: 70 }} /></span>
            <span />
          </li>
        ))}
      </ul>
      </div>
    </WithRail>
  );
}

export function ProfileSkeleton() {
  return (
    <WithRail rail={<RailSkeleton />}>
    <div className="toolbar" aria-hidden><span className="skel-lines"><i style={{ width: 64, height: 14 }} /></span></div>
    <div className="dev" aria-busy="true" aria-label="Loading this dev">
      <aside className="dev-side">
        <section className="profile">
          <span className="avatar xl skel-avatar" />
          <span className="skel-lines"><i style={{ width: 160 }} /><i style={{ width: 110 }} /></span>
        </section>
        <div className="skel-lines"><i style={{ width: "90%" }} /><i style={{ width: "70%" }} /></div>
      </aside>
      <div className="dev-main">
        <h2 className="h2">Creator fees</h2>
        <div className="stats">
          {[0, 1, 2, 3].map((i) => (
            <div key={i} className="stat skel-stat" aria-hidden><i /><i /></div>
          ))}
        </div>
        <h2 className="h2">Coins paying this dev</h2>
        <div className="skel" />
      </div>
    </div>
    </WithRail>
  );
}
