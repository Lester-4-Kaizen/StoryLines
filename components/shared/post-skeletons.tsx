// Placeholder posts for the community feed while it loads. The label is for screen readers only.
export function PostSkeletons({ count, label }: { count: number; label: string }) {
  return (
    <div className="community-post-list flex flex-col gap-4" aria-busy="true" aria-live="polite">
      <span className="sr-only">{label}</span>
      {Array.from({ length: count }, (_, index) => (
        <div key={index} className="community-card community-post" aria-hidden="true">
          <div className="community-post-header flex items-center gap-3">
            <span className="post-skeleton-piece post-skeleton-avatar" />
            <span className="flex flex-1 flex-col gap-2">
              <span className="post-skeleton-piece h-3 w-[40%]" />
              <span className="post-skeleton-piece h-2.5 w-[28%]" />
            </span>
          </div>
          <div className="community-post-body mt-4 flex flex-col gap-2">
            <span className="post-skeleton-piece h-3 w-[92%]" />
            <span className="post-skeleton-piece h-3 w-[70%]" />
          </div>
          <div className="post-skeleton-piece post-skeleton-media mt-4" />
          <div className="post-skeleton-actions">
            <span className="post-skeleton-piece h-3 w-full opacity-60" />
          </div>
        </div>
      ))}
    </div>
  )
}
