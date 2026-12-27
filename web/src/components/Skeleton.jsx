/** Loading placeholders that keep the page's shape while the data arrives. */
export function Skeleton({ className = '', style }) {
  return <div className={`skeleton ${className}`} style={style} aria-hidden="true" />;
}

export function SkeletonRows({ rows = 4, height = 44 }) {
  return (
    <div className="space-y-2.5" aria-hidden="true">
      {Array.from({ length: rows }, (_, index) => (
        <div key={index} className="flex items-center gap-3">
          <Skeleton className="h-9 w-9 rounded-full" />
          <div className="flex-1 space-y-1.5">
            <Skeleton className="h-3 w-1/3 rounded-full" />
            <Skeleton className="h-2.5 w-1/5 rounded-full" />
          </div>
          <Skeleton className="h-3 w-16 rounded-full" style={{ height }} />
        </div>
      ))}
    </div>
  );
}

export function SkeletonChart({ height = 110 }) {
  return (
    <div className="flex items-end gap-2" style={{ height }} aria-hidden="true">
      {[42, 68, 30, 84, 55, 76, 48].map((value, index) => (
        <Skeleton key={index} className="flex-1 rounded-t-md" style={{ height: `${value}%` }} />
      ))}
    </div>
  );
}

export function SkeletonBalance() {
  return (
    <div className="space-y-3" aria-hidden="true">
      <Skeleton className="h-2.5 w-24 rounded-full" />
      <Skeleton className="h-9 w-48 rounded-xl" />
      <Skeleton className="h-2.5 w-32 rounded-full" />
    </div>
  );
}
