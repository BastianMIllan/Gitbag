import Link from "next/link";
import { avatarUrl, githubById } from "@/lib/enrich";
import { HiddenRow, ShowAllButton, ShowDevButton } from "./hidden-devs";
import { IconEyeOff } from "./icons";

/** The devs this visitor hid, each with a button to bring them back. Collapsed by default. */
export default async function HiddenDevsPanel({ ids }: { ids: string[] }) {
  if (ids.length === 0) return null;
  const users = await Promise.all(ids.map((id) => githubById(id)));
  return (
    <details className="card hidden-devs">
      <summary>
        <IconEyeOff size={14} />
        <span>{ids.length} hidden dev{ids.length === 1 ? "" : "s"}</span>
        <span className="muted hd-manage">Manage</span>
      </summary>
      <ul>
        {ids.map((id, i) => (
          <HiddenRow key={id} id={id}>
            <Link href={`/dev/${id}`} className="hd-who">
              {/* eslint-disable-next-line @next/next/no-img-element */}
              <img className="avatar" src={avatarUrl(id, 48)} alt="" width={24} height={24} decoding="async" />
              <span>{users[i]?.login ?? `GitHub #${id}`}</span>
            </Link>
            <ShowDevButton id={id} />
          </HiddenRow>
        ))}
      </ul>
      {ids.length > 1 && <div className="hd-foot"><ShowAllButton /></div>}
    </details>
  );
}
