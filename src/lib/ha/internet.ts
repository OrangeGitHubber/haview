import { settings } from '../settings';
import { useEntity } from './entities';

/** the house is on its backup internet and nobody tapped "Got it" yet
    (src/components/InternetAlarm.tsx); the package alarm waits meanwhile */
export function useInternetAlarmOn(): boolean {
  const s = settings.value;
  const e = useEntity(s.internetEntity).value;
  return s.internetAlarm && e?.state === 'on';
}
