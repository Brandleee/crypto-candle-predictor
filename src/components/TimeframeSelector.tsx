import { TIMEFRAMES, type Timeframe } from '../config';

export function TimeframeSelector({ value, onChange }: { value: Timeframe; onChange: (tf: Timeframe) => void }) {
  return (
    <div className="segmented" role="radiogroup" aria-label="Zeitrahmen">
      {TIMEFRAMES.map((tf) => (
        <button
          key={tf}
          role="radio"
          aria-checked={tf === value}
          className={tf === value ? 'is-active' : ''}
          onClick={() => onChange(tf)}
        >
          {tf}
        </button>
      ))}
    </div>
  );
}
