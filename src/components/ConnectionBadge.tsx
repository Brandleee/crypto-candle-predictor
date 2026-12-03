import { useEffect, useState } from 'react';
import type { ConnectionStatus } from '../data/types';

const LABEL: Record<ConnectionStatus['state'], string> = {
  idle: 'Getrennt',
  connecting: 'Verbinde …',
  open: 'Live',
  reconnecting: 'Verbindung unterbrochen',
  offline: 'Offline',
};

export function ConnectionBadge({ status }: { status: ConnectionStatus }) {
  const [, tick] = useState(0);
  useEffect(() => {
    if (!status.nextRetryAt) return;
    const t = setInterval(() => tick((x) => x + 1), 500);
    return () => clearInterval(t);
  }, [status.nextRetryAt]);

  let detail = '';
  if (status.state === 'reconnecting' || status.state === 'offline' || (status.state === 'connecting' && status.attempt > 0)) {
    const secs = status.nextRetryAt ? Math.max(0, Math.ceil((status.nextRetryAt - Date.now()) / 1000)) : 0;
    detail = status.nextRetryAt && secs > 0 ? `neuer Versuch in ${secs} s` : 'verbinde neu …';
    if (status.attempt > 1) detail += ` · Versuch ${status.attempt}`;
  }
  const host = status.host?.replace(/^wss:\/\//, '') ?? '';
  return (
    <div className={`conn conn--${status.state}`} title={host ? `Stream: ${host}` : undefined} role="status" aria-live="polite">
      <span className="conn__dot" />
      <span className="conn__label">{LABEL[status.state]}</span>
      {detail && <span className="conn__detail">{detail}</span>}
    </div>
  );
}
