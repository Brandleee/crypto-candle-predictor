import type { CoinConfig } from '../config';

export function CoinLogo({ coin, size = 36 }: { coin: CoinConfig; size?: number }) {
  return (
    <span
      className="coin-logo"
      style={{ width: size, height: size, background: `${coin.color}22`, color: coin.color, borderColor: `${coin.color}55` }}
      aria-hidden
    >
      {coin.base.slice(0, coin.base.length > 3 ? 1 : 3)}
    </span>
  );
}
