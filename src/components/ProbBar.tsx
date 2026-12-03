export function ProbBar({ probGreen }: { probGreen: number }) {
  const g = Math.max(0, Math.min(100, probGreen * 100));
  return (
    <div className="probbar" role="meter" aria-valuemin={0} aria-valuemax={100} aria-valuenow={Math.round(g)} aria-label="Wahrscheinlichkeit grün">
      <div className="probbar__g" style={{ width: `${g}%` }} />
      <div className="probbar__r" />
      <div className="probbar__mid" />
    </div>
  );
}
