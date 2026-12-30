import { GROUPS, hrefFor } from "../lib/docs";

/** The page list by group; the current page carries aria-current="page". */
export function SideNav({ current }: { current: string }) {
  return (
    <nav aria-label="Docs pages" className="space-y-7">
      {GROUPS.map((group) => (
        <div key={group.title}>
          <p className="mb-2 px-3 font-mono text-[11px] font-medium uppercase tracking-[0.16em] text-ink/65">
            {group.title}
          </p>
          <ul className="space-y-0.5">
            {group.pages.map((page) => {
              const active = page.slug === current;
              return (
                <li key={page.slug}>
                  <a
                    href={hrefFor(page)}
                    aria-current={active ? "page" : undefined}
                    className={`relative block rounded-lg px-3 py-1.5 text-[15px] transition-colors ${
                      active
                        ? "bg-brand/[0.08] font-semibold text-brand-deep before:absolute before:inset-y-1.5 before:left-0 before:w-0.5 before:rounded-full before:bg-brand"
                        : "text-ink/75 hover:bg-ink/[0.05] hover:text-ink"
                    }`}
                  >
                    {page.title}
                  </a>
                </li>
              );
            })}
          </ul>
        </div>
      ))}
    </nav>
  );
}
