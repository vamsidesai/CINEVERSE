import OverviewDashboard from './OverviewDashboard';
import PlacesView from './PlacesView';
import LogbookView from './LogbookView';

export default function MetricsView({
  stats,
  assumedAvgMins,
  setAssumedAvgMins,
  yearVisits,
  allVisits,
  theaterJumpFilter,
  onClearTheaterFilter,
  onOpenAdd,
  onEditVisit,
  onDeleteVisit,
  onImport,
  onReset,
  onSelectTheater,
  isOwner,
}) {
  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 24 }}>
      <OverviewDashboard
        stats={stats}
        assumedAvgMins={assumedAvgMins}
        setAssumedAvgMins={setAssumedAvgMins}
        onOpenAdd={onOpenAdd}
        onSelectTheater={onSelectTheater}
      />

      <PlacesView stats={stats} onFilterByTheater={onSelectTheater} />

      <div id="ledger-anchor">
        <LogbookView
          visits={yearVisits}
          allVisits={allVisits}
          initialTheaterFilter={theaterJumpFilter}
          onClearTheaterFilter={onClearTheaterFilter}
          onAdd={onOpenAdd}
          onEdit={onEditVisit}
          onDelete={onDeleteVisit}
          onImport={onImport}
          onReset={onReset}
          isOwner={isOwner}
        />
      </div>
    </div>
  );
}
