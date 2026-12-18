"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useOptimistic, useTransition } from "react";
import { activeFilters, feedHref, type FeedQuery } from "@/lib/feed-query";
import { IconFilter, IconStar } from "./icons";
import MenuSelect from "./menu-select";

/** Size, followers, first-claim and sort controls. Each change reloads the feed with the new URL. */
export default function FeedFilters({ q: current }: { q: FeedQuery }) {
  const router = useRouter();
  const [pending, startTransition] = useTransition();
  // Show the picked values straight away while the filtered feed loads.
  const [q, setQ] = useOptimistic(current);
  const go = (change: FeedQuery) =>
    startTransition(() => {
      setQ({ ...q, ...change });
      router.push(feedHref(q, change), { scroll: false });
    });
  const active = activeFilters(q);

  return (
    <div className={pending ? "filters busy" : "filters"} aria-busy={pending}>
      <div className="filters-h">
        <IconFilter size={14} /> Filters
        {pending && <span className="muted sm">Updating…</span>}
        {active > 0 && (
          <Link href={feedHref(q, { min: undefined, fans: undefined, mc: undefined, first: undefined, sort: undefined })} scroll={false} className="filters-clear">
            {active > 1 ? `Clear all ${active}` : "Clear"}
          </Link>
        )}
      </div>
      <div className="filters-row">
        <MenuSelect
          label="Size"
          value={q.min ?? ""}
          onChange={(v) => go({ min: v || undefined })}
          options={[
            { value: "", label: "Any amount" },
            { value: "0.1", label: "0.1+ SOL" },
            { value: "1", label: "1+ SOL" },
            { value: "10", label: "10+ SOL", hint: "big ones" },
          ]}
        />
        <MenuSelect
          label="Dev"
          value={q.fans ?? ""}
          onChange={(v) => go({ fans: v || undefined })}
          options={[
            { value: "", label: "Any followers" },
            { value: "100", label: "100+ followers" },
            { value: "1000", label: "1k+ followers" },
            { value: "10000", label: "10k+ followers", hint: "well known" },
          ]}
        />
        <MenuSelect
          label="MCap"
          value={q.mc ?? ""}
          onChange={(v) => go({ mc: v || undefined })}
          options={[
            { value: "", label: "Any market cap" },
            { value: "10000", label: "$10K+" },
            { value: "100000", label: "$100K+" },
            { value: "1000000", label: "$1M+", hint: "serious coins" },
          ]}
        />
        <MenuSelect
          label="Sort"
          value={q.sort ?? ""}
          onChange={(v) => go({ sort: v || undefined })}
          options={[
            { value: "", label: "Newest first" },
            { value: "big", label: "Biggest first" },
          ]}
        />
        <button type="button" data-tip="Only show devs claiming for the very first time" className={q.first ? "chip on" : "chip"} aria-pressed={Boolean(q.first)} onClick={() => go({ first: q.first ? undefined : "1" })}>
          <IconStar size={13} /> First claims only
        </button>
      </div>
    </div>
  );
}
