import type { Regime } from '../model/volatility';
import { formatNumber } from '../utils/format';

const CLS: Record<Regime['level'], string> = { ruhig: 'pill--calm', normal: '', hoch: 'pill--hot' };

export function RegimePill({ regime }: { regime: Regime }) {
  return (
    <span
      className={`pill ${CLS[regime.level]}`}
      title={`Volatilität ${formatNumber(regime.ratio, 2)}× ${regime.source}`}
    >
      Vola {regime.level}
    </span>
  );
}
