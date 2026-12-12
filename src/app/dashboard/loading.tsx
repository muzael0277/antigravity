export default function DashboardLoading() {
  return (
    <div className="space-y-6">
      <div className="h-8 w-64 rounded-xl skeleton-shimmer" />
      <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
        <div className="h-28 rounded-2xl skeleton-shimmer" />
        <div className="h-28 rounded-2xl skeleton-shimmer" />
        <div className="h-28 rounded-2xl skeleton-shimmer" />
      </div>
      <div className="h-64 rounded-2xl skeleton-shimmer" />
    </div>
  );
}
